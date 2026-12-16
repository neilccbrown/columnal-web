// The book (Phase 13 step 6): Help > Book opens it in a new tab, from both windows, and its page (built
// from the AsciiDoc by scripts/book.ts, which the test server runs too) is whole, and accessible.
import axe from "axe-core";
import { afterEach, expect, test, vi } from "vitest";
import { bookUrl } from "../../../src/gui/book.js";
import { settled } from "../base/settled.js";
import { clickMenu, closeApp, renderApp, type RenderedApp } from "../fixtures/app.js";
import { closeStarted, start } from "../transformations/fixtures.js";

let app: RenderedApp | null = null;
let frame: HTMLIFrameElement | null = null;
afterEach(async () =>
{
    vi.restoreAllMocks();
    frame?.remove();
    frame = null;
    await closeStarted();
    if (app !== null)
        await closeApp(app);
    app = null;
});

async function expectBookOpened(): Promise<void>
{
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    await clickMenu("id-menu-help", "id-menu-help-book");
    await vi.waitUntil(() => open.mock.calls.length > 0);
    expect(open.mock.calls).toEqual([[bookUrl(), "_blank", "noopener"]]);
    expect(new URL(bookUrl()).pathname).toBe(import.meta.env.BASE_URL + "book/");
}

test("Help > Book opens the book in a new tab, from the initial window", async () =>
{
    app = await renderApp([{ name: "P", content: "" }], null);
    await vi.waitUntil(() => document.querySelector(".initial-window") !== null);
    await expectBookOpened();
});

test("Help > Book opens the book in a new tab, from a project's window", async () =>
{
    await start();
    await expectBookOpened();
    await settled();
    expect(document.querySelector(".light-dialog")).toBeNull();
});

test("the book's page has the book, its contents, and nothing axe finds", async () =>
{
    const f = frame = document.createElement("iframe");
    f.style.width = "1000px";
    f.style.height = "700px";
    f.src = bookUrl();
    document.body.append(f);
    const doc = await vi.waitUntil(() => f.contentDocument?.querySelector("#_join") !== null && f.contentDocument?.readyState === "complete" ? f.contentDocument : null, { timeout: 20_000 });
    await vi.waitUntil(() => doc.fonts.status === "loaded");
    expect(doc.title).toBe("Columnal Book (Early Access)");
    expect(doc.querySelector("h1")?.textContent).toBe("Columnal Book (Early Access)");
    expect(doc.querySelectorAll("nav a[href^='#']").length).toBeGreaterThan(40);
    expect(doc.querySelectorAll("main table").length).toBe(19);
    expect(getComputedStyle(doc.body).fontFamily).toContain("Noto Sans");
    // axe runs in the book's own window:
    const win = f.contentWindow as (Window & { eval(code: string): unknown, axe?: typeof axe }) | null;
    win!.eval(axe.source);
    const results = await win!.axe!.run(doc, { resultTypes: ["violations"] });
    expect(results.violations.flatMap(v => v.nodes.map(n => `${v.id}: ${n.target.map(String).join(" ")}: ${n.failureSummary ?? ""}`.slice(0, 300)))).toEqual([]);
});
