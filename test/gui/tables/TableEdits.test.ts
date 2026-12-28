// Port of test.gui.table.TestTableEdits (tests-gui-tables): renaming a table (its name field) and a
// column (its header's dialog), and deleting columns and tables (by key or menu), with chains of
// transformations of a data table (docs/gui-spec/tables.md).
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { CellPosition } from "../../../src/engine/data/data/CellPosition.js";
import { ImmediateDataSource } from "../../../src/engine/data/data/DataSources.js";
import { EditableRecordSet } from "../../../src/engine/data/data/EditableRecordSet.js";
import { MemoryBooleanColumn } from "../../../src/engine/data/data/MemoryBooleanColumn.js";
import { MemoryNumericColumn } from "../../../src/engine/data/data/MemoryNumericColumn.js";
import { EditableColumn } from "../../../src/engine/data/data/EditableColumn.js";
import { Table } from "../../../src/engine/data/data/Table.js";
import type { TableManager } from "../../../src/engine/data/data/TableManager.js";
import { Expression, IdentExpression, NumericLiteral } from "../../../src/engine/expressions/transformations/expression/Expressions.js";
import { ExpressionVisitorFlat } from "../../../src/engine/expressions/transformations/expression/visitor/ExpressionVisitorFlat.js";
import type { ExpressionIdentifier } from "../../../src/engine/anns/Annotations.js";
import { FunctionList } from "../../../src/engine/functions/transformations/function/FunctionList.js";
import { ColumnId } from "../../../src/engine/identifiers/id/ColumnId.js";
import { TableId } from "../../../src/engine/identifiers/id/TableId.js";
import { Decimal } from "../../../src/engine/java/JavaBigDecimal.js";
import { HashMap } from "../../../src/engine/java/HashMap.js";
import { JavaRandom } from "../../../src/engine/java/JavaRandom.js";
import { Aggregate } from "../../../src/engine/transformations/transformations/Aggregate.js";
import { Concatenate } from "../../../src/engine/transformations/transformations/Concatenate.js";
import { Calculate } from "../../../src/engine/transformations/transformations/Calculate.js";
import { Filter } from "../../../src/engine/transformations/transformations/Filter.js";
import { ManualEdit } from "../../../src/engine/transformations/transformations/ManualEdit.js";
import { Sort } from "../../../src/engine/transformations/transformations/Sort.js";
import type { TypeManager } from "../../../src/engine/types/data/datatype/TypeManager.js";
import { NumberInfo } from "../../../src/engine/types/data/datatype/NumberInfo.js";
import { Either } from "../../../src/engine/utility-adt/utility/adt/Either.js";
import { Pair } from "../../../src/engine/utility-adt/utility/adt/Pair.js";
import { RectangleBounds } from "../../../src/gui-logic/stf/gui/grid/RectangleBounds.js";
import type { VirtualGrid } from "../../../src/gui-logic/stf/gui/grid/VirtualGrid.js";
import { GridTableDisplay } from "../../../src/gui/grid/GridTableDisplay.js";
import { GenDataTypeMaker } from "../../engine/tests-functions/fixtures/gen/type/GenDataTypeMaker.js";
import { writeInCell } from "../base/writeInCell.js";
import { enterType } from "../base/enterType.js";
import { TypeExpression } from "../../../src/engine/expressions/transformations/expression/type/TypeExpressions.js";
import { DataType } from "../../../src/engine/types/data/datatype/DataType.js";
import { DataTypeUtility } from "../../../src/engine/types/data/datatype/DataTypeUtility.js";
import type { Value } from "../../../src/engine/utility/utility/Value.js";
import { isMac } from "../../../src/gui/shortcuts.js";
import { TBasicUtil } from "../../engine/tests-basic/fixtures/data/TBasicUtil.js";
import { GenTypeAndValueGen } from "../../engine/tests-functions/fixtures/gen/type/GenTypeAndValueGen.js";
import { copyTaggedTypes } from "../../support/typeManagers.js";
import { ColumnDialogDetails, enterColumnDetails } from "../base/enterColumnDetails.js";
import { checkProperty } from "../../support/quickcheck.js";
import { GenRandom } from "../../engine/tests-basic/fixtures/gen/GenRandom.js";
import { TFunctionUtil } from "../../engine/tests-functions/fixtures/functions/TFunctionUtil.js";
import { GenColumnId } from "../../engine/tests-tables/fixtures/gen/GenColumnId.js";
import { GenTableId } from "../../engine/tests-tables/fixtures/gen/GenTableId.js";
import { clickOnItemInBounds, rectangleBoundsScreen, clickAt, waitForItemInBounds } from "../base/clickTableLocation.js";
import { triggerTableHeaderContextMenu } from "../base/clickOnTableHeader.js";
import { push, write } from "../base/keyboard.js";
import { keyboardMoveTo, keyboardMoveToTableCell, waitForScrollToStop } from "../base/scrollTo.js";
import { selectAllCurrentTextField } from "../base/textField.js";
import { closeApp, engineHost, renderApp, savedFile, waitForLoaded, type RenderedApp } from "../fixtures/app.js";
import { settled } from "../base/settled.js";

/*
 * We glue together all combinations of two transforms, from:
 *  - Sort
 *  - Filter
 *  - Calculate
 *  - ManualEdit
 *
 * We also make some Concatenates and Aggregates
 */

const booleans = [true, false, false];
const numbers = [5, 4, 3];
const sortBy = [new Pair(new ColumnId("Boolean" as ExpressionIdentifier), Sort.Direction.ASCENDING), new Pair(new ColumnId("Number" as ExpressionIdentifier), Sort.Direction.DESCENDING)];
const originalTableTopLeft = new CellPosition(CellPosition.row(2), CellPosition.col(2));
const originalColumns = 2;

