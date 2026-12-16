// Comments on the grid (docs/gui-spec/comments.md), and a hat's source table highlighted while its
// name is hovered (docs/gui-spec/tables.md).
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { CellPosition } from "../../../src/engine/data/data/CellPosition.js";
import { VirtualGrid } from "../../../src/gui-logic/stf/gui/grid/VirtualGrid.js";
import { isMac } from "../../../src/gui/shortcuts.js";
import { copyToClipboard, setClipboardText } from "../base/clipboard.js";
import { push, write } from "../base/keyboard.js";
import { keyboardMoveTo } from "../base/scrollTo.js";
import { closeApp, renderApp, shownProject, waitForLoaded, type RenderedApp } from "../fixtures/app.js";
import { GRID_FIXTURE } from "../fixtures/gridFixture.js";

let app: RenderedApp | null = null;
afterEach(async () =>
{
    if (app !== null)
        await closeApp(app);
    app = null;
});

const pos = (row: number, column: number): CellPosition => new CellPosition(CellPosition.row(row), CellPosition.col(column));

async function start(): Promise<RenderedApp>
{
    const a = app = await renderApp([{ name: "P", content: GRID_FIXTURE.replace("POSITION 4 1", "POSITION 4 5") }], 0);
    await waitForLoaded();
    await vi.waitUntil(() => document.querySelectorAll(".table").length === 2);
    document.querySelector<HTMLElement>("[data-testid=grid]")!.focus();
    return a;
}

function grid(a: RenderedApp): VirtualGrid
{
    return a.mainWindow()!.grid()!.grid;
}

// The comments, as the engine has them (from its events)
function comments(a: RenderedApp): { getContent(): string, getPosition(): CellPosition, getBottomRight(): CellPosition }[]
{
    return a.mainWindow()!.grid()!.comments().map(c => ({ getContent: () => c.info.content, getPosition: () => c.getPosition(), getBottomRight: () => c.getBottomRight() }));
}

// The new-table dialog's Comment, at the empty cell
async function addComment(a: RenderedApp, at: CellPosition): Promise<HTMLElement>
{
    await keyboardMoveTo(grid(a), at);
    await userEvent.click(await vi.waitUntil(() => document.querySelector(".create-table-grid-button")));
    await userEvent.click(await vi.waitUntil(() => document.querySelector(".id-new-comment")));
    return vi.waitUntil(() => document.querySelector<HTMLElement>(".grid-comment"));
}

test("a comment: made from the new-table dialog, two by two, saved, selected as a whole, and deleted", async () =>
{
    const a = await start();
    const element = await addComment(a, pos(12, 2));
    expect(comments(a).map(c => [c.getPosition().toString(), c.getBottomRight().toString()])).toEqual([[pos(12, 2).toString(), pos(13, 3).toString()]]);
    const box = element.getBoundingClientRect();
    expect([box.width, box.height]).toEqual([200, 48]);
    // Saved (Java: the table manager's listener, View.modified):
    await vi.waitUntil(async () => (await a.store.get(shownProject()!))?.content.includes("COMMENT") === true);

    // Moving into it selects all of it; Enter edits it:
    await keyboardMoveTo(grid(a), pos(11, 3));
    await push("ArrowDown");
    const r = grid(a).getSelection()!.getSelectionDisplayRectangle();
    expect([r.topLeftIncl.toString(), r.bottomRightIncl.toString()]).toEqual([pos(12, 2).toString(), pos(13, 3).toString()]);
    // Leaving it downwards goes from its bottom, in the column it was entered from:
    await push("ArrowDown");
    expect(grid(a).getSelection()?.isExactly(pos(14, 3))).toBe(true);
    await push("ArrowUp");
    await push("Enter");
    await vi.waitUntil(() => document.activeElement?.closest(".grid-comment") !== null && document.activeElement?.closest(".grid-comment") !== undefined);
    await write("Hello");
    expect((document.activeElement as HTMLTextAreaElement).value).toBe("Hello");
    // Typing changes only the field until it is left; then the comment has the text, and is saved (Java
    // did neither: docs/gui-spec/comments.md):
    expect(comments(a)[0]!.getContent()).toBe("");
    document.querySelector<HTMLElement>("[data-testid=grid]")!.focus();
    await vi.waitUntil(() => comments(a)[0]?.getContent() === "Hello");
    await vi.waitUntil(async () => (await a.store.get(shownProject()!))?.content.includes("Hello") === true);
    expect(element.querySelector("textarea")?.value).toBe("Hello");

    // Delete removes it, and selects the cell where it was:
    await keyboardMoveTo(grid(a), pos(12, 2));
    await push("Delete");
    await vi.waitUntil(() => document.querySelector(".grid-comment") === null);
    expect(comments(a)).toEqual([]);
    await vi.waitUntil(() => document.querySelector(".create-table-grid-button") !== null);
});

