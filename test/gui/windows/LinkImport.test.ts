// Opening a project carried in a link (src/gui/project/linkImport.ts).
import { afterEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { allSaved, closeApp, renderApp, type RenderedApp, shownProject, waitForLoaded } from "../fixtures/app.js";
import { GRID_FIXTURE } from "../fixtures/gridFixture.js";
import R_FILE from "../../offline/R.clmnl?raw";

let app: RenderedApp | null = null;
afterEach(async () =>
{
    if (app !== null)
        await closeApp(app);
    app = null;
    history.replaceState(null, "", location.pathname + location.search);
});

// As the MCP server makes it
async function follow(content: string, name: string): Promise<void>
{
    const bytes = new Uint8Array(await new Response(new Blob([content]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
    const data = btoa(Array.from(bytes, b => String.fromCharCode(b)).join("")).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
    location.hash = `#import=${data}&name=${encodeURIComponent(name)}`;
}

const button = (name: string): HTMLElement | undefined => [...document.querySelectorAll("button")].find(b => b.textContent?.trim() === name);
const alertText = (): string => document.querySelector(".alert-message")?.textContent ?? "";

describe("Opening a project from a link", () =>
{
    test("stores and shows it, once, and takes the data out of the URL", async () =>
    {
        const a = app = await renderApp([], null);
        await follow(GRID_FIXTURE, "From link é");
        await vi.waitUntil(() => shownProject() !== null);
        await waitForLoaded();
        const id = shownProject()!;
        expect(location.hash).not.toContain("import");
        expect((await a.store.get(id))?.name).toBe("From link é");
        await allSaved(a);
        // The same link again opens the same project, not another:
        const content = (await a.store.get(id))!.content;
        history.replaceState(null, "", location.pathname);
        await follow(content, "From link é");
        await vi.waitUntil(() => shownProject() === id);
        expect(await a.store.list()).toHaveLength(1);
    });

    test("asks before opening one with R, and does not open it on Cancel", async () =>
    {
        const a = app = await renderApp([], null);
        await follow(R_FILE, "R");
        await vi.waitUntil(() => alertText().includes("R code"));
        await userEvent.click(button("Cancel")!);
        expect(await a.store.list()).toHaveLength(0);
        expect(shownProject()).toBeNull();
    });

    test("says if the link can't be read", async () =>
    {
        const a = app = await renderApp([], null);
        location.hash = "#import=nonsense&name=x";
        await vi.waitUntil(() => alertText().includes("couldn't be read"));
        await userEvent.click(button("OK")!);
        expect(await a.store.list()).toHaveLength(0);
    });
});
