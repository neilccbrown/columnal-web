// axe-core finds nothing in the app's windows and dialogs (Phase 13 step 5), but for:
// - aria-hidden-focus: a modal dialog (Reka's) hides the rest of the page with aria-hidden while it keeps
//   the focus in itself, so the page's focusable elements are hidden but can't be reached;
// - region (a best practice, not WCAG) for the floating popups (menus, popovers), which are put at the
//   page's end, outside its landmarks, as is usual.
import axe from "axe-core";
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { CellPosition } from "../../../src/engine/data/data/CellPosition.js";
import { Sort } from "../../../src/engine/transformations/transformations/Sort.js";
import { Pair } from "../../../src/engine/utility-adt/utility/adt/Pair.js";
import { keyboardMoveTo } from "../base/scrollTo.js";
import { settled } from "../base/settled.js";
import { clickMenu, closeApp, renderApp, type RenderedApp } from "../fixtures/app.js";
import { at, closeStarted, columnId, start, tableId } from "../transformations/fixtures.js";

let app: RenderedApp | null = null;
afterEach(async () =>
{
    await closeStarted();
    if (app !== null)
        await closeApp(app);
    app = null;
});

async function expectNoViolations(what: string): Promise<void>
{
    await settled();
    const results = await axe.run(document, { resultTypes: ["violations"], rules: { "aria-hidden-focus": { enabled: false } } });
    const popup = (target: string): boolean => document.querySelector(target)?.closest("[data-reka-popper-content-wrapper]") != null;
    const found = results.violations.flatMap(v => v.nodes
        .filter(n => !(v.id === "region" && popup(n.target.map(String).join(" "))))
        .map(n => `${v.id}: ${n.target.map(String).join(" ")}: ${n.failureSummary ?? ""}`.slice(0, 300)));
    expect(found, what).toEqual([]);
}

const dialog = (): Element | null => document.querySelector(".light-dialog");

async function withTables(): Promise<RenderedApp>
{
    const a = await start(mgr => mgr.record(new Sort(mgr, at("Sort by A", 1, 10), tableId("T"), [new Pair(columnId("A"), Sort.Direction.ASCENDING)])));
    await vi.waitUntil(() => document.querySelector('.table-hat[data-table="Sort by A"]') !== null);
    return a;
}

test("the initial window", async () =>
{
    app = await renderApp([{ name: "P", content: "" }], null);
    await vi.waitUntil(() => document.querySelector(".initial-window") !== null);
    await expectNoViolations("initial window");
});

test("the main window, with tables, a transformation and a selected cell", async () =>
{
    const a = await withTables();
    await keyboardMoveTo(a.mainWindow()!.grid()!.grid, CellPosition.ORIGIN.offsetByRowCols(4, 1));
    await expectNoViolations("main window");
});

test("the new-table dialog, the transformation picker, and the Sort dialog", async () =>
{
    const a = await withTables();
    await keyboardMoveTo(a.mainWindow()!.grid()!.grid, CellPosition.ORIGIN.offsetByRowCols(12, 3));
    await userEvent.click(await vi.waitUntil(() => document.querySelector(".create-table-grid-button")));
    await vi.waitUntil(() => dialog() !== null);
    await expectNoViolations("new-table dialog");
    await userEvent.click(document.querySelector(".id-new-transform")!);
    await vi.waitUntil(() => document.querySelector(".id-transform-calculate") !== null);
    await expectNoViolations("transformation picker");
    await userEvent.keyboard("{Escape}");
    await vi.waitUntil(() => dialog() === null);
    await userEvent.click(document.querySelector('.table-hat[data-table="Sort by A"] .edit-sort-by')!);
    await vi.waitUntil(() => document.querySelector(".sort-pane") !== null);
    await expectNoViolations("Sort dialog");
});

test("the column dialog, with its type editor", async () =>
{
    const a = await withTables();
    await keyboardMoveTo(a.mainWindow()!.grid()!.grid, CellPosition.ORIGIN.offsetByRowCols(2, 1));
    await userEvent.keyboard("{Enter}");
    await vi.waitUntil(() => document.querySelector(".type-editor") !== null);
    await expectNoViolations("column dialog");
});

test("the menu bar's dialogs", async () =>
{
    await withTables();
    for (const [menu, item] of [["id-menu-project", "id-menu-project-open"], ["id-menu-project", "id-menu-project-saveAs"], ["id-menu-view", "id-menu-view-types"], ["id-menu-view", "id-menu-view-units"], ["id-menu-view", "id-menu-view-tasks"], ["id-menu-help", "id-menu-help-about"]] as const)
    {
        await clickMenu(menu, item);
        await vi.waitUntil(() => dialog() !== null);
        await expectNoViolations(item);
        await userEvent.keyboard("{Escape}");
        await vi.waitUntil(() => dialog() === null);
    }
});

test("a menu", async () =>
{
    await withTables();
    await userEvent.click(document.querySelector(".menu-bar .id-menu-project")!);
    await vi.waitUntil(() => document.querySelector("[role=menu]") !== null);
    await expectNoViolations("Project menu");
    await userEvent.keyboard("{Escape}");
});
