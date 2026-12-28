// PORT-NOTE: no Java counterpart: Java showed and edited text in quotes, with escapes.  Text columns'
// cells show and take the text itself.
import { describe, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { isMac } from "../../../src/gui/shortcuts.js";
import type { GridTableDisplay } from "../../../src/gui/grid/GridTableDisplay.js";
import { copyToClipboard } from "../base/clipboard.js";
import { keyboardMoveToTableCell } from "../base/scrollTo.js";
import { settled } from "../base/settled.js";
import { renderEngineGrid } from "../fixtures/engineGrid.js";

// A text column, with a list of text beside it, and rows: empty; spaces at both ends, and a line break;
// quotes and ^; and an invalid value
const FIXTURE = `COLUMNAL
VERSION 3

DATA @BEGIN TAB
TAB "K"
TAB FORMAT @BEGIN
TAB @COLUMN S @TYPE Text @DEFAULT ""
TAB @COLUMN L @TYPE [Text] @DEFAULT []
TAB @END FORMAT
TAB VALUES @BEGIN
TAB   "" , ["a"]
TAB   "  x^ny " , []
TAB   "^qq^q ^c" , []
TAB   @INVALID "bad" , []
TAB @END VALUES
TAB DISPLAY @BEGIN
TAB POSITION 1 1
TAB SHOWCOLUMNS ALL
TAB @END DISPLAY
@END TAB DATA
`;

const cell = (row: number, column: number) =>
    document.querySelector<HTMLElement>(`[data-table="K"] .row[data-row="${row}"] .cell[data-col="${column}"]`)!;
const parts = (c: HTMLElement) => [...c.querySelectorAll("span")].map(s => [s.className, s.textContent]);

async function open()
{
    const rendered = await renderEngineGrid(FIXTURE);
    rendered.scroller.focus();
    const display = (): GridTableDisplay => rendered.grid.displays().find(d => d.info.id === "K")!;
    const text = (row: number, column: number): string | undefined => display().getCell(row, column)?.text;
    await expect.poll(() => cell(3, 0)?.classList.contains("loading")).toBe(false);
    return { ...rendered, display, text };
}

describe("Text cells", () =>
{
    test("shows the text itself, marking empty text, outer spaces and line breaks", async () =>
    {
        const { unmount } = await open();
        try
        {
            expect(parts(cell(0, 0))).toEqual([["stf-text-empty", ""]]);
            expect(parts(cell(1, 0))).toEqual([["stf-text-space", "  "], ["", "x"], ["stf-text-newline", "↵"], ["", "y"], ["stf-text-space", " "]]);
            expect(cell(2, 0).textContent).toBe("\"q\" ^");
            // Nested text keeps its quotes:
            expect(cell(0, 1).textContent).toBe("[\"a\"]");
            // An invalid value stays marked:
            expect(cell(3, 0).textContent).toBe("bad");
            expect(cell(3, 0).classList.contains("has-error")).toBe(true);
        }
        finally
        {
            unmount();
        }
    });

    test("typing is stored literally, and Shift+Enter or Alt+Enter types a line break", async () =>
    {
        const { grid, display, text, unmount } = await open();
        try
        {
            await keyboardMoveToTableCell(grid.grid, display(), 0, 0);
            await userEvent.keyboard("{Enter}");
            await userEvent.keyboard("  \"a^n {Shift>}{Enter}{/Shift}b {Enter}");
            await vi.waitUntil(() => text(0, 0) === "  \"a^n \nb ");

            await keyboardMoveToTableCell(grid.grid, display(), 2, 0);
            await userEvent.keyboard("{Enter}");
            await userEvent.keyboard("c{Alt>}{Enter}{/Alt}d{Enter}");
            await vi.waitUntil(() => text(2, 0) === "c\nd");
        }
        finally
        {
            unmount();
        }
    });

    test("editing keeps a line break, and leaving an invalid value unchanged keeps it invalid", async () =>
    {
        const { grid, display, text, unmount } = await open();
        try
        {
            await keyboardMoveToTableCell(grid.grid, display(), 1, 0);
            await userEvent.keyboard("{Enter}");
            expect(grid.editor()?._test_getGraphicalText()).toBe("  x\ny ");
            await userEvent.keyboard("{End}z{Enter}");
            await vi.waitUntil(() => text(1, 0) === "  x\ny z");

            await keyboardMoveToTableCell(grid.grid, display(), 3, 0);
            await userEvent.keyboard("{Enter}{Enter}");
            await settled();
            expect(display().getCell(3, 0)?.kind).toBe("invalid");

            await keyboardMoveToTableCell(grid.grid, display(), 3, 0);
            await userEvent.keyboard("{Enter}");
            await userEvent.keyboard("{End}!{Enter}");
            await vi.waitUntil(() => text(3, 0) === "bad!" && display().getCell(3, 0)?.kind === "value");
        }
        finally
        {
            unmount();
        }
    });

    test("changing a Text column's type reads the text as it is, and changing it back keeps it", async () =>
    {
        const { engine, display, text, unmount } = await open();
        try
        {
            await engine.client.request("edit", "K", display().info.version, 0, 2, "12");
            await engine.client.request("editColumn", "K", display().info.version, "S", { columnName: "S", type: "Number", defaultValue: "0" });
            await vi.waitUntil(() => display().getCell(2, 0)?.kind === "value" && text(2, 0) === "12");
            await engine.client.request("editColumn", "K", display().info.version, "S", { columnName: "S", type: "Text", defaultValue: "\"\"" });
            await vi.waitUntil(() => display().getCell(2, 0)?.kind === "value" && display().info.columnTypes[0] === "Text" && text(2, 0) === "12");
        }
        finally
        {
            unmount();
        }
    });

    test("copying and pasting a cell adds no quotes", async () =>
    {
        const { grid, display, text, unmount } = await open();
        try
        {
            await keyboardMoveToTableCell(grid.grid, display(), 2, 0);
            expect(await copyToClipboard()).toBe("\"q\" ^");
            await keyboardMoveToTableCell(grid.grid, display(), 0, 0);
            await userEvent.keyboard(isMac() ? "{Meta>}v{/Meta}" : "{Control>}v{/Control}");
            await vi.waitUntil(() => text(0, 0) === "\"q\" ^");
        }
        finally
        {
            unmount();
        }
    });
});