interface Setup
{
    readonly app: RenderedApp;
    readonly srcId: TableId;
    readonly tableCount: number;
    readonly transformPositions: Map<string, CellPosition>;
    readonly postRenameChecks: Map<string, (t: Table, newCol: ColumnId) => void>;
}

let app: RenderedApp | null = null;
afterEach(async () =>
{
    if (app !== null)
        await closeApp(app);
    app = null;
});

function makeFilterCalcExpression(typeManager: TypeManager): Expression
{
    // This is the original expression.  But to prevent type errors we adjust it to the below which
    // will only give runtime errors, not type-checker errors:
    //String src = "(column\\\\Number >= 4) & column\\\\Boolean";
    const src = "(column\\\\Number >= @call function\\\\from text(\"4\")) & (column\\\\Boolean = @call function\\\\from text(\"true\"))";
    return TFunctionUtil.parseExpression(src, typeManager, FunctionList.getFunctionLookup(typeManager.getUnitManager()));
}

// Java: start: the source table and its transformations, then the main window with thinner columns
async function start(): Promise<Setup>
{
    const transformPositions = new Map<string, CellPosition>();
    const postRenameChecks = new Map<string, (t: Table, newCol: ColumnId) => void>();
    let srcId: TableId | null = null;
    let tableCount = 0;
    const content = savedFile(manager =>
    {
        const src = new ImmediateDataSource(manager, new Table.InitialLoadDetails(null, null, originalTableTopLeft, null), new EditableRecordSet([
            rs => new MemoryBooleanColumn(rs, new ColumnId("Boolean" as ExpressionIdentifier), booleans.map(b => Either.right<string, boolean>(b)), false),
            rs => new MemoryNumericColumn(rs, new ColumnId("Number" as ExpressionIdentifier), NumberInfo.DEFAULT, numbers.map(n => Either.right<string, Decimal>(new Decimal(n))), new Decimal(6)),
        ], () => 3));
        srcId = src.getId();
        manager.record(src);
        addTransforms(manager, src.getId(), 0, nextPos(src), new Map(), new JavaRandom(10n), transformPositions, postRenameChecks);
        tableCount = manager.getAllTables().length;
    });
    const a = app = await renderApp([{ name: "P", content }], 0);
    await waitForLoaded();
    await vi.waitUntil(() => engineHost(a).tableManager.getAllTables().length === tableCount, { timeout: 10000 });
    const grid = virtualGrid(a);
    // Make columns thinner so everything fits on screen easily:
    for (let c = 0; c < 12; c++)
        grid._test_setColumnWidth(c, 60.0);
    await vi.waitUntil(() => document.querySelectorAll(".table-display-table-title").length === tableCount);
    // The grid learns the tables' lengths one at a time, and a table that turns out longer is moved aside to
    // keep clear of its neighbours, so the places the tests read would be stale: wait for every length
    // (a table with an error or a check shows none)
    await vi.waitUntil(() => engineHost(a).tableManager.getAllTables().every(t =>
    {
        const d = display(a, t.getId().getRaw());
        if (d.info.error !== null || d.info.check !== null)
            return true;
        try
        {
            return d.currentKnownRows === t.getData().getLength();
        }
        catch
        {
            return true;
        }
    }), { timeout: 30000 });
    await settled();
    return { app: a, srcId: srcId!, tableCount, transformPositions, postRenameChecks };
}

function virtualGrid(a: RenderedApp): VirtualGrid
{
    return a.mainWindow()!.grid()!.grid;
}

function display(a: RenderedApp, id: string): GridTableDisplay
{
    return a.mainWindow()!.grid()!.displays().find(d => d.info.id === id)!;
}

function count(selector: string): number
{
    return document.querySelectorAll(selector).length;
}

function ch(r: JavaRandom): string
{
    return String.fromCharCode("A".charCodeAt(0) + r.nextInt(26));
}

