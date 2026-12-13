// Measures the engine on its own, in Node (Phase 13 step 4): loading a project, what the app asks for
// once it has (each table's length and first rows, as the grid does), every value, an edit that re-runs
// the dependent tables, and saving.  On a generated project (genProject.ts) of the given rows, or on
// a file.
//   node --import tsx --import ./scripts/cli/register-resources.mjs scripts/perf/engine.ts <rows | file.clmnl> [repeats] [--no-every-value]
// (Add --cpu-prof before --import to write a CPU profile of the run.)
import { readFileSync } from "node:fs";
import type { Column } from "../../src/engine/data/data/Column.js";
import { ImmediateDataSource } from "../../src/engine/data/data/DataSources.js";
import { Table } from "../../src/engine/data/data/Table.js";
import { TableManager } from "../../src/engine/data/data/TableManager.js";
import { DataTypeUtility } from "../../src/engine/types/data/datatype/DataTypeUtility.js";
import { TransformationManager } from "../../src/engine/transformations/transformations/TransformationManager.js";
import { Either } from "../../src/engine/utility-adt/utility/adt/Either.js";
import { generateProject } from "./genProject.js";

const arg = process.argv[2] ?? "200000";
const repeats = Number(process.argv[3] ?? 3);
const everyValue = process.argv[4] !== "--no-every-value";
const text = /^\d+$/.test(arg) ? generateProject(Number(arg)) : readFileSync(arg, "utf8");

function time<T>(f: () => T): [T, number]
{
    const start = performance.now();
    const result = f();
    return [result, performance.now() - start];
}

// (As the app's engine gives a cell: its value as text, or its error)
function cell(column: Column, row: number): string
{
    try
    {
        return DataTypeUtility.valueToString(column.getType().getCollapsed(row));
    }
    catch (e)
    {
        return "error: " + String(e);
    }
}

function length(table: Table): number
{
    try
    {
        return table.getData().getLength();
    }
    catch
    {
        return 0;
    }
}

// The heap in use (after a collection, if node was run with --expose-gc)
function heapMB(): string
{
    (globalThis as { gc?: () => void }).gc?.();
    return (process.memoryUsage().heapUsed / 1e6).toFixed(0) + " MB";
}

const fmt = (ms: number): string => ms >= 1000 ? (ms / 1000).toFixed(2) + " s" : ms.toFixed(0) + " ms";

console.log(`${arg}: ${(text.length / 1e6).toFixed(1)} MB, ${text.split("\n").length} lines`);
for (let run = 1; run <= repeats; run++)
{
    console.log(`Run ${run}:`);
    const mgr = new TableManager(TransformationManager.getInstance(), { getHandledContent: () => new Map() });
    const [loaded, loadMs] = time(() => mgr.loadAll(text, () => {}));
    console.log(`  load: ${fmt(loadMs)}, heap ${heapMB()} (${loaded.errors.length} errors${loaded.errors.length > 0 ? ": " + loaded.errors.map(e => e.toPlain()).join("; ").substring(0, 200) : ""})`);

    // What the grid asks for first: each table's length, then its first 64 rows (its first block)
    const tables = mgr.getAllTables();
    for (const table of tables)
    {
        const [n, lengthMs] = time(() => length(table));
        const columns = table.getData().getColumns();
        const [, firstMs] = time(() =>
        {
            for (let row = 0; row < Math.min(n, 64); row++)
                for (const column of columns)
                    cell(column, row);
        });
        console.log(`  ${table.getId().getRaw()}: ${n} rows, ${columns.length} columns; length ${fmt(lengthMs)}, first 64 rows ${fmt(firstMs)}`);
    }
    console.log(`  heap after each table's length and first rows: ${heapMB()}`);
    if (everyValue)
    {
        for (const table of tables)
        {
            const [, allMs] = time(() =>
            {
                const n = length(table);
                for (const column of table.getData().getColumns())
                    for (let row = 0; row < n; row++)
                        cell(column, row);
            });
            console.log(`  every value of ${table.getId().getRaw()}: ${fmt(allMs)}`);
        }
    }

    // An edit (the same value again) to the first data table's ("Data" if there is one) first row, in its Value column if it
    // has one, then what the grid asks for again
    const source = tables.find(t => t instanceof ImmediateDataSource && t.getId().getRaw() === "Data") ?? tables.find(t => t instanceof ImmediateDataSource);
    if (source !== undefined)
    {
        const columns = source.getData().getColumns();
        const column = columns.find(c => c.getName().getRaw() === "Value") ?? columns[0]!;
        const old = column.getType().getCollapsed(0);
        const [, editMs] = time(() =>
        {
            column.getType().setCollapsed(0, Either.right(old));
            mgr.reRun(source);
        });
        const [, afterMs] = time(() =>
        {
            for (const table of mgr.getAllTables())
            {
                const n = length(table);
                for (let row = 0; row < Math.min(n, 64); row++)
                    for (const c of table.getData().getColumns())
                        cell(c, row);
            }
        });
        console.log(`  edit ${source.getId().getRaw()}'s ${column.getName().getRaw()} and re-run: ${fmt(editMs)}; then every table's length and first 64 rows: ${fmt(afterMs)}`);
    }

    const [saved, saveMs] = time(() =>
    {
        const saver = new Table.FullSaver(null);
        mgr.save(null, saver);
        return saver.getCompleteFile();
    });
    console.log(`  save: ${fmt(saveMs)} (${(saved.length / 1e6).toFixed(1)} MB)`);
}