test("a comment is resized by dragging its bottom right corner; pasted into, and copied", async () =>
{
    const a = await start();
    const element = await addComment(a, pos(12, 2));
    const box = element.getBoundingClientRect();
    // From the corner, to near the corner of the cell two columns right and a row down:
    const from = { x: box.right - 3, y: box.bottom - 3 };
    const to = { x: from.x + 2 * VirtualGrid.DEFAULT_COLUMN_WIDTH, y: from.y + VirtualGrid.rowHeight };
    const init = { bubbles: true, pointerId: 1, button: 0, buttons: 1 };
    element.dispatchEvent(new PointerEvent("pointermove", { ...init, buttons: 0, clientX: from.x, clientY: from.y }));
    await vi.waitUntil(() => element.style.cursor === "se-resize");
    element.dispatchEvent(new PointerEvent("pointerdown", { ...init, clientX: from.x, clientY: from.y }));
    element.dispatchEvent(new PointerEvent("pointermove", { ...init, clientX: to.x, clientY: to.y }));
    element.dispatchEvent(new PointerEvent("pointerup", { ...init, buttons: 0, clientX: to.x, clientY: to.y }));
    await vi.waitUntil(() => comments(a)[0]?.getBottomRight().equals(pos(14, 5)) === true);
    await vi.waitUntil(() => element.getBoundingClientRect().width === 400);
    // Saved (Java didn't save it until the next change):
    await vi.waitUntil(async () => (await a.store.get(shownProject()!))?.content.includes("POSITION 2 12 4 3") === true);

    // Pasting into a selected comment sets its text (Java: CommentSelection.doPaste), which shows, and
    // copying it copies the text:
    await setClipboardText("Pasted note");
    document.querySelector<HTMLElement>("[data-testid=grid]")!.focus();
    await keyboardMoveTo(grid(a), pos(12, 2));
    await userEvent.keyboard(isMac() ? "{Meta>}v{/Meta}" : "{Control>}v{/Control}");
    await vi.waitUntil(() => comments(a)[0]?.getContent() === "Pasted note");
    await vi.waitUntil(() => element.querySelector("textarea")?.value === "Pasted note");
    expect(await copyToClipboard()).toBe("Pasted note");
});

function describe(target: EventTarget | null): string
{
    if (!(target instanceof Element))
        return String(target);
    return target.tagName.toLowerCase() + (target.className === "" ? "" : "." + String(target.className).trim().split(/\s+/).join(".")) + (target.textContent.length < 20 ? ` "${target.textContent}"` : "");
}