// Returns next target position
// unavailableTables points from a table to all its directly derived tables that shouldn't be available to it
function addTransforms(manager: TableManager, srcId: TableId, depth: number, targetPos: CellPosition, unavailableTables: Map<string, string[]>, r: JavaRandom, transformPositions: Map<string, CellPosition>, postRenameChecks: Map<string, (t: Table, newCol: ColumnId) => void>): CellPosition
{
    const sortId = new TableId(ch(r) + srcId.getRaw() + " then Sort");
    const sort = new Sort(manager, new Table.InitialLoadDetails(sortId, null, targetPos, null), srcId, sortBy);
    manager.record(sort);
    transformPositions.set(sortId.getRaw(), targetPos);
    targetPos = nextPos(sort);
    postRenameChecks.set(sortId.getRaw(), (t, newCol) =>
    {
        expect((t as Sort).getSortBy()[0]!.getFirst().equals(newCol)).toBe(true);
    });

    const filterId = new TableId(ch(r) + srcId.getRaw() + " then Filter");
    const filter = new Filter(manager, new Table.InitialLoadDetails(filterId, null, targetPos, null), srcId, makeFilterCalcExpression(manager.getTypeManager()));
    manager.record(filter);
    transformPositions.set(filterId.getRaw(), targetPos);
    targetPos = nextPos(filter);

    const calculateId = new TableId(ch(r) + srcId.getRaw() + " then Calculate");
    const calc = new Calculate(manager, new Table.InitialLoadDetails(calculateId, null, targetPos, null), srcId, new HashMap<ColumnId, Expression>([[new ColumnId("Boolean" as ExpressionIdentifier), IdentExpression.column(new ColumnId("Boolean" as ExpressionIdentifier))]]));
    manager.record(calc);
    transformPositions.set(calculateId.getRaw(), targetPos);
    targetPos = nextPos(calc);
    postRenameChecks.set(calculateId.getRaw(), (t, c) =>
    {
        expect([...(t as Calculate).getCalculatedColumns().values()][0]!.equals(IdentExpression.column(c))).toBe(true);
    });

    const manualId = new TableId(ch(r) + srcId.getRaw() + " then Edit");
    const manualEdit = new ManualEdit(manager, new Table.InitialLoadDetails(manualId, null, targetPos, null), srcId, null, []);
    manager.record(manualEdit);
    transformPositions.set(manualId.getRaw(), targetPos);
    targetPos = nextPos(manualEdit);

    const agg1Id = new TableId(ch(r) + srcId.getRaw() + " then Aggregate1");
    // Must have two columns to make counts right
    const agg1 = new Aggregate(manager, new Table.InitialLoadDetails(agg1Id, null, targetPos, null), srcId, [new Pair<ColumnId, Expression>(new ColumnId("AggCol" as ExpressionIdentifier), new NumericLiteral(new Decimal(0), null))], [new ColumnId("Boolean" as ExpressionIdentifier)]);
    manager.record(agg1);
    transformPositions.set(agg1Id.getRaw(), targetPos);
    targetPos = nextPos(agg1);
    postRenameChecks.set(agg1Id.getRaw(), (t, newCol) =>
    {
        expect((t as Aggregate).getSplitBy()[0]!.equals(newCol)).toBe(true);
    });

    const agg2Id = new TableId(ch(r) + srcId.getRaw() + " then Aggregate2");
    // Must have two columns to make counts right
    const agg2 = new Aggregate(manager, new Table.InitialLoadDetails(agg2Id, null, targetPos, null), srcId, [new Pair<ColumnId, Expression>(new ColumnId("AggCol" as ExpressionIdentifier), IdentExpression.column(new ColumnId("Boolean" as ExpressionIdentifier)))], [new ColumnId("Number" as ExpressionIdentifier)]);
    manager.record(agg2);
    transformPositions.set(agg2Id.getRaw(), targetPos);
    targetPos = nextPos(agg2);
    postRenameChecks.set(agg2Id.getRaw(), (t, newCol) =>
    {
        assertSameLastIdent(newCol, (t as Aggregate).getColumnExpressions()[0]!.getSecond());
    });

    // A concatenation of the source with itself, which has the same columns and so is checked for renames
    // by name alone.  (It isn't built upon further, to keep the number of tables down.)
    const concatId = new TableId(ch(r) + srcId.getRaw() + " then Concatenate");
    const concat = new Concatenate(manager, new Table.InitialLoadDetails(concatId, null, targetPos, null), [srcId, srcId], Concatenate.IncompleteColumnHandling.DEFAULT, false);
    manager.record(concat);
    transformPositions.set(concatId.getRaw(), targetPos);
    targetPos = nextPos(concat);

    const derived = [sortId, filterId, calculateId, manualId, agg1Id, agg2Id, concatId];
    for (const tableId of derived)
    {
        const list = unavailableTables.get(srcId.getRaw()) ?? [];
        list.push(tableId.getRaw());
        unavailableTables.set(srcId.getRaw(), list);
    }
    checkAvailability(manager, unavailableTables);

    depth += 1;
    if (depth < 3)
    {
        for (const tableId of derived)
        {
            // Can't build on Aggregate as different columns (or on the concatenation, for size):
            if (!tableId.equals(agg1Id) && !tableId.equals(agg2Id) && !tableId.equals(concatId))
                targetPos = addTransforms(manager, tableId, depth, targetPos, unavailableTables, r, transformPositions, postRenameChecks);
        }
    }

    return targetPos;
}

function assertSameLastIdent(column: ColumnId, expression: Expression): void
{
    expect(expression.visit(new class extends ExpressionVisitorFlat<string | null>
    {
        protected makeDef(): string | null
        {
            return null;
        }

        public override ident(_self: IdentExpression, _namespace: ExpressionIdentifier | null, idents: readonly ExpressionIdentifier[]): string | null
        {
            return idents[idents.length - 1]!;
        }
    }())).toBe(column.getRaw());
}

// unavailableTables points from a table to all its directly derived tables that shouldn't be available to it
function checkAvailability(manager: TableManager, unavailableTables: Map<string, string[]>): void
{
    const allTables = manager.getAllTables().map(t => t.getId().getRaw());
    // I think this is only O(N^2) but N is small anyway
    for (const tableId of allTables)
    {
        const available = new Set(allTables);
        removeAllMapped(unavailableTables, available, tableId);
        expect(new Set(manager.getAllTablesAvailableTo(new TableId(tableId), true).map(t => t.getId().getRaw()))).toEqual(available);
        available.delete(tableId);
        expect(new Set(manager.getAllTablesAvailableTo(new TableId(tableId), false).map(t => t.getId().getRaw()))).toEqual(available);
    }
}

function removeAllMapped(unavailableTables: Map<string, string[]>, available: Set<string>, tableId: string): void
{
    for (const id of unavailableTables.get(tableId) ?? [])
    {
        available.delete(id);
        removeAllMapped(unavailableTables, available, id);
    }
}

function nextPos(table: Table): CellPosition
{
    const right = table._test_getPrevPosition().offsetByRowCols(0, 5);
    // Wrap beyond certain point:
    if (right.columnIndex > 20)
        return new CellPosition(table._test_getPrevPosition().offsetByRowCols(8, 0).rowIndex, CellPosition.col(2));
    else
        return right;
}

