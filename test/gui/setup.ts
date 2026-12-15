// Before each GUI test file: the page's base styles (fonts, design tokens), as main.ts loads them.
import "../../src/gui/styles/global.css";
import { afterAll, beforeAll, expect, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import "./a11y/axeAudit.js";
import { useClipboardReaderForBrowser } from "./base/clipboard.js";

useClipboardReaderForBrowser();

// vi.waitUntil gives up after 5 s unless told otherwise, not Vitest's 1 s: CI's machines (macOS's
// especially) have taken more than a second for the page to change.  It returns as soon as its condition
// holds, so a passing test is no slower.  (expect.poll's default is set to match in vitest.browser.config.ts.)
// Waiting for the change's cause instead (the engine's reply, then Vue's redraw) is a carry-over (PLAN.md).
const WAIT_UNTIL_TIMEOUT = 5000;
const waitUntil = vi.waitUntil.bind(vi);
vi.waitUntil = ((callback: Parameters<typeof vi.waitUntil>[0], options?: Parameters<typeof vi.waitUntil>[1]) =>
    waitUntil(callback, typeof options === "number" ? options : { timeout: WAIT_UNTIL_TIMEOUT, ...options })) as typeof vi.waitUntil;

// No test may open the system's file picker: a click on a file input (the app's Import from file, or
// Open's Upload) would open one, which Firefox and WebKit show on the desktop, even when headless.  The
// tests give the files themselves (userEvent.upload, or test/gui/importing/fixtures.ts's importFile).
document.addEventListener("click", e =>
{
    if (e.target instanceof HTMLInputElement && e.target.type === "file")
        e.preventDefault();
}, true);
// (And, should one be asked for anyway, Playwright intercepts it, and the test file fails)
beforeAll(async () => { await commands.fileChoosersOpened(); });
afterAll(async () => { expect(await commands.fileChoosersOpened(), "file pickers opened").toBe(0); });

// Each test file runs in a frame of its own.  Firefox doesn't give the frame the keyboard when the page
// focuses an element in it, only when it is clicked, so a test that focused an editor and typed straight
// away (with no click first) could lose its keys when the browser's focus was elsewhere after the last
// file.  A click gives the frame the keyboard first.
beforeAll(async () =>
{
    const button = document.createElement("button");
    button.textContent = "Focus the test's frame";
    document.body.append(button);
    await userEvent.click(button);
    button.remove();
});
