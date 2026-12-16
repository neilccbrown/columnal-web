// Working offline once loaded (Phase 13 step 7), in each browser (OFFLINE_BROWSERS, comma-separated,
// for some of them): the built app, with its service worker, opens with no network, as do a project,
// the book, and R (its files cached once it has run, and its packages kept in IndexedDB); and a new
// version, once deployed, is offered in a banner, whose Reload moves the tab to it.
import { readFileSync } from "node:fs";
import { chromium, firefox, webkit, type Browser, type BrowserType, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import { buildApp } from "./build.js";

const browsers: Record<string, BrowserType> = { chromium, firefox, webkit };
const chosen = (process.env.OFFLINE_BROWSERS ?? "chromium,firefox,webkit").split(",");

// A data table T (A: 2, 1), and an R transformation R1 of it (Doubled: 4, 2)
const project = readFileSync(new URL("R.clmnl", import.meta.url));

const mainScript = (page: Page): Promise<string | null> => page.getAttribute("script[type=module][src*='/assets/main-']", "src");

const cells = (page: Page, table: string): Promise<string[]> => page.$$eval(`[data-table="${table}"] .table-data-cell`, es => es.map(e => (e.textContent ?? "").trim()));

// Whether the service worker has all of webR's files (files.json goes in last):
const webrCached = (page: Page): Promise<boolean> => page.evaluate(async () =>
{
    const name = (await caches.keys()).find(k => k.startsWith("columnal-webr "));
    return name !== undefined && (await (await caches.open(name)).keys()).some(r => r.url.endsWith("/files.json"));
});

describe.each(chosen)("%s", name =>
{
    let browser: Browser;
    beforeAll(async () => { browser = await browsers[name]!.launch(); });
    afterAll(async () => { await browser.close(); });

    test("the app, a project, the book and R work offline once loaded", async () =>
    {
        const url = inject("appUrl");
        const context = await browser.newContext();
        const page = await context.newPage();
        await page.goto(url);
        // The service worker has cached the app (it takes the page over once it has):
        await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 60_000 });
        expect(await webrCached(page)).toBe(false);

        // A project with R in it, uploaded: R runs (installing tibble), and then its files are cached:
        await page.click(".id-initial-open");
        await page.setInputFiles(".upload-input", { name: "R.clmnl", mimeType: "text/plain", buffer: project });
        await expect.poll(() => cells(page, "R1"), { timeout: 180_000, interval: 500 }).toEqual(["4", "2"]);
        await expect.poll(() => webrCached(page), { timeout: 180_000, interval: 1000 }).toBe(true);

        await context.setOffline(true);
        expect(await page.evaluate(() => fetch("https://example.com/").then(() => "online", () => "offline"))).toBe("offline");
        // The project opens again (its id is in the URL), and R runs again:
        await page.reload();
        await expect.poll(() => cells(page, "T"), { timeout: 30_000, interval: 500 }).toEqual(["2", "1"]);
        await expect.poll(() => cells(page, "R1"), { timeout: 120_000, interval: 500 }).toEqual(["4", "2"]);
        // The book:
        await page.goto(new URL("book/", url).href);
        expect(await page.textContent("h1")).toBe("Columnal Book (Early Access)");
        // And the app from its start:
        await page.goto(url);
        await page.waitForSelector(".initial-window");
        await context.close();
    });

    test("a new version deployed is offered in a banner, and Reload moves the tab to it", async () =>
    {
        const url = inject("appUrl");
        await buildApp("0.0.0-before");
        const context = await browser.newContext();
        const page = await context.newPage();
        await page.goto(url);
        await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 60_000 });
        const before = await mainScript(page);
        expect(await page.$(".update-banner")).toBeNull();

        await buildApp("0.0.0-after");
        // (The browser looks for a new version when the app is opened, and at times; here, at once)
        await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
        await page.waitForSelector(".update-banner", { timeout: 60_000 });
        expect((await page.textContent(".update-banner span"))?.trim()).toBe("A new version of Columnal is available.");
        // Until then, the tab carries on with the old version:
        expect(await mainScript(page)).toBe(before);
        await Promise.all([page.waitForEvent("load"), page.click(".update-reload")]);
        await page.waitForSelector(".initial-window");
        expect(await mainScript(page)).not.toBe(before);
        expect(await page.$(".update-banner")).toBeNull();
        await context.close();
    });
});