test("testRenameTable", async () =>
{
    const s = await start();
    const grid = virtualGrid(s.app);
    await checkProperty([new GenTableId()], async (newTableId: TableId) =>
    {
        // N tables, 2 columns each:
        expect(count(".table-display-table-title")).toBe(s.tableCount);
        expect(count(".table-display-column-title")).toBe(s.tableCount * 2);
        const rectangleBounds = new RectangleBounds(originalTableTopLeft, originalTableTopLeft.offsetByRowCols(0, originalColumns));
        await clickOnItemInBounds(".table-display-table-title .table-name-text-field", grid, rectangleBounds);
        await selectAllCurrentTextField();
        await write(newTableId.getRaw());
        // Different ways of exiting:

        // Click on right-hand end of table header:
        const headerBox = rectangleBoundsScreen(grid, rectangleBounds);
        const point = { x: headerBox.right - 2, y: headerBox.top + 2 };
        await clickAt(document.elementFromPoint(point.x, point.y)!, point);

        // Renaming involves thread hopping, so wait for a bit:
        const expected = new Set([newTableId.getRaw(), ...s.transformPositions.keys()]);
        await vi.waitUntil(() => setEquals(new Set(engineHost(s.app).tableManager.getAllTables().map(t => t.getId().getRaw())), expected), { timeout: 5000 });
        // Check we haven't amassed multiple tables during the rename re-runs:
        await vi.waitUntil(() => count(".table-display-table-title") === s.tableCount);
        expect(count(".table-display-column-title")).toBe(s.tableCount * 2);
    }, { trials: 3 });
}, 120_000);

test("testRenameColumn", async () =>
{
    const s = await start();
    const grid = virtualGrid(s.app);
    await checkProperty([new GenColumnId()], async (newColumnId: ColumnId) =>
    {
        const manager = engineHost(s.app).tableManager;
        const src = manager.getAllTables().find(t => t instanceof ImmediateDataSource)!;
        if (src.getData().getColumnIds().some(c => c.equals(newColumnId)))
            return; // In the rare case we try to rename to an existing column name, skip

        // 3 tables, 2 columns each:
        expect(count(".table-display-table-title")).toBe(s.tableCount);
        expect(count(".table-display-column-title")).toBe(s.tableCount * 2);
        const rectangleBounds = new RectangleBounds(originalTableTopLeft, originalTableTopLeft.offsetByRowCols(1, 0));
        await clickOnItemInBounds(".table-display-column-title", grid, rectangleBounds);
        await userEvent.click(await vi.waitUntil(() => document.querySelector(".column-name-text-field"), { timeout: 5000 }));
        await selectAllCurrentTextField();
        await write(newColumnId.getRaw());
        await userEvent.click(document.querySelector(".ok-button")!);

        // Renaming involves thread hopping, so wait for a bit:
        await vi.waitUntil(() => document.querySelector(".edit-column-content") === null);
        await settled();
        // Fetch the sorted transformation and check the column names (checks rename, and propagation):
        await vi.waitUntil(() =>
        {
            for (const [id] of s.transformPositions)
            {
                const table = engineHost(s.app).tableManager.getSingleTableOrNull(new TableId(id));
                if (table === null)
                    return false;
                if (!(table instanceof Aggregate) && !setEquals(new Set(table.getData().getColumnIds().map(c => c.getRaw())), new Set(["Number", newColumnId.getRaw()])))
                    return false;
            }
            return true;
        }, { timeout: 5000 });

        for (const [id, check] of s.postRenameChecks)
            check(engineHost(s.app).tableManager.getSingleTableOrThrow(new TableId(id)), newColumnId);

        // Check we haven't amassed multiple tables during the rename re-runs:
        await vi.waitUntil(() => count(".table-display-table-title") === s.tableCount);
        await vi.waitUntil(() => count(".table-display-column-title") === s.tableCount * 2);
    }, { trials: 3 });
}, 120_000);

test("testDeleteColumn", async () =>
{
    const s = await start();
    const grid = virtualGrid(s.app);
    await checkProperty([new GenRandom()], async (r: JavaRandom) =>
    {
        const manager = engineHost(s.app).tableManager;
        // Pick a table and column:
        const columns = manager.getAllTables().flatMap(t => t.getData().getColumnIds().map(c => new Pair(t.getId(), c)));
        const picked = columns[r.nextInt(columns.length)]!;
        expect(manager.getSingleTableOrThrow(picked.getFirst()).getData().getColumnOrNull(picked.getSecond())).not.toBeNull();
        // Scroll to it
        const d = display(s.app, picked.getFirst().getRaw());
        document.querySelector<HTMLElement>("[data-testid=grid]")!.focus();
        // (To where its first row is: a table with no rows, such as a Filter's that keeps none, or one the
        // grid shows an error for, whose rows it doesn't load, has no cell there to wait for)
        const columnIndex = d.info.columnNames.indexOf(picked.getSecond().getRaw());
        const length = ((): number => { try { return manager.getSingleTableOrThrow(picked.getFirst()).getData().getLength(); } catch { return 0; } })();
        if (length === 0 || d.info.error !== null || d.info.check !== null)
            await keyboardMoveTo(grid, d.getPosition().offsetByRowCols(GridTableDisplay.HEADER_ROWS, columnIndex));
        else
            await keyboardMoveToTableCell(grid, d, 0, columnIndex);
        await push("ArrowUp");
        await push("ArrowUp");
        // (Java's checks found the header where it would be once the smooth scrolling ends)
        await waitForScrollToStop();
        // Either keyboard or context menu (the keyboard if another table's hat lies over the title, as
        // Java collapsed the hats first and there is no port of that):
        const title = r.nextBoolean() ? null
            // (The page's rows can still be catching up with the scroll, so look again until the title is there)
            : await waitForItemInBounds(".column-title", grid, () => grid.getSelection()!.getSelectionDisplayRectangle());
        if (title === null || document.elementFromPoint(title.point.x, title.point.y)?.closest(".table-hat") !== null)
        {
            await push(r.nextBoolean() ? "Backspace" : "Delete");
        }
        else
        {
            await clickAt(title.element, title.point, "right");
            await vi.waitUntil(() => document.querySelector(".context-menu") !== null);
            const deleteItem = document.querySelector(".id-virtGrid-column-delete");
            if (deleteItem !== null)
                await userEvent.click(deleteItem);
            else
                await push("Escape");
        }

        await settled();
        const table = engineHost(s.app).tableManager.getSingleTableOrThrow(picked.getFirst());
        const columnAfter = table.getData().getColumnOrNull(picked.getSecond());
        if (table instanceof ImmediateDataSource)
            expect(columnAfter).toBeNull();
        else
            expect(columnAfter).not.toBeNull(); // Can't delete from sort
    }, { trials: 2 });
}, 120_000);

