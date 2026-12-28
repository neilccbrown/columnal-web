// Renaming a column from a Calculate which only passes it on: it is renamed in the table where it
// starts, and so in every table after that.  (Not in Java, where it wasn't possible.)
import { Column } from "../../engine/data/data/Column.js";
import { ImmediateDataSource } from "../../engine/data/data/DataSources.js";
import type { Table } from "../../engine/data/data/Table.js";
import type { TableManager } from "../../engine/data/data/TableManager.js";
import type { ColumnId } from "../../engine/identifiers/id/ColumnId.js";
import { TableAndColumnRenames } from "../../engine/identifiers/id/TableAndColumnRenames.js";
import type { TableId } from "../../engine/identifiers/id/TableId.js";
import { Aggregate } from "../../engine/transformations/transformations/Aggregate.js";
import { Calculate } from "../../engine/transformations/transformations/Calculate.js";
import { Filter } from "../../engine/transformations/transformations/Filter.js";
import { HideColumns } from "../../engine/transformations/transformations/HideColumns.js";
import { ManualEdit } from "../../engine/transformations/transformations/ManualEdit.js";
import { RTransformation } from "../../engine/transformations/transformations/RTransformation.js";
import { Sort } from "../../engine/transformations/transformations/Sort.js";
import { Transformation } from "../../engine/data/data/Transformation.js";
import { InternalException } from "../../engine/utility-error/error/InternalException.js";
import { UserException } from "../../engine/utility-error/error/UserException.js";
import { Pair } from "../../engine/utility-adt/utility/adt/Pair.js";

function has(table: Table, column: ColumnId): boolean
{
    try
    {
        return table.getData().getColumnOrNull(column) !== null;
    }
    catch (e)
    {
        if (e instanceof UserException || e instanceof InternalException)
            return false;
        throw e;
    }
}

/**
 * The table where the column which this one shows starts: a data table, or the Calculate or Aggregate
 * which works it out.  Failing that, the table it comes from which can't be renamed through.
 */
export function columnOrigin(manager: TableManager, table: Table, column: ColumnId): { readonly origin: Table } | { readonly blockedBy: Table }
{
    if (table instanceof ImmediateDataSource)
        return { origin: table };
    if (table instanceof Calculate || table instanceof Filter || table instanceof Sort || table instanceof HideColumns || table instanceof ManualEdit || table instanceof Aggregate)
    {
        // (A Calculate or Aggregate's own column, unless the Calculate is replacing a source column)
        const source = manager.getSingleTableOrNull(table.getSrcTableId());
        if (table instanceof Aggregate && table.getColumnExpressions().some(p => p.getFirst().equals(column)))
            return { origin: table };
        if (source !== null && has(source, column))
            return columnOrigin(manager, source, column);
        if (table instanceof Calculate && table.getCalculatedColumns().has(column))
            return { origin: table };
    }
    return { blockedBy: table };
}

// The table and all those which use it, directly or not
function withDependents(manager: TableManager, id: TableId): Table[]
{
    const ids: TableId[] = [id];
    for (let i = 0; i < ids.length; i++)
    {
        for (const t of manager.getAllTables())
        {
            if (t instanceof Transformation && [...t.getSources()].some(s => s.equals(ids[i])) && !ids.some(x => x.equals(t.getId())))
                ids.push(t.getId());
        }
    }
    return ids.flatMap(i => manager.getSingleTableOrNull(i) ?? []);
}

// How much of each table works: its number of columns, and of those which can be read, or null if none
function health(tables: readonly Table[]): ({ readonly columns: number, readonly working: number } | null)[]
{
    const works = (read: () => void): boolean =>
    {
        try
        {
            read();
            return true;
        }
        catch (e)
        {
            if (e instanceof UserException || e instanceof InternalException)
                return false;
            throw e;
        }
    };
    return tables.map(t =>
    {
        let columns: readonly Column[] = [];
        let length = 0;
        if (!works(() => { columns = t.getData().getColumns(); length = t.getData().getLength(); }))
            return null;
        return { columns: columns.length, working: columns.filter(c => works(() => { if (length > 0) c.getType().getCollapsed(0); else c.getType().getType(); })).length };
    });
}

/** Whether any table uses this one. */
export function isUsed(manager: TableManager, table: Table): boolean
{
    return withDependents(manager, table.getId()).length > 1;
}

/**
 * Renames the column where it starts.  Returns why not, if it can't be done, in which case nothing is
 * changed.
 */
export function renameColumnAtOrigin(manager: TableManager, origin: Table, from: ColumnId, to: ColumnId): string | null
{
    const originId = origin.getId();
    const tables = withDependents(manager, originId);
    const clash = tables.find(t => has(t, to));
    if (clash !== undefined)
        return "Table " + clash.getId().getRaw() + " already has a column named " + to.getRaw() + ".";
    // (R code isn't rewritten)
    const r = tables.find(t => t instanceof RTransformation);
    if (r !== undefined)
        return "Table " + r.getId().getRaw() + " runs R code, which may use the old name.";

    const rename = (a: ColumnId, b: ColumnId): void =>
    {
        manager.editData(originId, null, new TableAndColumnRenames([[originId, new Pair<TableId | null, Iterable<readonly [ColumnId, ColumnId]>>(originId, [[a, b]])]]));
    };
    const ids = tables.map(t => t.getId());
    const current = (): Table[] => ids.flatMap(i => manager.getSingleTableOrNull(i) ?? []);
    const before = health(tables);
    rename(from, to);
    const after = health(current());
    const broken = before.findIndex((b, i) =>
    {
        const a = after[i] ?? null;
        return b !== null && (a === null || a.columns !== b.columns || a.working < b.working);
    });
    if (broken === -1)
        return null;
    rename(to, from);
    return "Table " + ids[broken]!.getRaw() + " would stop working.";
}
