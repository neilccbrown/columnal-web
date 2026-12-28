// Tests of the Java bugs fixed in the tables' cells and explanations (each fails without its fix; see the
// "bug fix" PORT-NOTEs).
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { TableManager } from "../../../src/engine/data/data/TableManager.js";
import { FunctionList } from "../../../src/engine/functions/transformations/function/FunctionList.js";
import { ColumnId } from "../../../src/engine/identifiers/id/ColumnId.js";
import { HashMap } from "../../../src/engine/java/HashMap.js";
import { Calculate } from "../../../src/engine/transformations/transformations/Calculate.js";
import { DataTypeUtility } from "../../../src/engine/types/data/datatype/DataTypeUtility.js";
import { GridTableDisplay } from "../../../src/gui/grid/GridTableDisplay.js";
import { isMac } from "../../../src/gui/shortcuts.js";
import { TFunctionUtil } from "../../engine/tests-functions/fixtures/functions/TFunctionUtil.js";
import { copyToClipboard, setClipboardText } from "../base/clipboard.js";
import { keyboardMoveTo } from "../base/scrollTo.js";
import { engineHost, type RenderedApp } from "../fixtures/app.js";
import { at, closeStarted, settled, start, table, tableId } from "../transformations/fixtures.js";

afterEach(closeStarted);

const cell = (id: string, row: number, column: number): HTMLElement | null => document.querySelector<HTMLElement>(`[data-table="${id}"] .row[data-row="${row}"] .cell[data-col="${column}"]`);
const value = (a: RenderedApp, id: string, row: number, column: string): string => DataTypeUtility.valueToString(table(a, id).getData().getColumn(new ColumnId(column)).getType().getCollapsed(row));

async function cellMenuItem(a: RenderedApp, id: string, row: number, column: number, itemClass: string): Promise<void>
{
    const display = a.mainWindow()!.grid()!.displays().find(d => d.info.id === id)!;
    await keyboardMoveTo(a.mainWindow()!.grid()!.grid, display.getPosition().offsetByRowCols(GridTableDisplay.HEADER_ROWS + row, column));
    const target = await vi.waitUntil(() => cell(id, row, column), { timeout: 5000 });
    await userEvent.click(target, { button: "right" });
    await userEvent.click(await vi.waitUntil(() => document.querySelector(".context-menu ." + itemClass), { timeout: 5000 }));
}

// GridTableDisplay.copyCell, cutCell and pasteIntoCell (Java: TextEditorBase's cut, copy and paste)
test("a cell's menu's Copy copies it, Cut copies it then clears it, and Paste stores the clipboard's text in it", async () =>
{
    const a = await start();
    expect(await copyToClipboard(() => cellMenuItem(a, "T", 0, 1, "id-copy"))).toBe("\"x\"");
    expect(await copyToClipboard(() => cellMenuItem(a, "T", 0, 0, "id-cut"))).toBe("2");
    await vi.waitUntil(() => value(a, "T", 0, "A") === "0", { timeout: 5000 });
    await setClipboardText("7");
    await cellMenuItem(a, "T", 1, 0, "id-paste");
    await vi.waitUntil(() => value(a, "T", 1, "A") === "7", { timeout: 5000 });
    await settled();
    expect(cell("T", 1, 0)?.textContent.trim()).toBe("7");
});

