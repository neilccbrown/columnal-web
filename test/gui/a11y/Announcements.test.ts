// What the grid tells a screen reader of the selection, in its live region (Phase 13 step 5).
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { CellPosition } from "../../../src/engine/data/data/CellPosition.js";
import { keyboardMoveTo } from "../base/scrollTo.js";
import { closeStarted, start } from "../transformations/fixtures.js";

afterEach(closeStarted);

const said = (): string => (document.querySelector("[data-testid=grid-announcement]")?.textContent ?? "").trim();
// T is at row 1, column 1 (A, numbers 2 and 1; B, text "x" and "y"):
const tCell = (row: number, column: number): CellPosition => CellPosition.ORIGIN.offsetByRowCols(1 + row, 1 + column);

test("the selection is announced: a table, a column, a cell and its value, a block, an add arrow, an empty cell", async () =>
{
    const a = await start();
    const grid = a.mainWindow()!.grid()!.grid;
    expect(document.querySelector("[data-testid=grid]")!.getAttribute("aria-label")).toBe("Tables");
    expect(document.querySelector("[data-testid=grid-announcement]")!.getAttribute("role")).toBe("status");

    await keyboardMoveTo(grid, tCell(0, 0));
    await vi.waitUntil(() => said() === "Table T");
    await keyboardMoveTo(grid, tCell(1, 1));
    await vi.waitUntil(() => said() === "T, column B, Text");
    await keyboardMoveTo(grid, tCell(3, 0));
    await vi.waitUntil(() => said() === "T, A, row 1: 2");
    await keyboardMoveTo(grid, tCell(4, 1));
    await vi.waitUntil(() => said() === "T, B, row 2: \"y\"");
    await userEvent.keyboard("{Shift>}{ArrowLeft}{ArrowUp}{/Shift}");
    await vi.waitUntil(() => said() === "T: 2 rows by 2 columns selected");
    await keyboardMoveTo(grid, tCell(5, 0));
    await vi.waitUntil(() => said() === "T: add a row");
    await keyboardMoveTo(grid, CellPosition.ORIGIN.offsetByRowCols(10, 3));
    await vi.waitUntil(() => said() === "Empty cell");
});