test("testDeleteTable", async () =>
{
    const s = await start();
    const grid = virtualGrid(s.app);
    await checkProperty([new GenRandom()], async (r: JavaRandom) =>
    {
        const manager = engineHost(s.app).tableManager;
        // Pick a table and column:
        const picked = manager.getAllTables()[r.nextInt(manager.getAllTables().length)]!;
        expect(manager.getSingleTableOrNull(picked.getId())).not.toBeNull();
        // Scroll to it
        const position = display(s.app, picked.getId().getRaw()).getPosition();
        document.querySelector<HTMLElement>("[data-testid=grid]")!.focus();
        // Either keyboard or context menu:
        if (r.nextBoolean())
        {
            await keyboardMoveTo(grid, position);
            await push(r.nextBoolean() ? "Backspace" : "Delete");
        }
        else
        {
            await triggerTableHeaderContextMenu(grid, position);
            await userEvent.click(await vi.waitUntil(() => document.querySelector(".id-tableDisplay-menu-delete")));
        }

        await vi.waitUntil(() => engineHost(s.app).tableManager.getSingleTableOrNull(picked.getId()) === null);
        const button = await vi.waitUntil(() => document.querySelector<HTMLElement>(".create-table-grid-button"), { timeout: 2000 });
        expect(button.checkVisibility(), "New button showing").toBe(true);
    }, { trials: 2 });
}, 120_000);

const originalRows = 3;
const originalNames = ["Boolean", "Number"];

// The columns of every table (but an Aggregate's, which are its own) after a column was added to the source
function checkAddedColumn(s: Setup, newIndex: number, details: ColumnDialogDetails): void
{
    for (const table of engineHost(s.app).tableManager.getAllTables())
    {
        if (table instanceof Aggregate)
            continue;
        const columns = table.getData().getColumns();
        expect(columns.length, table.getId().getRaw()).toBe(originalColumns + 1);
        // The original two columns keep their names, in order, around the new one:
        const names = columns.map(c => c.getName().getRaw());
        const expectedNames = ["Boolean", "Number"];
        expectedNames.splice(newIndex, 0, details.columnId.getRaw());
        expect(names, table.getId().getRaw()).toEqual(expectedNames);
        const added = columns[newIndex]!;
        expect(added.getType().getType().equals(details.dataType), added.getType().getType().toString() + " vs " + details.dataType.toString()).toBe(true);
        if (added instanceof EditableColumn)
            TBasicUtil.assertValueEqual("", details.defaultValue, added.getDefaultValue());
    }
}

// Where the grid shows each table (which can differ from where the file puts it, as a table that turns out
// longer than expected is moved aside to keep clear of its neighbours)
function shownPositions(s: Setup): Map<string, CellPosition>
{
    return new Map(engineHost(s.app).tableManager.getAllTables().map(t => [t.getId().getRaw(), display(s.app, t.getId().getRaw()).getPosition()]));
}

// The source table stays exactly where it was.  Java checked that no table moved, but the grid keeps tables
// clear of each other by moving them aside to the right, and the new column widens the tables, so a table
// (many of them, with the tall Concatenates) can be moved right of where it was: it never moves up, down or left.
function checkTablesNotMoved(s: Setup, before: Map<string, CellPosition>): void
{
    const after = shownPositions(s);
    expect(after.size).toBe(before.size);
    expect(after.get(s.srcId.getRaw())?.equals(before.get(s.srcId.getRaw())!)).toBe(true);
    const moved = [...before].filter(([id, position]) => after.get(id)!.rowIndex !== position.rowIndex || after.get(id)!.columnIndex < position.columnIndex).map(([id, position]) => id + " was " + position + " now " + after.get(id));
    expect(moved).toEqual([]);
}

