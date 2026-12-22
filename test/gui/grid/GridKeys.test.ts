// (Not in Java.)  The grid's keys that the ported tests don't press: Home and End (the column's first and
// last rows, as Java's), with Shift to select up to there; Page Up and Page Down (a page of rows); and
// Delete on a column's name, which deletes the column (Java's DataDisplay.SingleCellSelection).
// (docs/gui-spec/grid.md)
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { CellPosition } from "../../../src/engine/data/data/CellPosition.js";
import { ColumnUtility } from "../../../src/engine/data/data/ColumnUtility.js";
import { ImmediateDataSource } from "../../../src/engine/data/data/DataSources.js";
import { EditableRecordSet } from "../../../src/engine/data/data/EditableRecordSet.js";
import { Table } from "../../../src/engine/data/data/Table.js";
import { ColumnId } from "../../../src/engine/identifiers/id/ColumnId.js";
import { TableId } from "../../../src/engine/identifiers/id/TableId.js";
import { Decimal } from "../../../src/engine/java/JavaBigDecimal.js";
import { DataType } from "../../../src/engine/types/data/datatype/DataType.js";
import { Either } from "../../../src/engine/utility-adt/utility/adt/Either.js";
import type { Value } from "../../../src/engine/utility/utility/Value.js";
import { RectangleBounds } from "../../../src/gui-logic/stf/gui/grid/RectangleBounds.js";
import { GridTableDisplay } from "../../../src/gui/grid/GridTableDisplay.js";
import { settled } from "../base/settled.js";
import { keyboardMoveTo, keyboardMoveToTableCell } from "../base/scrollTo.js";
import { savedFile } from "../fixtures/app.js";
import { renderEngineGrid } from "../fixtures/engineGrid.js";

const ROWS = 60;

let unmount: (() => void) | null = null;
afterEach(() =>
{
    unmount?.();
    unmount = null;
});

// Table T, columns A, B and C, each with ROWS numbers
async function start(): Promise<Awaited<ReturnType<typeof renderEngineGrid>> & { display: GridTableDisplay }>
{
    const content = savedFile(mgr =>
    {
        const columns = ["A", "B", "C"].map(name => ColumnUtility.makeImmediateColumn(DataType.NUMBER, new ColumnId(name), Array.from({ length: ROWS }, (_x, i) => Either.right<string, Value>(new Decimal(i))), new Decimal(0)));
        mgr.record(new ImmediateDataSource(mgr, new Table.InitialLoadDetails(new TableId("T"), null, CellPosition.ORIGIN.offsetByRowCols(1, 1), null), new EditableRecordSet(columns, () => ROWS)));
    });
    const r = await renderEngineGrid(content);
    unmount = r.unmount;
    r.scroller.focus();
    return { ...r, display: r.grid.displays()[0]! };
}

test("Home and End go to the column's first and last rows; with Shift, they select to there", async () =>
{
    const { grid, display } = await start();
    const data = (row: number, column: number): CellPosition => display.getPosition().offsetByRowCols(GridTableDisplay.HEADER_ROWS + row, column);
    const selected = (): RectangleBounds => grid.grid.getSelection()!.getSelectionDisplayRectangle();
    await keyboardMoveToTableCell(grid.grid, display, 10, 1);
    await userEvent.keyboard("{Home}");
    expect(grid.grid.getSelection()!.isExactly(data(0, 1))).toBe(true);
    await userEvent.keyboard("{End}");
    expect(grid.grid.getSelection()!.isExactly(data(ROWS - 1, 1))).toBe(true);
    // Shift: from the cell selected (the anchor) to the column's first row
    await userEvent.keyboard("{Shift>}{Home}{/Shift}");
    expect(selected().equals(new RectangleBounds(data(0, 1), data(ROWS - 1, 1)))).toBe(true);
    // And back to the cell, then with Shift to the last row, from row 10
    await keyboardMoveToTableCell(grid.grid, display, 10, 2);
    await userEvent.keyboard("{Shift>}{End}{/Shift}");
    expect(selected().equals(new RectangleBounds(data(10, 2), data(ROWS - 1, 2)))).toBe(true);
    // The selection is kept in view:
    await vi.waitUntil(() =>
    {
        const sel = document.querySelector("[data-testid=selection]")?.getBoundingClientRect();
        const view = document.querySelector("[data-testid=grid]")!.getBoundingClientRect();
        return sel !== undefined && sel.top < view.bottom && sel.bottom > view.top;
    });
});

test("Page Down and Page Up move a page of rows, staying in the table", async () =>
{
    const { grid, display } = await start();
    const data = (row: number, column: number): CellPosition => display.getPosition().offsetByRowCols(GridTableDisplay.HEADER_ROWS + row, column);
    const page = grid.grid.calcPageHeight();
    expect(page).toBeGreaterThan(5);
    expect(page).toBeLessThan(ROWS - 5);
    await keyboardMoveToTableCell(grid.grid, display, 2, 0);
    await userEvent.keyboard("{PageDown}");
    expect(grid.grid.getSelection()!.isExactly(data(2 + page, 0))).toBe(true);
    await userEvent.keyboard("{PageDown}");
    expect(grid.grid.getSelection()!.isExactly(data(2 + 2 * page, 0))).toBe(true);
    await userEvent.keyboard("{PageUp}");
    expect(grid.grid.getSelection()!.isExactly(data(2 + page, 0))).toBe(true);
    // With Shift, selecting the page, but not past the table's last row:
    await userEvent.keyboard("{Shift>}{PageUp}{/Shift}");
    expect(grid.grid.getSelection()!.getSelectionDisplayRectangle().equals(new RectangleBounds(data(2, 0), data(2 + page, 0)))).toBe(true);
    await keyboardMoveToTableCell(grid.grid, display, ROWS - 3, 1);
    await userEvent.keyboard("{Shift>}{PageDown}{/Shift}");
    expect(grid.grid.getSelection()!.getSelectionDisplayRectangle().equals(new RectangleBounds(data(ROWS - 3, 1), data(ROWS - 1, 1)))).toBe(true);
});

test("Delete or Backspace on a column's name deletes the column", async () =>
{
    const { grid, display, host } = await start();
    const columns = (): string[] => host.tableManager.getSingleTableOrThrow(new TableId("T")).getData().getColumnIds().map(c => c.getRaw());
    // B's name:
    await keyboardMoveTo(grid.grid, display.getPosition().offsetByRowCols(1, 1));
    await userEvent.keyboard("{Delete}");
    await vi.waitUntil(() => columns().length === 2);
    expect(columns()).toEqual(["A", "C"]);
    await vi.waitUntil(() => display.info.columnNames.length === 2);
    // C's name (now the second column), by Backspace:
    await keyboardMoveTo(grid.grid, display.getPosition().offsetByRowCols(1, 1));
    await userEvent.keyboard("{Backspace}");
    await vi.waitUntil(() => columns().length === 1);
    expect(columns()).toEqual(["A"]);
    // Delete on a data cell doesn't delete its column:
    await vi.waitUntil(() => display.info.columnNames.length === 1);
    await keyboardMoveToTableCell(grid.grid, display, 0, 0);
    await userEvent.keyboard("{Delete}");
    await settled();
    expect(columns()).toEqual(["A"]);
});
