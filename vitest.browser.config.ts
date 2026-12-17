import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import vue from "@vitejs/plugin-vue";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import { book } from "./scripts/book.js";
import { webrFiles } from "./scripts/webrFiles.js";

// GUI tests (test/gui), in Vitest browser mode: they run in Chromium (through Playwright), with the
// app and the engine in the same page.  Engine and gui-logic tests run in Node (vitest.config.ts).
export default defineConfig({
    plugins: [vue(), webrFiles(), book()],
    // The version, for the About dialog:
    define: { __COLUMNAL_VERSION__: JSON.stringify((JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string }).version) },
    resolve: {
        alias: {
            "@resources": fileURLToPath(new URL("./resources", import.meta.url)),
        },
    },
    // Pre-bundled up front: if Vite finds them during a run, it reloads, and can end up with two copies of Vue.
    optimizeDeps: {
        include: ["vue", "reka-ui", "fast-check", "@codemirror/state", "@codemirror/view", "xlsx"],
    },
    test: {
        include: ["test/gui/**/*.test.ts"],
        setupFiles: ["test/gui/setup.ts"],
        browser: {
            enabled: true,
            headless: true,
            // The supported browsers (decided in Phase 13): Chrome, Firefox and Safari.  Pick one with
            // --browser.name=chromium (or firefox, or webkit).  Each lets the page use the clipboard
            // (for the app, and test/gui/base/clipboard.ts) in its own way: Chromium and WebKit by
            // permissions (WebKit has no "clipboard-write", which it allows anyway), Firefox by its
            // testing preference, which stops it asking the user before a paste.  Firefox on Linux also
            // pastes the last selected text on a middle click (which the tests use to dismiss popups, as
            // Java's did), whatever the page does with the click's events: that, and its keeping the
            // selected text to paste, are turned off.  And Firefox asks the user before keeping the page's
            // storage (navigator.storage.persist, which the app calls when a project is made or uploaded):
            // its prompt, never answered, stayed open for the rest of the run, and is the likely reason
            // CI's Firefox on Linux saw the pointer leave the page beneath it (Comments.test.ts's hover,
            // after Projects.test.ts uploaded a project).  Its testing preferences answer it, allowed, with
            // no prompt.
            instances: [
                { browser: "chromium", provider: playwright({ contextOptions: { permissions: ["clipboard-read", "clipboard-write"] } }) },
                { browser: "firefox", provider: playwright({ launchOptions: { firefoxUserPrefs: { "dom.events.testing.asyncClipboard": true, "dom.events.asyncClipboard.readText": true, "dom.events.asyncClipboard.clipboardItem": true, "middlemouse.paste": false, "clipboard.autocopy": false, "dom.storageManager.prompt.testing": true, "dom.storageManager.prompt.testing.allow": true } } }) },
                { browser: "webkit", provider: playwright({ contextOptions: { permissions: ["clipboard-read"] } }) },
            ],
            viewport: { width: 1280, height: 800 },
            // WebKit refuses the clipboard's reads in the test's frame (even with the permission, which the
            // page itself has): the tests read it from the page instead (test/gui/base/clipboard.ts)
            commands: {
                readClipboardText: (ctx: { page: { evaluate(f: () => Promise<string>): Promise<string> } }): Promise<string> => ctx.page.evaluate(() => navigator.clipboard.readText()),
                // (And its writes, which CI's WebKit refused too)
                writeClipboardText: (ctx: { page: { evaluate(f: (text: string) => Promise<void>, text: string): Promise<void> } }, text: string): Promise<void> => ctx.page.evaluate(t => navigator.clipboard.writeText(t), text),
                // The file pickers the page has asked for since the last call.  Once the page has a listener,
                // Playwright intercepts its pickers, so none reaches the desktop (test/gui/setup.ts)
                // The accessibility audit (test/gui/a11y/axeAudit.ts): whether it is on, and its findings
                axeAuditEnabled: (): boolean => process.env.AXE_AUDIT === "1",
                axeRecord: (_ctx: unknown, lines: string): void => appendFileSync(process.env.AXE_AUDIT_OUT ?? "axe-audit.ndjson", lines),
                fileChoosersOpened: (ctx: { page: object }): number =>
                {
                    const page = ctx.page as { on(event: "filechooser", f: () => void): void, __choosers?: number };
                    if (page.__choosers === undefined)
                    {
                        page.__choosers = 0;
                        page.on("filechooser", () => { page.__choosers! += 1; });
                    }
                    const opened = page.__choosers;
                    page.__choosers = 0;
                    return opened;
                },
            },
        },
        testTimeout: 60_000,
        // (As vi.waitUntil's, in test/gui/setup.ts: CI's machines have taken more than the default second)
        expect: { poll: { timeout: 5000 } },
        // One file at a time: files run in parallel share the browser's keyboard focus, so one file's
        // typing can land in another's field.
        fileParallelism: false,
    },
});