test("hovering over a hat's source table highlights it, with an arrow", async () =>
{
    const a = await start();
    const hat = await vi.waitUntil(() => document.querySelector<HTMLElement>('.table-hat[data-table="C"]'));
    const source = [...hat.querySelectorAll<HTMLElement>("span")].find(s => s.textContent === "T")!;
    // (What the pointer's events reach, to report should the highlight not come: CI's Firefox on Linux
    // has failed here since Phase 13 step 7, where no local run has.  There the pointer entered the
    // link and, 18 ms later, left it, with no other element entered: so also where it went, what the
    // window saw, and what changed in the page)
    const seen: string[] = [];
    const started = performance.now();
    const counts = new Map<string, number>();
    const record = (e: Event): void =>
    {
        const n = (counts.get(e.type) ?? 0) + 1;
        counts.set(e.type, n);
        if (n > 5)
            return;
        let detail = e.target === source ? "" : " on " + describe(e.target);
        if (e instanceof MouseEvent)
        {
            detail += ` at (${e.clientX}, ${e.clientY})${e.isTrusted ? "" : " untrusted"}`;
            if (e.type.endsWith("out") || e.type.endsWith("leave"))
                detail += ` to ${describe(e.relatedTarget)}, now under it ${describe(document.elementFromPoint(e.clientX, e.clientY))}`;
        }
        seen.push(`${Math.round(performance.now() - started)}ms ${e.type}${detail}`);
    };
    for (const type of ["mouseenter", "mouseleave", "pointerenter", "pointerleave"])
        source.addEventListener(type, record);
    for (const type of ["mouseover", "mousemove", "mouseout", "pointerover", "pointerout", "pointercancel", "lostpointercapture", "scroll", "visibilitychange"])
        document.addEventListener(type, record, true);
    for (const type of ["blur", "focus", "resize", "pagehide", "mouseout"])
        window.addEventListener(type, record);
    const mutations: string[] = [];
    let mutationCount = 0;
    const observer = new MutationObserver(records =>
    {
        for (const m of records)
        {
            mutationCount++;
            if (mutations.length < 8)
                mutations.push(`${Math.round(performance.now() - started)}ms ${m.type}${m.attributeName === null ? "" : " " + m.attributeName} on ${describe(m.target)}`);
        }
    });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true });
    await userEvent.hover(source);
    let overlay: HTMLElement;
    try
    {
        overlay = await vi.waitUntil(() => document.querySelector<HTMLElement>(".pick-table-overlay.pick-source"));
    }
    catch (e)
    {
        const r = source.getBoundingClientRect();
        const atCentre = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const now = [...document.querySelectorAll<HTMLElement>('.table-hat[data-table="C"] span')].find(x => x.textContent === "T");
        let frame: string;
        try
        {
            const f = window.frameElement?.getBoundingClientRect();
            frame = f === undefined ? "no frame element" : `frame at (${Math.round(f.left)}, ${Math.round(f.top)}) ${Math.round(f.width)}x${Math.round(f.height)} in ${window.parent.innerWidth}x${window.parent.innerHeight}`;
        }
        catch (x)
        {
            frame = "frame unreadable: " + String(x);
        }
        throw new Error([
            "No source highlight. Events: " + (seen.length === 0 ? "none" : seen.join(", ")),
            "event counts: " + [...counts].map(([k, v]) => `${k} ${v}`).join(", "),
            `${mutationCount} mutations: ` + mutations.join(", "),
            `link ${source.isConnected ? "still in the page" : "replaced"}${now === source ? "" : " (now " + describe(now ?? null) + ")"}, at (${Math.round(r.left)}, ${Math.round(r.top)}) ${Math.round(r.width)}x${Math.round(r.height)}`,
            "at its centre: " + describe(atCentre),
            "highlights: " + [...document.querySelectorAll(".pick-table-overlay")].map(describe).join(", "),
            `window ${window.innerWidth}x${window.innerHeight}, ${frame}, has focus ${document.hasFocus()}, ${document.visibilityState}`,
            "focus: " + describe(document.activeElement) + `, ${navigator.userAgent}`,
        ].join("; "), { cause: e });
    }
    finally
    {
        observer.disconnect();
        for (const type of ["mouseenter", "mouseleave", "pointerenter", "pointerleave"])
            source.removeEventListener(type, record);
        for (const type of ["mouseover", "mousemove", "mouseout", "pointerover", "pointerout", "pointercancel", "lostpointercapture", "scroll", "visibilitychange"])
            document.removeEventListener(type, record, true);
        for (const type of ["blur", "focus", "resize", "pagehide", "mouseout"])
            window.removeEventListener(type, record);
    }
    const t = a.mainWindow()!.grid()!.displays().find(d => d.info.id === "T")!;
    const tableBox = document.querySelector('[data-table="T"].table')!.getBoundingClientRect();
    const box = overlay.getBoundingClientRect();
    expect([box.left, box.top]).toEqual([tableBox.left, tableBox.top]);
    expect(box.bottom).toBe(tableBox.top + (t.getBottomRightIncl().rowIndex - t.getPosition().rowIndex + 1) * VirtualGrid.rowHeight);
    expect(document.querySelector(".table-highlight-arrow.pick-source")).not.toBeNull();
    // Moving off stops it:
    await userEvent.hover(document.querySelector('[data-table="C"] .table-title')!);
    await vi.waitUntil(() => document.querySelector(".pick-table-overlay") === null);
});