// Java: @Ignore // TODO restore
test("testAddColumnAtRight", async () =>
{
    const s = await start();
    const grid = virtualGrid(s.app);
    await checkProperty([new GenRandom(), new GenColumnId(), new GenTypeAndValueGen()], async (r: JavaRandom, name: ColumnId, typeAndValueGen: GenTypeAndValueGen.TypeAndValueGen) =>
    {
        const manager = engineHost(s.app).tableManager;
        copyTaggedTypes(manager.getTypeManager(), typeAndValueGen.getTypeManager());
        for (const table of manager.getAllTables())
            expect(table.getData().getColumns().length).toBe(originalColumns);
        if (originalNames.includes(name.getRaw()))
            return; // In the rare case we try to add an existing column name, skip
        const before = shownPositions(s);
        // The arrow to the right of one of the header rows or data rows (the two header rows above the first).
        // A hat of another table can lie over one, which a user would click another of the arrows for:
        const firstRow = r.nextInt(originalRows + 2);
        let row = -1;
        let found: Awaited<ReturnType<typeof waitForItemInBounds>> | null = null;
        for (let i = 0; i < originalRows + 2 && found === null; i++)
        {
            row = 1 + (firstRow + i) % (originalRows + 2);
            const candidate = await waitForItemInBounds(".expand-arrow", grid, () => new RectangleBounds(originalTableTopLeft.offsetByRowCols(row, 0), originalTableTopLeft.offsetByRowCols(row, originalColumns)));
            if (document.elementFromPoint(candidate.point.x, candidate.point.y) === candidate.element)
                found = candidate;
        }
        expect(found, "an arrow with nothing over it").not.toBeNull();
        await clickAt(found!.element, found!.point);
        await vi.waitUntil(() => document.activeElement?.classList.contains("column-name-text-field") === true, { timeout: 5000 }).catch(() => { throw new Error("Row " + row + ": dialog " + (document.querySelector(".edit-column-content") !== null) + ", focus on " + document.activeElement?.outerHTML.slice(0, 100)); });

        const columnDetails = new ColumnDialogDetails(name, typeAndValueGen.getType(), typeAndValueGen.makeValue());
        await enterColumnDetails(columnDetails, new JavaRandom(BigInt(r.nextInt()) + 100n));
        await vi.waitUntil(() => engineHost(s.app).tableManager.getAllTables().every(t => t instanceof Aggregate || t.getData().getColumns().length === originalColumns + 1), { timeout: 10000 });
        await settled();

        checkTablesNotMoved(s, before);
        checkAddedColumn(s, originalColumns, columnDetails);
    }, { trials: 1 });
}, 180_000);

// Java: @Ignore // TODO restore
test("testAddColumnBeforeAfter", async () =>
{
    const s = await start();
    const grid = virtualGrid(s.app);
    await checkProperty([new GenRandom(), new GenColumnId(), new GenTypeAndValueGen()], async (r: JavaRandom, name: ColumnId, typeAndValueGen: GenTypeAndValueGen.TypeAndValueGen) =>
    {
        const manager = engineHost(s.app).tableManager;
        copyTaggedTypes(manager.getTypeManager(), typeAndValueGen.getTypeManager());
        // N tables, 2 columns each:
        expect(count(".table-display-table-title")).toBe(s.tableCount);
        expect(count(".table-display-column-title")).toBe(s.tableCount * 2);
        if (originalNames.includes(name.getRaw()))
            return; // In the rare case we try to add an existing column name, skip

        // Add before or after one of the columns:
        const addBefore = r.nextBoolean();
        const targetIndex = r.nextInt(originalColumns);
        // Bring up the context menu of its header and click the item:
        const titleBounds = new RectangleBounds(originalTableTopLeft.offsetByRowCols(1, targetIndex), originalTableTopLeft.offsetByRowCols(1, targetIndex));
        const { element, point } = await waitForItemInBounds(".column-title", grid, () => titleBounds);
        await clickAt(element, point, "right");
        await vi.waitUntil(() => document.querySelector(".context-menu") !== null);
        await userEvent.click(await vi.waitUntil(() => document.querySelector(addBefore ? ".id-virtGrid-column-addBefore" : ".id-virtGrid-column-addAfter")));
        await vi.waitUntil(() => document.activeElement?.classList.contains("column-name-text-field") === true, { timeout: 5000 });

        const columnDetails = new ColumnDialogDetails(name, typeAndValueGen.getType(), typeAndValueGen.makeValue());
        await enterColumnDetails(columnDetails, new JavaRandom(BigInt(r.nextInt()) + 100n));
        await vi.waitUntil(() => engineHost(s.app).tableManager.getAllTables().every(t => t instanceof Aggregate || t.getData().getColumns().length === originalColumns + 1), { timeout: 10000 });
        await settled();

        // One more column in each table (but the Aggregates, which have their own):
        expect(manager.getAllTables().length).toBe(s.tableCount);
        checkAddedColumn(s, targetIndex + (addBefore ? 0 : 1), columnDetails);
    }, { trials: 1 });
}, 180_000);

// No two tables' areas touch (Java's checkNoOverlap also checked that no cells overlap, which here is the
// canvas's business: the page has no node for each cell)
function checkNoOverlap(s: Setup): void
{
    const bounds = engineHost(s.app).tableManager.getAllTables().map((t): { id: string, bounds: RectangleBounds } =>
    {
        const d = display(s.app, t.getId().getRaw());
        return { id: t.getId().getRaw(), bounds: new RectangleBounds(d.getPosition(), d.getBottomRightIncl()) };
    });
    for (const a of bounds)
        for (const b of bounds)
            if (a !== b)
                expect(a.bounds.touches(b.bounds), "Bounds " + a.id + a.bounds + " and " + b.id + b.bounds + " touching").toBe(false);
}

