// The keyboard's ways to what was only the mouse's (Phase 13 step 5): the selection's menu from Shift+F10 or
// the Menu key, the hats' links reached by Tab and pressed with Enter, and F1 for a field's help.
import { afterEach, describe, expect, test, vi } from "vitest";
import { render } from "vitest-browser-vue";
import { userEvent } from "vitest/browser";
import { defineComponent, h } from "vue";
import { CellPosition } from "../../../src/engine/data/data/CellPosition.js";
import { Sort } from "../../../src/engine/transformations/transformations/Sort.js";
import { Pair } from "../../../src/engine/utility-adt/utility/adt/Pair.js";
import HelpBox from "../../../src/gui/components/HelpBox.vue";
import LightDialog from "../../../src/gui/components/dialogs/LightDialog.vue";
import { keyboardMoveTo } from "../base/scrollTo.js";
import { settled } from "../base/settled.js";
import { engineHost } from "../fixtures/app.js";
import { at, closeStarted, columnId, start, tableId } from "../transformations/fixtures.js";

afterEach(closeStarted);

const menu = (): Element | null => document.querySelector("[role=menu]");
const menuItems = (): string[] => [...menu()?.querySelectorAll("[role^=menuitem]") ?? []].map(e => (e.textContent ?? "").trim());
const grid = (): HTMLElement => document.querySelector<HTMLElement>("[data-testid=grid]")!;

// T is at row 1, column 1: its title, then its column names and types, then its two rows
const tCell = (row: number, column: number): CellPosition => CellPosition.ORIGIN.offsetByRowCols(1 + row, 1 + column);

describe("the selection's menu, from the keyboard", () =>
{
    test("a data cell's has the cell's items then its row's, and choosing one works", async () =>
    {
        const a = await start();
        await keyboardMoveTo(a.mainWindow()!.grid()!.grid, tCell(3, 0));
        await userEvent.keyboard("{Shift>}{F10}{/Shift}");
        await vi.waitUntil(() => menu() !== null);
        expect(menuItems()).toEqual(["Cut", "Copy", "Paste", "New row above", "New row below", "Delete row"]);
        expect(menu()!.contains(document.activeElement)).toBe(true);
        // Escape closes it, and the grid has the keyboard again:
        await userEvent.keyboard("{Escape}");
        await vi.waitUntil(() => menu() === null);
        await vi.waitUntil(() => document.activeElement === grid());
        // The Menu key opens it too; New row below adds a row after the first:
        await userEvent.keyboard("{ContextMenu}");
        await vi.waitUntil(() => menu() !== null);
        while (!(document.activeElement?.textContent ?? "").includes("New row below"))
            await userEvent.keyboard("{ArrowDown}");
        await userEvent.keyboard("{Enter}");
        await vi.waitUntil(() => engineHost(a).tableManager.getSingleTableOrThrow(tableId("T")).getData().getLength() === 3);
    });

    test("a column header's and a table title's", async () =>
    {
        const a = await start();
        await keyboardMoveTo(a.mainWindow()!.grid()!.grid, tCell(1, 0));
        await userEvent.keyboard("{Shift>}{F10}{/Shift}");
        await vi.waitUntil(() => menu() !== null);
        expect(menuItems().slice(0, 3)).toEqual(["New column to left", "New column to right", "Delete column"]);
        await userEvent.keyboard("{Escape}");
        await vi.waitUntil(() => menu() === null);
        await keyboardMoveTo(a.mainWindow()!.grid()!.grid, tCell(0, 0));
        await userEvent.keyboard("{ContextMenu}");
        await vi.waitUntil(() => menu() !== null);
        expect(menuItems()).toContain("Delete table");
        await userEvent.keyboard("{Escape}");
    });

    test("an empty cell has none", async () =>
    {
        const a = await start();
        await keyboardMoveTo(a.mainWindow()!.grid()!.grid, CellPosition.ORIGIN.offsetByRowCols(10, 3));
        await userEvent.keyboard("{Shift>}{F10}{/Shift}");
        await settled();
        expect(menu()).toBeNull();
    });
});

test("Tab reaches a hat's links, and Enter on one is a click", async () =>
{
    await start(mgr => mgr.record(new Sort(mgr, at("Sort by A", 1, 10), tableId("T"), [new Pair(columnId("A"), Sort.Direction.ASCENDING)])));
    const link = await vi.waitUntil(() => document.querySelector<HTMLElement>('.table-hat[data-table="Sort by A"] .edit-sort-by'));
    grid().focus();
    for (let i = 0; i < 20 && document.activeElement !== link; i++)
        await userEvent.keyboard("{Tab}");
    expect(document.activeElement).toBe(link);
    await userEvent.keyboard("{Enter}");
    await vi.waitUntil(() => document.querySelectorAll(".sort-pane").length === 1);
    await userEvent.click(document.querySelector(".cancel-button")!);
});

test("F1 in a dialog's field cycles its help box's help: short, full, hidden", async () =>
{
    render(defineComponent(() => () => h(LightDialog, { open: true, label: "Dialog" }, () => [
        h(HelpBox, { helpId: "edit-join/tables" }),
        h("input", { "aria-label": "Field", "class": "helped" }),
    ])));
    const field = await vi.waitUntil(() => document.querySelector<HTMLElement>(".helped"));
    field.focus();
    const shown = (text: string): boolean => document.body.textContent.includes(text);
    await userEvent.keyboard("{F1}");
    await vi.waitUntil(() => shown("Join transformations join two tables together."));
    expect(shown("The distinction between primary and secondary table")).toBe(false);
    await userEvent.keyboard("{F1}");
    await vi.waitUntil(() => shown("The distinction between primary and secondary table"));
    await userEvent.keyboard("{F1}");
    await vi.waitUntil(() => !shown("Join transformations join two tables together."));
    expect(document.activeElement).toBe(field);
});
