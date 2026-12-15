// The accessibility audit's keyboard half (Phase 13 step 5), run when AXE_AUDIT=1 (see axeAudit.ts), which
// records rather than checks: for the main window and each dialog, where the focus starts, each stop that
// Tab reaches in turn (and whether the stop looks different when focused), the controls Tab never reaches,
// whether the focus leaves a dialog, and what Escape does.  Off, each test does nothing.
import { afterEach, test, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { CellPosition } from "../../../src/engine/data/data/CellPosition.js";
import type { VirtualGrid } from "../../../src/gui-logic/stf/gui/grid/VirtualGrid.js";
import { keyboardMoveTo } from "../base/scrollTo.js";
import { settled } from "../base/settled.js";
import { closeApp, clickMenu, renderApp, type RenderedApp } from "../fixtures/app.js";
import { closeStarted, start } from "../transformations/fixtures.js";

const FOCUSABLE = "a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex='-1']),[contenteditable=true],[contenteditable=plaintext-only]";

let app: RenderedApp | null = null;
afterEach(async () =>
{
    await closeStarted();
    if (app !== null)
        await closeApp(app);
    app = null;
});

function describe(e: Element | null): string
{
    if (e === null || e === document.body)
        return "(body)";
    const name = e.getAttribute("aria-label") ?? e.getAttribute("title") ?? (e as HTMLInputElement).placeholder ?? "";
    const text = (name !== "" ? name : (e.textContent ?? "").trim()).replace(/\s+/g, " ").slice(0, 40);
    const cls = [...e.classList].slice(0, 2).map(c => "." + c).join("");
    const role = e.getAttribute("role");
    return `${e.tagName.toLowerCase()}${cls}${role !== null ? `[role=${role}]` : ""} "${text}"`;
}

const STYLE_PROPS = ["outline-style", "outline-width", "outline-color", "box-shadow", "border-top-color", "border-bottom-color", "background-color", "color", "text-decoration-line"] as const;

// The styles that show focus, of an element and its two ancestors
function styleOf(e: Element): string
{
    const parts: string[] = [];
    for (let el: Element | null = e, i = 0; el !== null && i < 3; el = el.parentElement, i++)
    {
        const s = getComputedStyle(el);
        parts.push(STYLE_PROPS.map(p => s.getPropertyValue(p)).join("|"));
    }
    return parts.join(" / ");
}

type Stop = { element: string, inContainer: boolean, focusVisible: boolean };

async function record(entry: object): Promise<void>
{
    await commands.axeRecord(JSON.stringify({ type: "keys", ...entry }) + "\n");
}

/**
 * Tabs round the container (a dialog, or the page), from where the focus is, up to `limit` stops or back
 * to the first; then records the stops, and the focusable elements in it that Tab didn't reach.
 */
async function audit(name: string, container: () => Element | null, limit = 40): Promise<void>
{
    await settled();
    const box = container();
    if (box === null)
    {
        await record({ name, error: "not shown" });
        return;
    }
    const initial = document.activeElement;
    const initialDescription = describe(initial);
    // The styles unfocused, of everything that can take the focus (and the initial focus, blurred)
    const unfocused = new Map<Element, string>();
    if (initial instanceof HTMLElement)
        initial.blur();
    for (const e of box.querySelectorAll(FOCUSABLE))
        unfocused.set(e, styleOf(e));
    if (initial instanceof HTMLElement)
        initial.focus();
    const stops: Stop[] = [];
    const reached = new Set<Element>();
    for (let i = 0; i < limit; i++)
    {
        await userEvent.keyboard("{Tab}");
        await new Promise(resolve => setTimeout(resolve, 30));
        const e = document.activeElement;
        if (e === null)
            break;
        const before = unfocused.get(e);
        stops.push({ element: describe(e), inContainer: box.contains(e), focusVisible: before === undefined ? true : before !== styleOf(e) });
        if (reached.has(e))
            break;
        reached.add(e);
    }
    const unreached = [...box.querySelectorAll(FOCUSABLE)].filter(e => !reached.has(e) && e instanceof HTMLElement && e.checkVisibility() && e.tabIndex >= 0).map(describe);
    await record({ name, initial: initialDescription, stops, unreached });
}

async function escape(name: string, shown: () => boolean): Promise<void>
{
    await userEvent.keyboard("{Escape}");
    await settled();
    await record({ name: name + ": Escape", closed: !shown(), focus: describe(document.activeElement) });
}

const dialog = (): Element | null => document.querySelector(".light-dialog, [role=dialog]");
const grid = (a: RenderedApp): VirtualGrid => a.mainWindow()!.grid()!.grid;

async function auditMenuDialog(menuClass: string, itemClass: string, name: string): Promise<void>
{
    if (!await commands.axeAuditEnabled())
        return;
    await start();
    await clickMenu(menuClass, itemClass);
    await vi.waitUntil(() => dialog() !== null).catch(() => null);
    await audit(name, dialog);
    await escape(name, () => dialog() !== null);
}

test("the initial window", async () =>
{
    if (!await commands.axeAuditEnabled())
        return;
    app = await renderApp([{ name: "P", content: "" }], null);
    await vi.waitUntil(() => document.querySelector(".initial-window") !== null);
    (document.activeElement as HTMLElement | null)?.blur();
    await audit("initial window", () => document.querySelector(".initial-window"));
});

test("the main window", async () =>
{
    if (!await commands.axeAuditEnabled())
        return;
    await start();
    (document.activeElement as HTMLElement | null)?.blur();
    await audit("main window, from the start", () => document.querySelector(".main-window"));
});

test("the menu bar, by keyboard", async () =>
{
    if (!await commands.axeAuditEnabled())
        return;
    await start();
    const first = document.querySelector<HTMLElement>(".menu-bar .menu-button")!;
    first.focus();
    const items: string[] = [];
    for (const key of ["{Enter}", "{ArrowDown}", "{ArrowDown}", "{ArrowDown}", "{ArrowRight}", "{ArrowRight}", "{ArrowDown}"])
    {
        await userEvent.keyboard(key);
        await settled();
        items.push(key + " -> " + describe(document.activeElement) + (document.querySelector("[role=menu]") !== null ? " (menu open)" : ""));
    }
    await userEvent.keyboard("{Escape}");
    await settled();
    items.push("{Escape} -> " + describe(document.activeElement) + (document.querySelector("[role=menu]") !== null ? " (menu open)" : ""));
    await record({ name: "menu bar", items });
});

test("the grid's context menu, by keyboard", async () =>
{
    if (!await commands.axeAuditEnabled())
        return;
    const a = await start();
    const results: string[] = [];
    for (const [where, pos] of [["a data cell of T", CellPosition.ORIGIN.offsetByRowCols(4, 1)], ["T's column name", CellPosition.ORIGIN.offsetByRowCols(2, 1)], ["T's title", CellPosition.ORIGIN.offsetByRowCols(1, 1)], ["an empty cell", CellPosition.ORIGIN.offsetByRowCols(10, 3)]] as const)
    {
        await keyboardMoveTo(grid(a), pos);
        for (const key of ["{Shift>}{F10}{/Shift}", "{ContextMenu}"])
        {
            await userEvent.keyboard(key);
            await settled();
            const menu = document.querySelector("[role=menu]");
            results.push(`${where}, ${key}: ${menu === null ? "no menu" : "menu: " + [...menu.querySelectorAll("[role^=menuitem]")].map(e => (e.textContent ?? "").trim()).slice(0, 6).join(" | ")}; focus ${describe(document.activeElement)}`);
            if (menu !== null)
            {
                await userEvent.keyboard("{Escape}");
                await settled();
            }
        }
    }
    await record({ name: "grid context menu", results });
});

test("the grid: Enter on each kind of cell", async () =>
{
    if (!await commands.axeAuditEnabled())
        return;
    const a = await start();
    const results: string[] = [];
    for (const [where, pos] of [["T's title", CellPosition.ORIGIN.offsetByRowCols(1, 1)], ["T's column name", CellPosition.ORIGIN.offsetByRowCols(2, 1)], ["T's column type", CellPosition.ORIGIN.offsetByRowCols(3, 1)], ["the add-column arrow", CellPosition.ORIGIN.offsetByRowCols(2, 3)], ["the add-row arrow", CellPosition.ORIGIN.offsetByRowCols(6, 1)], ["an empty cell", CellPosition.ORIGIN.offsetByRowCols(10, 3)]] as const)
    {
        await keyboardMoveTo(grid(a), pos);
        const focusBefore = describe(document.activeElement);
        await userEvent.keyboard("{Enter}");
        await settled();
        const d = dialog();
        results.push(`${where} (focus ${focusBefore}), Enter: ${d !== null ? "dialog " + describe(d.querySelector("h1,h2,.light-dialog-title") ?? d) : document.querySelector("[role=menu]") !== null ? "menu" : "focus " + describe(document.activeElement)}`);
        for (let i = 0; i < 3 && (dialog() !== null || document.querySelector("[role=menu]") !== null); i++)
        {
            await userEvent.keyboard("{Escape}");
            await settled();
        }
        // (Some dialogs keep Escape for their fields, as Java's did: then Cancel, from the keyboard)
        const cancel = dialog()?.querySelector<HTMLElement>(".cancel-button");
        if (cancel !== null && cancel !== undefined)
        {
            cancel.focus();
            await userEvent.keyboard("{Enter}");
            await settled();
        }
        document.querySelector<HTMLElement>("[data-testid=grid]")!.focus();
    }
    await record({ name: "grid Enter", results });
});

test("the new-table dialog, from the keyboard", async () =>
{
    if (!await commands.axeAuditEnabled())
        return;
    const a = await start();
    await keyboardMoveTo(grid(a), CellPosition.ORIGIN.offsetByRowCols(10, 3));
    const button = await vi.waitUntil(() => document.querySelector<HTMLElement>(".create-table-grid-button")).catch(() => null);
    await record({ name: "new-table button", focus: describe(document.activeElement), button: describe(button) });
    button?.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitUntil(() => dialog() !== null).catch(() => null);
    await audit("new-table dialog", dialog);
    // Its Transformation, then the transformation picker:
    const transform = document.querySelector<HTMLElement>(".id-new-transform");
    if (transform !== null)
    {
        transform.focus();
        await userEvent.keyboard("{Enter}");
        await vi.waitUntil(() => document.querySelector(".id-transform-calculate") !== null).catch(() => null);
        await audit("transformation picker", dialog);
        const sort = document.querySelector<HTMLElement>(".id-transform-sort");
        if (sort !== null)
        {
            sort.focus();
            await userEvent.keyboard("{Enter}");
            await settled();
            await audit("after choosing Sort (table picker, or the Sort dialog)", dialog);
        }
    }
    await escape("new-table dialogs", () => dialog() !== null);
});

test("Open", () => auditMenuDialog("id-menu-project", "id-menu-project-open", "Open dialog"));
test("Save As", () => auditMenuDialog("id-menu-project", "id-menu-project-saveAs", "Save As dialog"));
test("Go to row", async () =>
{
    if (!await commands.axeAuditEnabled())
        return;
    const a = await start();
    await keyboardMoveTo(grid(a), CellPosition.ORIGIN.offsetByRowCols(4, 1));
    await clickMenu("id-menu-view", "id-menu-view-goto-row");
    await vi.waitUntil(() => dialog() !== null).catch(() => null);
    await audit("Go to row dialog", dialog);
    await escape("Go to row dialog", () => dialog() !== null);
});
test("Types", () => auditMenuDialog("id-menu-view", "id-menu-view-types", "Types dialog"));
test("Units", () => auditMenuDialog("id-menu-view", "id-menu-view-units", "Units dialog"));
test("Tasks", () => auditMenuDialog("id-menu-view", "id-menu-view-tasks", "Task manager"));
test("About", () => auditMenuDialog("id-menu-help", "id-menu-help-about", "About dialog"));

test("the checks pane", async () =>
{
    if (!await commands.axeAuditEnabled())
        return;
    await start();
    await clickMenu("id-menu-view", "id-menu-view-checks");
    await settled();
    (document.activeElement as HTMLElement | null)?.blur();
    await audit("main window with the checks pane", () => document.querySelector(".main-window"));
});
