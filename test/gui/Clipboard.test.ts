// Not a port: src/gui/clipboard.ts's writeClipboardLater, the clipboard written for a copy whose content
// comes later (the engine's).  Safari only lets a page write to the clipboard during a click or key press,
// so the write must be begun before the content comes.
import { afterEach, describe, expect, test, vi } from "vitest";
import { readClipboard, writeClipboardLater } from "../../src/gui/clipboard.js";
import { setClipboardText } from "./base/clipboard.js";

const CONTENT = { "text/plain": "1\n2", "application/records": "the records" };

// The content, when it is let go
function later<T>(value: T): { promise: Promise<T>, release: () => void, fail: (e: Error) => void }
{
    let release = (): void => {};
    let fail = (_e: Error): void => {};
    const promise = new Promise<T>((resolve, reject) =>
    {
        release = () => resolve(value);
        fail = reject;
    });
    return { promise, release, fail };
}

afterEach(() => { vi.restoreAllMocks(); });

describe("writeClipboardLater", () =>
{
    test("begins the write before the content comes, then puts the content on the clipboard", async () =>
    {
        await setClipboardText("before");
        const write = vi.spyOn(navigator.clipboard, "write");
        const content = later<Readonly<Record<string, string>> | null>(CONTENT);
        const written = writeClipboardLater(content.promise);
        expect(write).toHaveBeenCalledTimes(1);
        content.release();
        await written;
        expect(await readClipboard()).toEqual({ text: "1\n2", records: "the records" });
    });

    test("leaves the clipboard as it was when there is nothing to copy", async () =>
    {
        await setClipboardText("before");
        const content = later<Readonly<Record<string, string>> | null>(null);
        const written = writeClipboardLater(content.promise);
        content.release();
        await written;
        expect((await readClipboard()).text).toBe("before");
    });

    test("gives the engine's failure, and leaves the clipboard as it was", async () =>
    {
        await setClipboardText("before");
        const content = later<Readonly<Record<string, string>> | null>(null);
        const written = writeClipboardLater(content.promise);
        content.fail(new Error("engine failed"));
        await expect(written).rejects.toThrow("engine failed");
        expect((await readClipboard()).text).toBe("before");
    });
});

describe("Columnal's content kept by the page (Firefox and Safari)", () =>
{
    // (Chromium puts it on the clipboard, so there this passes without the page keeping it)
    test("a copy too big for localStorage isn't hidden by the copy before", async () =>
    {
        await writeClipboardLater(Promise.resolve(CONTENT));
        // (Bigger than any browser's localStorage allows)
        const records = "r".repeat(12_000_000);
        await writeClipboardLater(Promise.resolve({ "text/plain": "big", "application/records": records }));
        const got = await readClipboard();
        expect(got.text).toBe("big");
        expect(got.records?.length).toBe(records.length);
    });
});