// Java: @Ignore // TODO restore
test("testTableDrag", async () =>
{
    const s = await start();
    const grid = virtualGrid(s.app);
    await checkProperty([new GenRandom()], async (r: JavaRandom) =>
    {
        checkNoOverlap(s);
        // Pick a table:
        const tables = engineHost(s.app).tableManager.getAllTables();
        const table = tables[r.nextInt(tables.length)]!;
        const tableDisplay = display(s.app, table.getId().getRaw());
        const original = tableDisplay.getPosition();
        // Drag from the right-hand end of its name row to where its top left should go (kept within the view):
        const scroller = document.querySelector<HTMLElement>("[data-testid=grid]")!;
        const view = scroller.getBoundingClientRect();
        let dest = original.offsetByRowCols(r.nextInt(4) - 1, r.nextInt(7) - 1);
        const shift = (): { x: number, y: number } =>
        {
            const from = rectangleBoundsScreen(grid, new RectangleBounds(original, original));
            const to = rectangleBoundsScreen(grid, new RectangleBounds(dest, dest));
            return { x: to.left - from.left, y: to.top - from.top };
        };
        const title = document.querySelector<HTMLElement>(`[data-table="${CSS.escape(table.getId().getRaw())}"] .table-title`)!;
        // (Scrolled to directly: moving the selection near it can't be relied on, as the cells next to it can be
        // in the margin or in another table, which the selection doesn't stop at one by one)
        title.scrollIntoView({ block: "center", inline: "center" });
        await waitForScrollToStop();
        const titleBox = title.getBoundingClientRect();
        // A point on the name row that nothing lies over (a neighbouring table's hat can), not on the name field:
        const y = titleBox.top + titleBox.height / 2;
        let start: { x: number, y: number } | null = null;
        for (let x = titleBox.right - 3; x > titleBox.left && start === null; x -= 4)
        {
            const top = document.elementFromPoint(x, y);
            if (top !== null && top.closest(".table-title") === title && top.closest("input, textarea, .table-name-text-field") === null)
                start = { x, y };
        }
        if (start === null)
            return; // The whole name row is covered, so there is nothing for a user to drag
        const startPoint = start;
        const inView = (): boolean => startPoint.x + shift().x < view.right - 10 && startPoint.x + shift().x > view.left + 10 && startPoint.y + shift().y < view.bottom - 10 && startPoint.y + shift().y > view.top + 30;
        // (Moving the destination back towards where it was, a step at a time)
        const towards = (v: number, o: number): number => v > o ? v - 1 : v < o ? v + 1 : v;
        while (!inView() && !dest.equals(original))
            dest = new CellPosition(towards(dest.rowIndex, original.rowIndex), towards(dest.columnIndex, original.columnIndex));
        const end = { x: startPoint.x + shift().x, y: startPoint.y + shift().y };
        const init = { bubbles: true, pointerId: 1, button: 0 };
        const target = document.elementFromPoint(startPoint.x, startPoint.y)!;
        target.dispatchEvent(new PointerEvent("pointerdown", { ...init, buttons: 1, clientX: startPoint.x, clientY: startPoint.y }));
        scroller.dispatchEvent(new PointerEvent("pointermove", { ...init, buttons: 1, clientX: (startPoint.x + end.x) / 2, clientY: (startPoint.y + end.y) / 2 }));
        scroller.dispatchEvent(new PointerEvent("pointermove", { ...init, buttons: 1, clientX: end.x, clientY: end.y }));
        scroller.dispatchEvent(new PointerEvent("pointerup", { ...init, buttons: 0, clientX: end.x, clientY: end.y }));
        await settled();

        // Check the table actually moved (it can be moved aside, but not back to where it was):
        if (dest.columnIndex >= original.columnIndex && dest.rowIndex >= original.rowIndex && !dest.equals(original))
            expect(tableDisplay.getPosition().equals(original), "Dragged from " + original + " to " + dest).toBe(false);
        checkNoOverlap(s);
    }, { trials: 8 });
}, 180_000);
const ctrlCmd = (key: string): string => isMac() ? `{Meta>}${key}{/Meta}` : `{Control>}${key}{/Control}`;

// Clicks the type or the name of the source table's column, whichever of the two (in the order given) has
// nothing over it (a neighbouring table's hat can), and waits for the type editor to be showing.
// Returns false if neither can be clicked (a test then fails: the table here is at the left, with nothing near).
async function openColumnTypeEditor(s: Setup, columnIndex: number, typeFirst: boolean): Promise<boolean>
{
    const grid = virtualGrid(s.app);
    const rows = typeFirst ? [2, 1] : [1, 2];
    for (const row of rows)
    {
        const position = originalTableTopLeft.offsetByRowCols(row, columnIndex);
        const found = await waitForItemInBounds(row === 2 ? ".table-display-column-type" : ".table-display-column-title", grid, () => new RectangleBounds(position, position));
        if (document.elementFromPoint(found.point.x, found.point.y)?.closest(row === 2 ? ".table-display-column-type" : ".table-display-column-title") !== found.element)
            continue;
        await clickAt(found.element, found.point);
        await vi.waitUntil(() => document.querySelector(".type-editor") !== null, { timeout: 5000 });
        return true;
    }
    return false;
}

// Replaces what is in the type editor with the type, then clicks OK
async function enterNewType(dataType: DataType, r: JavaRandom): Promise<void>
{
    await userEvent.click(document.querySelector(".type-editor")!);
    await userEvent.keyboard(ctrlCmd("a"));
    await push("Delete");
    await enterType(TypeExpression.fromDataType(dataType), r);
    await push("Escape");
    await userEvent.click(document.querySelector(".ok-button")!);
}