// Ctrl/Cmd+V over selected cells (a TODO in Java)
test("pasting over cells: a block, adding rows if agreed to, and one value filling a selection", async () =>
{
    const a = await start();
    const select = async (row: number, column: number): Promise<void> =>
    {
        const display = a.mainWindow()!.grid()!.displays().find(d => d.info.id === "T")!;
        await keyboardMoveTo(a.mainWindow()!.grid()!.grid, display.getPosition().offsetByRowCols(GridTableDisplay.HEADER_ROWS + row, column));
    };
    const paste = (): Promise<void> => userEvent.keyboard(isMac() ? "{Meta>}v{/Meta}" : "{Control>}v{/Control}");
    const column = (name: string): string => Array.from({ length: table(a, "T").getData().getLength() }, (_, i) => value(a, "T", i, name)).join();
    const alertMessage = (): Promise<string> => vi.waitUntil(() => document.querySelector(".alert-message")?.textContent, { timeout: 5000 });

    // A block of two rows from the second row needs another row; declined, nothing changes:
    await setClipboardText("5\tfive\tspare\n6\tsix\tspare\n");
    await select(1, 0);
    await paste();
    expect(await alertMessage()).toContain("need 1 more row. Add it? (The last 1 of the pasted columns");
    await userEvent.click([...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Cancel")!);
    await settled();
    expect(column("A")).toBe("2,1");

    await select(1, 0);
    await paste();
    await alertMessage();
    await userEvent.click([...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Yes")!);
    await vi.waitUntil(() => column("A") === "2,5,6", { timeout: 5000 });
    expect(column("B")).toBe("\"x\",\"five\",\"six\"");
    // (The left-out column is then reported)
    expect(await alertMessage()).toContain("left out");
    await userEvent.click([...document.querySelectorAll("button")].find(b => b.textContent.trim() === "OK")!);
    await vi.waitUntil(() => cell("T", 2, 1)?.textContent.trim() === "\"six\"", { timeout: 5000 });

    // One value fills the selected cells:
    await settled();
    await setClipboardText("9");
    await select(0, 0);
    await userEvent.keyboard("{Shift>}{ArrowDown}{/Shift}");
    await paste();
    await vi.waitUntil(() => column("A") === "9,9,6", { timeout: 5000 });
});

// Cells copied in the app keep their values, such as text with a tab in it
test("pasting cells copied from another table", async () =>
{
    const a = await start();
    await copyToClipboard(() => cellMenuItem(a, "U", 0, 1, "id-copy"));
    await cellMenuItem(a, "T", 1, 1, "id-paste");
    await vi.waitUntil(() => value(a, "T", 1, "B") === "\"x\"", { timeout: 5000 });
});

// MainWindow's explanation (Java: View.removeExplanationDisplayFor, called only by CheckDisplay)
test("a cell's \"Why?\" goes when its table is deleted", async () =>
{
    const parse = (mgr: TableManager, src: string) => TFunctionUtil.parseExpression(src, mgr.getTypeManager(), FunctionList.getFunctionLookup(mgr.getUnitManager()));
    const a = await start(mgr => mgr.record(new Calculate(mgr, at("C", 1, 9), tableId("T"), new HashMap([[new ColumnId("D"), parse(mgr, "column\\\\A * 2")]]))));
    await cellMenuItem(a, "C", 0, 2, "id-cell-why");
    await vi.waitUntil(() => document.querySelector(".explanation-flow")?.textContent.startsWith("A * 2") === true, { timeout: 5000 });
    await a.mainWindow()!.engine.client.request("deleteTable", "C");
    await vi.waitUntil(() => engineHost(a).tableManager.getSingleTableOrNull(tableId("C")) === null);
    await vi.waitUntil(() => document.querySelector(".explanation-flow") === null, { timeout: 5000 });
});

// A value which only the cell editor's forms read, such as a time with PM, was left invalid
test("changing a column's type reads its values as typed into a cell", async () =>
{
    const a = await start();
    const client = a.mainWindow()!.engine.client;
    const display = a.mainWindow()!.grid()!.displays().find(d => d.info.id === "T")!;
    // Not numbers, so kept in A as text:
    await client.request("edit", "T", display.info.version, 0, 0, "3:00 PM");
    await client.request("edit", "T", display.info.version, 0, 1, "15:30");
    expect(await client.request("editColumn", "T", display.info.version, "A", { columnName: "A", type: "Time", defaultValue: "00:00:00" })).toBeNull();
    await vi.waitUntil(() => value(a, "T", 0, "A") === "15:00:00", { timeout: 5000 });
    expect(value(a, "T", 1, "A")).toBe("15:30:00");
    // (The change saved before the app is closed)
    await settled();
});

// Only what was typed is read as typed into a cell: a value of the old type which became text would gain
// quotes, and then couldn't be changed back
test("changing a column's type to text and back keeps its values", async () =>
{
    const a = await start();
    const client = a.mainWindow()!.engine.client;
    const change = async (type: string, defaultValue: string): Promise<void> =>
    {
        const display = a.mainWindow()!.grid()!.displays().find(d => d.info.id === "T")!;
        expect(await client.request("editColumn", "T", display.info.version, "A", { columnName: "A", type, defaultValue })).toBeNull();
        await settled();
    };
    await change("Text", "\"\"");
    await change("Number", "0");
    expect([value(a, "T", 0, "A"), value(a, "T", 1, "A")]).toEqual(["2", "1"]);
});
