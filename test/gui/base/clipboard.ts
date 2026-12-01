// Port of the Java GUI tests' ClipboardTrait (tests-gui-base): copies, and returns what was copied.
import { expect } from "vitest";
import { commands, server, userEvent } from "vitest/browser";
import { isMac } from "../../../src/gui/shortcuts.js";
import { _test_setClipboardTextReader, readClipboard, readClipboardText } from "../../../src/gui/clipboard.js";
import { sleep } from "./util.js";

declare module "vitest/browser"
{
    interface BrowserCommands
    {
        // (vitest.browser.config.ts)
        readClipboardText(): Promise<string>;
        writeClipboardText(text: string): Promise<void>;
        fileChoosersOpened(): Promise<number>;
    }
}

/**
 * Reading the clipboard in the tests, as the app does: WebKit refuses the clipboard's reads in the test's
 * frame (even with the permission, which the page itself has), so there the app and the tests read it
 * through the page (vitest.browser.config.ts's command, installed by test/gui/setup.ts).
 */
export function useClipboardReaderForBrowser(): void
{
    if (server.browser === "webkit")
        _test_setClipboardTextReader(() => commands.readClipboardText());
}

/**
 * Puts text on the clipboard, for a test (not as the app would).  WebKit on CI's macOS also refused the
 * test frame's writes, so there it is written through the page, as reads are.
 */
export async function setClipboardText(text: string): Promise<void>
{
    if (server.browser === "webkit")
        await commands.writeClipboardText(text);
    else
        await navigator.clipboard.writeText(text);
}

/**
 * Runs the copy action (by default Ctrl/Cmd+C; Java's tests pressed F11, which the grid also copies on in
 * Chromium, but Firefox keeps F11 for full screen), and waits for the clipboard to change; the result is
 * guaranteed to be a new clipboard entry.
 */
export async function copyToClipboard(doCopyAction: () => Promise<void> = () => userEvent.keyboard(isMac() ? "{Meta>}c{/Meta}" : "{Control>}c{/Control}")): Promise<string>
{
    const BLANK_CLIPBOARD = "@TEST";
    // Clear clipboard to give a blank slate to compare against:
    await setClipboardText(BLANK_CLIPBOARD);
    await doCopyAction();
    // (Firefox now and then refuses a read, e.g. just after a menu closes: that is taken as not copied yet)
    const read = (): Promise<string> => readClipboardText().catch((e: unknown) =>
    {
        if (e instanceof DOMException && e.name === "NotAllowedError")
            return BLANK_CLIPBOARD;
        throw e;
    });
    let r = await read();
    for (let count = 80; r === BLANK_CLIPBOARD && count >= 0; count--)
    {
        await sleep(100);
        r = await read();
    }
    expect(r).not.toBe(BLANK_CLIPBOARD);
    return r;
}

/** Java: the clipboard's application/records content (written by the page as a "web " format). */
export async function recordsOnClipboard(): Promise<string | null>
{
    // (As the app reads it: in browsers without "web " formats, the page keeps it)
    return (await readClipboard()).records;
}