// Java: @Ignore // TODO restore
test("testChangeColumnType", async () =>
{
    await checkProperty([new GenDataTypeMaker(undefined, true), new GenRandom()], async (dataTypeMaker: GenDataTypeMaker.DataTypeMaker, r: JavaRandom) =>
    {
        // (Each trial starts again, as it changes the data)
        if (app !== null)
            await closeApp(app);
        app = null;
        const s = await start();
        const grid = virtualGrid(s.app);
        const manager = engineHost(s.app).tableManager;
        const swappedType = dataTypeMaker.makeType();
        copyTaggedTypes(manager.getTypeManager(), dataTypeMaker.getTypeManager());
        const changeBoolean = r.nextBoolean(); // Otherwise, numeric B
        const columnIndex = changeBoolean ? 0 : 1;
        const changedColumnId = new ColumnId((changeBoolean ? "Boolean" : "Number") as ExpressionIdentifier);

        // Put a value of the new type in as an error before changing:
        const swappedValue = swappedType.makeValue();
        const swappedValueIndex = r.nextInt(originalRows);
        document.querySelector<HTMLElement>("[data-testid=grid]")!.focus();
        await keyboardMoveTo(grid, originalTableTopLeft.offsetByRowCols(3 + swappedValueIndex, columnIndex));
        await push("Enter");
        await vi.waitUntil(() => document.activeElement?.closest(".cell-editor") !== null && document.activeElement?.closest(".cell-editor") !== undefined);
        await userEvent.keyboard(ctrlCmd("a"));
        await push("Delete");
        await writeInCell(swappedType.getDataType(), swappedValue, r);
        await push("Enter");
        await settled();
        expect(document.querySelector(".type-editor")).toBeNull();

        expect(await openColumnTypeEditor(s, columnIndex, r.nextBoolean()), "a column header with nothing over it").toBe(true);
        // Clicking OK while the type is blank shouldn't work, the dialog should stay showing:
        await userEvent.click(document.querySelector(".type-editor")!);
        await userEvent.keyboard(ctrlCmd("a"));
        await push("Delete");
        await userEvent.click(document.querySelector(".ok-button")!);
        await settled();
        expect(document.querySelector(".type-editor")).not.toBeNull();
        // Should be fine this time with a valid type:
        await enterNewType(swappedType.getDataType(), r);
        await vi.waitUntil(() => document.querySelector(".type-editor") === null, { timeout: 5000 });
        await settled();

        const findOriginal = (): Table => manager.getAllTables().find(t => t instanceof ImmediateDataSource)!;
        // Check the type propagated to the transformations
        await vi.waitUntil(() => manager.getAllTables().every(t => t instanceof Aggregate || t.getData().getColumn(changedColumnId).getType().getType().equals(swappedType.getDataType())), { timeout: 10000 });

        // Work out what values we now expect in that column:
        let expectedAfterChange: Either<string, Value>[];
        let sameTypeAfterSwap: boolean;
        if (changeBoolean)
        {
            // true/false never valid as another type so unless we changed to boolean, all errors:
            sameTypeAfterSwap = swappedType.getDataType().equals(DataType.BOOLEAN);
            expectedAfterChange = booleans.map(b => sameTypeAfterSwap ? Either.right<string, Value>(DataTypeUtility.value(b)) : Either.left<string, Value>(b.toString()));
        }
        else
        {
            // Numbers not valid unless we swapped to another numeric type:
            sameTypeAfterSwap = DataTypeUtility.isNumber(swappedType.getDataType());
            expectedAfterChange = numbers.map(n => sameTypeAfterSwap ? Either.right<string, Value>(DataTypeUtility.value(new Decimal(n))) : Either.left<string, Value>(n.toString()));
        }
        // The text typed into the cell is read again as the new type when the type is changed, including in
        // the forms which only the cell's editor takes (a time with PM, a time zone's name without the offset).
        const swappedCellAfterChange: Either<string, Value> = Either.right(swappedValue);
        // (Every value is valid as Text, as it is)
        const toText = swappedType.getDataType().equals(DataType.TEXT);
        if (toText)
            expectedAfterChange = (changeBoolean ? booleans.map(String) : numbers.map(String)).map(s => Either.right<string, Value>(s));
        expectedAfterChange[swappedValueIndex] = swappedCellAfterChange;
        TBasicUtil.assertValueListEitherEqual("After first type change", expectedAfterChange, TBasicUtil.getAllCollapsedData(findOriginal().getData().getColumn(changedColumnId).getType(), originalRows));

        // Now change type back:
        expect(await openColumnTypeEditor(s, columnIndex, r.nextBoolean()), "a column header with nothing over it").toBe(true);
        await enterNewType(changeBoolean ? DataType.BOOLEAN : DataType.NUMBER, r);
        await vi.waitUntil(() => document.querySelector(".type-editor") === null, { timeout: 5000 });
        await settled();

        // Now check the values:
        const expectedAtEnd: Either<string, Value>[] = changeBoolean ? booleans.map(b => Either.right<string, Value>(DataTypeUtility.value(b))) : numbers.map(n => Either.right<string, Value>(DataTypeUtility.value(new Decimal(n))));
        // (The cell's text is read again, as the original type this time)
        // PORT-NOTE: a Text cell's text has no quotes (Java: it did), so may now be read as the value
        const originalType = changeBoolean ? DataType.BOOLEAN : DataType.NUMBER;
        const swappedText = toText ? (swappedValue as string).trim() : "";
        expectedAtEnd[swappedValueIndex] = toText ? originalType.loadSingleItem(swappedText).either(_ => Either.left<string, Value>(swappedText), v => Either.right<string, Value>(v)) :
            swappedCellAfterChange.isRight() ?
            (sameTypeAfterSwap ? Either.right(swappedValue) : Either.left(DataTypeUtility.valueToString(swappedValue))) :
            (changeBoolean ? DataType.BOOLEAN : DataType.NUMBER).loadSingleItem(swappedCellAfterChange.getLeft("").trim());
        await vi.waitUntil(() => findOriginal().getData().getColumn(changedColumnId).getType().getType().equals(changeBoolean ? DataType.BOOLEAN : DataType.NUMBER), { timeout: 10000 });
        TBasicUtil.assertValueListEitherEqual("", expectedAtEnd, TBasicUtil.getAllCollapsedData(findOriginal().getData().getColumn(changedColumnId).getType(), booleans.length));
    }, { trials: 3 });
}, 300_000);

function setEquals(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean
{
    return a.size === b.size && [...a].every(x => b.has(x));
}
