// Before each GUI test file: the page's base styles (fonts, design tokens), as main.ts loads them.
import "../../src/gui/styles/global.css";
import { afterAll, beforeAll, expect } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { useClipboardReaderForBrowser } from "./base/clipboard.js";

useClipboardReaderForBrowser();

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
