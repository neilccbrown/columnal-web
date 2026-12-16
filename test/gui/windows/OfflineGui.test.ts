// Working offline (Phase 13 step 7), the parts the dev server can show (the service worker itself runs
// only in the built app: test/offline): the update banner, and asking to keep the storage.
import axe from "axe-core";
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { updateAvailable } from "../../../src/gui/offline.js";
import { closeApp, renderApp, type RenderedApp } from "../fixtures/app.js";

let app: RenderedApp | null = null;
afterEach(async () =>
{
    updateAvailable.value = false;
    vi.restoreAllMocks();
    if (app !== null)
        await closeApp(app);
    app = null;
});

test("the update banner shows while a new version is waiting, as a status with a Reload button", async () =>
{
    app = await renderApp([], null);
    await vi.waitUntil(() => document.querySelector(".initial-window") !== null);
    expect(document.querySelector(".update-banner")).toBeNull();
    updateAvailable.value = true;
    const banner = await vi.waitUntil(() => document.querySelector(".update-banner"));
    expect(banner.getAttribute("role")).toBe("status");
    expect(banner.querySelector("span")?.textContent.trim()).toBe("A new version of Columnal is available.");
    expect(banner.querySelector("button.update-reload")?.textContent.trim()).toBe("Reload");
    const results = await axe.run(banner, { resultTypes: ["violations"] });
    expect(results.violations.map(v => v.id)).toEqual([]);
});

test("making a project asks the browser to keep the storage, once", async () =>
{
    const persisted = vi.spyOn(navigator.storage, "persisted").mockResolvedValue(false);
    const persist = vi.spyOn(navigator.storage, "persist").mockResolvedValue(true);
    app = await renderApp([], null);
    await userEvent.click(await vi.waitUntil(() => document.querySelector(".id-initial-new")));
    await vi.waitUntil(() => document.querySelector(".main-window") !== null);
    await vi.waitUntil(() => persist.mock.calls.length === 1);
    expect(persisted).toHaveBeenCalledTimes(1);
});
