package perf;

// The Java engine's counterpart of scripts/perf/engine.ts, for comparison: the same steps on the same
// file (made by genProject.ts), with the original engine.  Run by scripts/perf/java-engine.sh.

import com.google.common.collect.ImmutableMap;
import xyz.columnal.data.Column;
import xyz.columnal.data.ImmediateDataSource;
import xyz.columnal.data.Table;
import xyz.columnal.data.Table.FullSaver;
import xyz.columnal.data.TableManager;
import xyz.columnal.data.datatype.DataTypeUtility;
import xyz.columnal.transformations.TransformationManager;
import xyz.columnal.utility.adt.Either;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

public class EnginePerf
{
    private static String cell(Column column, int row)
    {
        try
        {
            return DataTypeUtility.valueToString(column.getType().getCollapsed(row));
        }
        catch (Exception e)
        {
            return "error: " + e;
        }
    }

    private static int length(Table table)
    {
        try
        {
            return table.getData().getLength();
        }
        catch (Exception e)
        {
            return 0;
        }
    }

    private static String fmt(double ms)
    {
        return ms >= 1000 ? String.format("%.2f s", ms / 1000) : String.format("%.0f ms", ms);
    }

    private interface Step { void run() throws Exception; }

    private static double time(Step step) throws Exception
    {
        long start = System.nanoTime();
        step.run();
        return (System.nanoTime() - start) / 1e6;
    }

    public static void main(String[] args) throws Exception
    {
        String text = Files.readString(Path.of(args[0]), StandardCharsets.UTF_8);
        int repeats = args.length > 1 ? Integer.parseInt(args[1]) : 3;
        boolean everyValue = args.length <= 2 || !args[2].equals("--no-every-value");
        System.out.println(args[0] + " (Java)");
        for (int run = 1; run <= repeats; run++)
        {
            System.out.println("Run " + run + ":");
            TableManager mgr = new TableManager(TransformationManager.getInstance(), onError -> ImmutableMap.of());
            TableManager.Loaded[] loaded = new TableManager.Loaded[1];
            double loadMs = time(() -> loaded[0] = mgr.loadAll(text, w -> {}));
            System.out.println("  load: " + fmt(loadMs) + " (" + loaded[0].errors.size() + " errors)");
            List<Table> tables = mgr.getAllTables();
            for (Table table : tables)
            {
                int[] n = new int[1];
                double lengthMs = time(() -> n[0] = length(table));
                List<Column> columns = table.getData().getColumns();
                double firstMs = time(() ->
                {
                    for (int row = 0; row < Math.min(n[0], 64); row++)
                        for (Column column : columns)
                            cell(column, row);
                });
                System.out.println("  " + table.getId().getRaw() + ": " + n[0] + " rows, " + columns.size() + " columns; length " + fmt(lengthMs) + ", first 64 rows " + fmt(firstMs));
            }
            if (everyValue)
            {
                for (Table table : tables)
                {
                    double allMs = time(() ->
                    {
                        int n = length(table);
                        for (Column column : table.getData().getColumns())
                            for (int row = 0; row < n; row++)
                                cell(column, row);
                    });
                    System.out.println("  every value of " + table.getId().getRaw() + ": " + fmt(allMs));
                }
            }
            Table source = tables.stream().filter(t -> t instanceof ImmediateDataSource).sorted(java.util.Comparator.comparing(t -> !t.getId().getRaw().equals("Data"))).findFirst().orElse(null);
            if (source != null)
            {
                List<Column> columns = source.getData().getColumns();
                Column column = columns.stream().filter(c -> c.getName().getRaw().equals("Value")).findFirst().orElse(columns.get(0));
                Object old = column.getType().getCollapsed(0);
                double editMs = time(() ->
                {
                    column.getType().setCollapsed(0, Either.right(old));
                    mgr.reRun(source);
                });
                double afterMs = time(() ->
                {
                    for (Table table : mgr.getAllTables())
                    {
                        int n = length(table);
                        for (int row = 0; row < Math.min(n, 64); row++)
                            for (Column c : table.getData().getColumns())
                                cell(c, row);
                    }
                });
                System.out.println("  edit " + source.getId().getRaw() + "'s " + column.getName().getRaw() + " and re-run: " + fmt(editMs) + "; then every table's length and first 64 rows: " + fmt(afterMs));
            }
            String[] saved = new String[1];
            double saveMs = time(() ->
            {
                FullSaver saver = new FullSaver(null);
                mgr.save(null, saver);
                saved[0] = saver.getCompleteFile();
            });
            System.out.println("  save: " + fmt(saveMs) + String.format(" (%.1f MB)", saved[0].length() / 1e6));
        }
    }
}
