// Projects in the browser's storage (docs/gui-spec/projects.md): autosaving, reopening, undo, Save as,
// Save a copy, a project open in another tab, column widths, and the Open dialog and recent projects.
import { afterEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { EngineHost } from "../../../src/gui/engine/EngineHost.js";
import { EngineClient } from "../../../src/gui/engine/EngineClient.js";
import { InPageTransport } from "../../../src/gui/engine/transports.js";
import { acquireProjectLock } from "../../../src/gui/project/projectLock.js";
import { ProjectSession } from "../../../src/gui/project/ProjectSession.js";
import { ProjectStore } from "../../../src/gui/project/ProjectStore.js";
import { isMac } from "../../../src/gui/shortcuts.js";
import { allSaved, clickMenu, closeApp, renderApp, type RenderedApp, shownProject, waitForLoaded } from "../fixtures/app.js";
import { GRID_FIXTURE } from "../fixtures/gridFixture.js";
import VERSION_1_FILE from "../../engine/transformations/golden-handwritten/input-version1.rec?raw";
import { settled } from "../base/settled.js";

let app: RenderedApp | null = null;
afterEach(async () =>
{
    if (app !== null)
        await closeApp(app);
    app = null;
});

// The value of T's column N, row 0, as the engine has it
function firstN(host: EngineHost): string
{
    return host.tableManager.getSingleTableOrNull(host.tableManager.getAllTables().find(t => t.getId().getRaw() === "T")!.getId())!.getData().getColumns()[0]!.getType().getCollapsed(0).toString();
}

// Edits T's column N, row 0, as the cell editor does
async function editFirstN(host: EngineHost, text: string): Promise<void>
{
    // (The host's table versions are its own)
    const version = (host as unknown as { tables: Map<string, { version: number }> }).tables.get("T")!.version;
    host.edit("T", version, 0, 0, text);
}

// How long to wait for a change to be saved (CI's macOS machines have taken more than waitUntil's default second)
const SAVED = { timeout: 5000 };

async function content(a: RenderedApp, id: string): Promise<string>
{
    return (await a.store.get(id))?.content ?? "";
}

describe("Projects", () =>
{
    test("a project saves after each change, and opens again as saved", async () =>
    {
        const a = app = await renderApp([{ name: "P", content: GRID_FIXTURE }], 0);
        await waitForLoaded();
        const id = shownProject()!;
        await editFirstN(a.transports[0]!.host, "7");
        await vi.waitUntil(async () => (await content(a, id)).includes("7 , \"a\""), SAVED);
        // Reopened (as reloading the tab does), it has the change:
        a.rerender(id);
        await waitForLoaded();
        await vi.waitUntil(() => a.transports[1]!.host.tableManager.getAllTables().length === 2);
        expect(firstN(a.transports[1]!.host)).toBe("7");
        expect(document.title).toBe("P");
    });

    test("a section of an unknown type is warned about on opening, and kept when saved", async () =>
    {
        const unknown = "FUTURE @BEGIN XY\nXY something new\n@END XY FUTURE\n";
        const a = app = await renderApp([{ name: "P", content: GRID_FIXTURE + unknown }], 0);
        await waitForLoaded();
        const id = shownProject()!;
        const dialog = await vi.waitUntil(() => document.querySelector<HTMLElement>("[role=alertdialog], [role=dialog]"), { timeout: 5000 });
        expect(dialog.textContent).toContain("Opening P");
        expect(dialog.textContent).toContain("This file has content Columnal doesn't recognise (FUTURE). It will be kept, but not used.");
        await editFirstN(a.transports[0]!.host, "7");
        await vi.waitUntil(async () => (await content(a, id)).includes("7 , \"a\""), SAVED);
        expect(await content(a, id)).toContain(unknown);
        await userEvent.click(dialog.querySelector(".ok-button, .close-button")!);
        await vi.waitUntil(() => document.querySelector("[role=alertdialog], [role=dialog]") === null);
    });

    test("a project with a comment opens again after being saved", async () =>
    {
        const a = app = await renderApp([{ name: "P", content: GRID_FIXTURE }], 0);
        await waitForLoaded();
        const id = shownProject()!;
        a.transports[0]!.host.addComment(8, 8);
        await vi.waitUntil(async () => (await content(a, id)).includes("@BEGIN DD"), SAVED);
        await vi.waitUntil(async () => (await content(a, id)).includes(" COMMENT\n"), SAVED);
        await allSaved(a);
        a.rerender(id);
        await waitForLoaded();
        await vi.waitUntil(() => a.transports[1]!.host.tableManager.getAllTables().length === 2, SAVED);
        await settled();
        expect(document.querySelector("[role=alertdialog], [role=dialog]")).toBeNull();
    });

    test("undo goes back to the save before", async () =>
    {
        const a = app = await renderApp([{ name: "P", content: GRID_FIXTURE }], 0);
        await waitForLoaded();
        const id = shownProject()!;
        const host = a.transports[0]!.host;
        await editFirstN(host, "7");
        await vi.waitUntil(async () => (await content(a, id)).includes("7 , \"a\""), SAVED);
        await editFirstN(host, "8");
        await vi.waitUntil(async () => (await content(a, id)).includes("8 , \"a\""), SAVED);
        await clickMenu("id-menu-edit", "id-menu-edit-undo");
        await vi.waitUntil(async () => (await content(a, id)).includes("7 , \"a\""), SAVED);
        expect(firstN(host)).toBe("7");
        await clickMenu("id-menu-edit", "id-menu-edit-undo");
        await vi.waitUntil(async () => (await content(a, id)).includes("1 , \"a\""), SAVED);
        expect(firstN(host)).toBe("1");
        // Nothing more to undo: nothing happens, and changes are still saved (Java bug, fixed: Java
        // stopped saving)
        await clickMenu("id-menu-edit", "id-menu-edit-undo");
        await allSaved(a);
        expect(firstN(host)).toBe("1");
        await editFirstN(host, "5");
        await vi.waitUntil(async () => (await content(a, id)).includes("5 , \"a\""), SAVED);
    });

    test("Save as makes a new project, which is then the one open", async () =>
    {
        const a = app = await renderApp([{ name: "P", content: GRID_FIXTURE }], 0);
        await waitForLoaded();
        const oldId = shownProject()!;
        await clickMenu("id-menu-project", "id-menu-project-saveAs");
        const field = await vi.waitUntil(() => document.querySelector<HTMLInputElement>(".save-as-name"));
        expect(field.value).toBe("P");
        await userEvent.fill(field, "Renamed");
        await userEvent.click(document.querySelector(".ok-button")!);
        await vi.waitUntil(() => shownProject() !== oldId);
        const newId = shownProject()!;
        expect(document.title).toBe("Renamed");
        expect(await content(a, newId)).toContain("CALCULATE Double");
        expect((await a.store.recent()).map(p => p.name)).toEqual(["Renamed"]);
        // Later changes go to the new project:
        await editFirstN(a.transports[0]!.host, "9");
        await vi.waitUntil(async () => (await content(a, newId)).includes("9 , \"a\""), SAVED);
        expect(await content(a, oldId)).not.toContain("9 , \"a\"");
    });

    test("Save a copy downloads the file", async () =>
    {
        app = await renderApp([{ name: "P", content: GRID_FIXTURE }], 0);
        await waitForLoaded();
        const downloads: { name: string, href: string }[] = [];
        const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement)
        {
            downloads.push({ name: this.download, href: this.href });
        });
        try
        {
            await clickMenu("id-menu-project", "id-menu-project-saveCopy");
            await vi.waitUntil(() => downloads.length === 1);
            expect(downloads[0]!.name).toBe("P.clmnl");
            expect(await (await fetch(downloads[0]!.href)).text()).toContain("CALCULATE Double");
        }
        finally
        {
            click.mockRestore();
        }
    });

    test("a project open in another tab opens for reading only", async () =>
    {
        const a = app = await renderApp([{ name: "P", content: GRID_FIXTURE }]);
        const lock = await acquireProjectLock(a.ids[0]!);
        try
        {
            a.rerender(a.ids[0]!);
            await waitForLoaded();
            expect(document.querySelector(".banner-message.error")?.textContent).toContain("open in another tab");
            await editFirstN(a.transports[0]!.host, "7");
            await allSaved(a);
            expect(await content(a, a.ids[0]!)).toBe(GRID_FIXTURE);
        }
        finally
        {
            lock?.release();
        }
    });

    test("column widths are saved, and loaded", async () =>
    {
        // A file with a column width, as the engine saves it:
        const client = new EngineClient(new InPageTransport());
        await client.request("load", GRID_FIXTURE);
        const withWidth = await client.request("save", ["COLUMNWIDTH 2 150"]);
        client.close();
        const a = app = await renderApp([{ name: "P", content: withWidth }], 0);
        await waitForLoaded();
        const id = shownProject()!;
        await editFirstN(a.transports[0]!.host, "7");
        await vi.waitUntil(async () => (await content(a, id)).includes("7 , \"a\""), SAVED);
        expect(await content(a, id)).toContain("COLUMNWIDTH 2 150");
    });

    // (Not in Java.)  The initial window's recent list and the Open dialog's list, by the keyboard: Down
    // and Up move the selection (from none to the first, and no further than either end), and Enter
    // (or, in the recent list, Space) opens the project selected.
    test("the recent list and the Open dialog's list, by the keyboard", async () =>
    {
        const a = app = await renderApp([{ name: "First", content: GRID_FIXTURE }, { name: "Second", content: GRID_FIXTURE }, { name: "Third", content: GRID_FIXTURE }]);
        for (const id of a.ids)
        {
            await a.store.usedProject(id);
            await new Promise(r => setTimeout(r, 5));
        }
        a.rerender(null);
        await vi.waitUntil(() => document.querySelectorAll(".recent-item").length === 3);
        // (An item of the Open dialog's list also shows when it was saved)
        const selected = (items: string): string[] => [...document.querySelectorAll(items + "[aria-selected=true]")].map(e => (e.querySelector(".project-name") ?? e).textContent.trim());
        document.querySelector<HTMLElement>(".recent-list")!.focus();
        // (Enter with none selected does nothing)
        await userEvent.keyboard("{Enter}");
        expect(document.querySelector(".initial-window")).not.toBeNull();
        expect(selected(".recent-item")).toEqual([]);
        await userEvent.keyboard("{ArrowDown}");
        expect(selected(".recent-item")).toEqual(["Third"]);
        await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");
        expect(selected(".recent-item")).toEqual(["First"]);
        await userEvent.keyboard("{ArrowUp}");
        expect(selected(".recent-item")).toEqual(["Second"]);
        await userEvent.keyboard(" ");
        await waitForLoaded();
        expect(shownProject()).toBe(a.ids[1]);

        // The Open dialog, from the initial window:
        a.rerender(null);
        await userEvent.click(await vi.waitUntil(() => document.querySelector(".id-initial-open")));
        await vi.waitUntil(() => document.querySelectorAll(".project-item").length === 3 && document.activeElement?.classList.contains("project-list") === true);
        // (Most recently saved first)
        const names = [...document.querySelectorAll(".project-item .project-name")].map(e => e.textContent.trim());
        expect(selected(".project-item")).toEqual([]);
        await userEvent.keyboard("{ArrowUp}");
        expect(selected(".project-item")).toEqual([names[0]]);
        await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowUp}");
        expect(selected(".project-item")).toEqual([names[1]]);
        await userEvent.keyboard("{Enter}");
        await waitForLoaded();
        expect(shownProject()).toBe(a.ids[["First", "Second", "Third"].indexOf(names[1]!)]);
    });

    test("Open: choosing, uploading and deleting projects", async () =>
    {
        const a = app = await renderApp([{ name: "First", content: GRID_FIXTURE }, { name: "Second", content: GRID_FIXTURE }]);
        await vi.waitUntil(() => document.querySelector(".initial-window") !== null);
        await userEvent.click(document.querySelector(".id-initial-open")!);
        await vi.waitUntil(() => document.querySelectorAll(".project-item").length === 2);
        // Deleting one:
        const second = [...document.querySelectorAll(".project-item")].find(e => e.textContent?.includes("Second"))!;
        await userEvent.click(second);
        await userEvent.click(document.querySelector(".delete-button")!);
        await vi.waitUntil(() => document.querySelectorAll("[role=dialog]").length === 2);
        await userEvent.click(document.querySelectorAll<HTMLElement>("[role=dialog]")[1]!.querySelector(".ok-button")!);
        await vi.waitUntil(() => document.querySelectorAll(".project-item").length === 1);
        expect(await a.store.get(a.ids[1]!)).toBeNull();
        // Uploading a file opens it:
        await userEvent.upload(document.querySelector<HTMLInputElement>(".upload-input")!, new File([GRID_FIXTURE], "Uploaded.clmnl"));
        await waitForLoaded();
        const id = shownProject()!;
        expect((await a.store.get(id))?.name).toBe("Uploaded");
        await vi.waitUntil(() => a.transports[0]!.host.tableManager.getAllTables().length === 2);
        // The open project can't be deleted:
        await clickMenu("id-menu-project", "id-menu-project-open");
        await vi.waitUntil(() => document.querySelectorAll(".project-item").length === 2);
        await userEvent.click([...document.querySelectorAll(".project-item")].find(e => e.textContent?.includes("Uploaded"))!);
        expect(document.querySelector<HTMLButtonElement>(".delete-button")!.disabled).toBe(true);
        // Opening one from a project's window opens it in another tab:
        await userEvent.dblClick([...document.querySelectorAll(".project-item")].find(e => e.textContent?.includes("First"))!);
        await vi.waitUntil(() => a.openedInNewTab.length === 1);
        expect(a.openedInNewTab).toEqual([a.ids[0]]);
    });

    test("recent projects, on the initial window and the menu", async () =>
    {
        const a = app = await renderApp([{ name: "First", content: GRID_FIXTURE }, { name: "Second", content: GRID_FIXTURE }, { name: "Never", content: "" }]);
        await a.store.usedProject(a.ids[0]!);
        await new Promise(r => setTimeout(r, 5));
        await a.store.usedProject(a.ids[1]!);
        a.rerender(null);
        // The most recently opened first; never opened ones aren't there (as in Java):
        await vi.waitUntil(() => document.querySelectorAll(".recent-item").length === 2);
        expect([...document.querySelectorAll(".recent-item")].map(e => e.textContent?.trim())).toEqual(["Second", "First"]);
        await userEvent.dblClick(document.querySelectorAll(".recent-item")[1]!);
        await waitForLoaded();
        expect(shownProject()).toBe(a.ids[0]);
        // Now at the top, as the project menu's recent list shows:
        await userEvent.click(document.querySelector(".menu-bar .id-menu-project")!);
        // (By the keyboard: Playwright never finds the submenu's item still enough to point at)
        (await vi.waitUntil(() => document.querySelector<HTMLElement>(".id-menu-project-open-recent"))).focus();
        await userEvent.keyboard("{ArrowRight}");
        await vi.waitUntil(() => document.querySelectorAll(".recent-project").length === 2);
        expect([...document.querySelectorAll(".recent-project")].map(e => e.textContent?.trim())).toEqual(["First", "Second"]);
    });

    // (Not in Java.)  The initial window's example projects: choosing one makes a new project that is
    // a copy of it, named for it (with a number if that name is taken), and opens it.
    test("an example project opens as a new project of its own", async () =>
    {
        const a = app = await renderApp();
        await userEvent.click(await vi.waitUntil(() => document.querySelector(".id-initial-example-sunspots")));
        await waitForLoaded();
        const first = shownProject()!;
        const project = await a.store.get(first);
        expect(project?.name).toBe("Sunspot cycles");
        expect(project?.content).toContain("Sunspots");
        expect(project?.content).toContain("TRANSFORMATION @BEGIN");

        // A second time makes another, rather than reopening that one:
        a.rerender(null);
        await userEvent.click(await vi.waitUntil(() => document.querySelector(".id-initial-example-sunspots")));
        await waitForLoaded();
        expect(shownProject()).not.toBe(first);
        expect((await a.store.get(shownProject()!))?.name).toBe("Sunspot cycles 2");
    });

    test("menu shortcuts, but not while a dialog is open", async () =>
    {
        const a = app = await renderApp([{ name: "P", content: GRID_FIXTURE }], 0);
        await waitForLoaded();
        const shortcut = (key: string): string => isMac() ? `{Meta>}${key}{/Meta}` : `{Control>}${key}{/Control}`;
        document.querySelector<HTMLElement>(".main-grid")!.focus();
        await userEvent.keyboard(shortcut("o"));
        await vi.waitUntil(() => document.querySelector(".project-list") !== null);
        // In the dialog, Alt+Shift+N (New project) does nothing:
        await userEvent.keyboard("{Alt>}{Shift>}N{/Shift}{/Alt}");
        await settled();
        expect(a.openedInNewTab).toEqual([]);
        await userEvent.keyboard("{Escape}");
        await vi.waitUntil(() => document.querySelector(".project-list") === null);
        await userEvent.keyboard("{Alt>}{Shift>}N{/Shift}{/Alt}");
        await vi.waitUntil(() => a.openedInNewTab.length === 1);
    });

    // (Not in Java.)  A file saved by the first version of Columnal (VERSION 1: sections without
    // prefixes, values without commas, and the old expression syntax) opens, with what its
    // transformations compute shown, and is saved in the current version.
    // (TransformationsGolden.test.ts checks the file loads as in Java.)
    test("a file saved by an older version opens, and is saved in the current version", async () =>
    {
        const a = app = await renderApp([{ name: "Old", content: VERSION_1_FILE }], 0);
        await waitForLoaded();
        const id = shownProject()!;
        const host = a.transports[0]!.host;
        await vi.waitUntil(() => host.tableManager.getAllTables().length === 3);
        // Calc's cells, by column name:
        const cell = (table: string, column: string, row: number): string | undefined =>
        {
            const columns = host.tableManager.getAllTables().find(t => t.getId().getRaw() === table)!.getData().getColumnIds().map(c => c.getRaw());
            return document.querySelector(`[data-table="${table}"] .row[data-row="${row}"] .cell[data-col="${columns.indexOf(column)}"]`)?.textContent.trim();
        };
        // (Once the cells have their contents)
        await vi.waitUntil(() => [0, 1].every(r => ["Name", "Double", "Area", "Total", "Shout"].every(c => (cell("Calc", c, r) ?? "") !== "")));
        expect([0, 1].map(r => [cell("Calc", "Name", r), cell("Calc", "Double", r), cell("Calc", "Area", r), cell("Calc", "Total", r), cell("Calc", "Shout", r)])).toEqual([
            ["\"apple\"", "6", "4", "1.5", "\"apple!\""],
            ["\"banana\"", "-3", "0", "1.5", "\"banana!\""],
        ]);
        await vi.waitUntil(() => (cell("Kept", "Name", 0) ?? "") !== "");
        expect(cell("Kept", "Name", 0)).toBe("\"apple\"");
        expect(cell("Kept", "Name", 1)).toBeUndefined();
        expect([...document.querySelectorAll<HTMLTextAreaElement>(".grid-comment-field")].map(e => e.value)).toEqual(["A comment"]);
        // Saved in the current version once open, with the expressions in the current syntax:
        await vi.waitUntil(async () => (await content(a, id)).startsWith("COLUMNAL\nVERSION 3\n"), SAVED);
        const saved = await content(a, id);
        expect(saved).toContain(" CALCULATE Double @EXPRESSION column\\\\Size * 2\n");
        expect(saved).toContain(" CALCULATE Total @EXPRESSION @call function\\\\number\\sum(table\\\\Src#Size)\n");
        // And a change is computed, and saved:
        const version = (host as unknown as { tables: Map<string, { version: number }> }).tables.get("Src")!.version;
        host.edit("Src", version, 1, 0, "5");
        await vi.waitUntil(() => cell("Calc", "Double", 0) === "10");
        expect(cell("Calc", "Total", 0)).toBe("3.5");
        await vi.waitUntil(async () => (await content(a, id)).includes("\"apple\" , 5 , "), SAVED);
    });

    test("a project that no longer exists", async () =>
    {
        app = await renderApp();
        app.rerender("no-such-project");
        await vi.waitUntil(() => document.querySelector(".initial-window") !== null);
        expect(document.querySelector("[role=dialog]")?.textContent).toContain("no longer exists");
        expect(shownProject()).toBeNull();
    });

    // (A test's app closed, or a window replaced, while its project was still loading: on CI, the next
    // app showed "Error loading P: Engine closed before answering load")
    test("a project whose window closes while it loads shows no error", async () =>
    {
        const store = await ProjectStore.open("columnal-test-" + crypto.randomUUID());
        try
        {
            const id = await store.create("P", GRID_FIXTURE);
            // (An engine that never answers, closed while the load waits)
            const transport = { send: (): void => {}, onReceive: null, close: (): void => {} };
            const client = new EngineClient(transport);
            const errors: string[] = [];
            const session = new ProjectSession(store, id, client, null as never, (title, message) => errors.push(title + ": " + message));
            const loading = session.load();
            await vi.waitUntil(() => (client as unknown as { waiting: Map<unknown, unknown> }).waiting.size > 0);
            client.close();
            expect(await loading).toBe(true);
            expect(errors).toEqual([]);
            await session.close();
        }
        finally
        {
            store.close();
        }
    });
});
