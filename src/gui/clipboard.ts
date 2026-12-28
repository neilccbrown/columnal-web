// Writing to and reading from the system clipboard (Java: ClipboardUtils put the content on the system
// clipboard, and read it from there).
// The engine gives the content as a map from MIME type to text: "text/plain", and Columnal's own
// format ("application/records"), which a web page can only write as a "web " custom format, where the
// browser supports them (Chromium; not Firefox or Safari).  Where it doesn't, the page keeps Columnal's
// content itself, with the text it put on the clipboard, and uses it when that text is pasted.
import { Log } from "../engine/utility/log/Log.js";

const RECORDS = "application/records";

// How the clipboard's text is read: replaced by the GUI tests in WebKit, which refuses the clipboard's reads
// in the test's frame (test/gui/setup.ts)
let textReader = (): Promise<string> => navigator.clipboard.readText();

/** The clipboard's text (Java: Clipboard.getSystemClipboard().getString()). */
export function readClipboardText(): Promise<string>
{
    return textReader();
}

/** For the GUI tests: how the clipboard's text is read. */
export function _test_setClipboardTextReader(reader: () => Promise<string>): void
{
    textReader = reader;
}

// Columnal's content that couldn't go on the clipboard, with the text that did: kept in localStorage, so
// that other tabs can paste it, and in memory where localStorage can't be used.
interface Kept
{
    readonly text: string;
    readonly records: string;
}
const KEPT_KEY = "columnal-clipboard";
let keptHere: Kept | null = null;
// (Line endings may change on the clipboard)
const sameText = (a: string, b: string): boolean => a.replace(/\r\n/g, "\n") === b.replace(/\r\n/g, "\n");

function keep(kept: Kept | null): void
{
    keptHere = kept;
    try
    {
        if (kept === null)
            localStorage.removeItem(KEPT_KEY);
        else
            localStorage.setItem(KEPT_KEY, JSON.stringify(kept));
    }
    catch
    {
        // (Too big, or no storage: it is kept in this tab, and what was stored before must go, as it is
        // read first)
        try
        {
            localStorage.removeItem(KEPT_KEY);
        }
        catch
        {
            // (No storage)
        }
    }
}

/** Columnal's content kept by the page with the given text, if that text is what it put on the clipboard. */
function keptRecordsFor(text: string): string | null
{
    const k = kept();
    return k !== null && sameText(k.text, text) ? k.records : null;
}

function kept(): Kept | null
{
    try
    {
        const stored = localStorage.getItem(KEPT_KEY);
        if (stored !== null)
            return JSON.parse(stored) as Kept;
    }
    catch
    {
        // (No storage)
    }
    return keptHere;
}

export async function writeClipboard(content: Readonly<Record<string, string>>): Promise<void>
{
    const items: Record<string, Blob> = {};
    for (const [type, text] of Object.entries(content))
    {
        const webType = type === "text/plain" ? type : "web " + type;
        // (ClipboardItem.supports is in Chromium 121, Firefox 127 and Safari 17.4 on)
        if (typeof ClipboardItem !== "undefined" && typeof ClipboardItem.supports === "function" && ClipboardItem.supports(webType))
            items[webType] = new Blob([text], { type: webType === "text/plain" ? type : webType });
    }
    const text = content["text/plain"];
    const records = content[RECORDS];
    keep(text !== undefined && records !== undefined && items["web " + RECORDS] === undefined ? { text, records } : null);
    try
    {
        // Only text: writeText (WebKit refuses the page's reads of a ClipboardItem it wrote, though not of
        // writeText's text)
        if (Object.keys(items).some(type => type !== "text/plain"))
            await navigator.clipboard.write([new ClipboardItem(items)]);
        else if (text !== undefined)
            await navigator.clipboard.writeText(text);
    }
    catch (e)
    {
        Log.log("Copying to the clipboard", e);
    }
}

/**
 * Puts content on the clipboard that isn't ready yet (the engine's copy), for a click or key press: it is
 * to be called during the event, as Safari only lets a page write to the clipboard then, and the write is
 * begun at once, with the content filled in when it comes.  (Writing once the engine had answered, as
 * Java could, Safari refused on a slow machine.)  Content of null (nothing to copy) leaves the clipboard
 * as it was.  The content must have text, and Columnal's own format (as the engine's copies do).
 */
export async function writeClipboardLater(content: Promise<Readonly<Record<string, string>> | null>): Promise<void>
{
    // (ClipboardItem.supports is in Chromium 121, Firefox 127 and Safari 17.4 on; without it, written
    // when the content comes)
    if (typeof ClipboardItem === "undefined" || typeof ClipboardItem.supports !== "function")
    {
        const c = await content;
        if (c !== null)
            await writeClipboard(c);
        return;
    }
    const recordsOnClipboard = ClipboardItem.supports("web " + RECORDS);
    // (A blob of each format, once the content has come: with none to copy, or the engine's failure,
    // they fail, and so does the write, leaving the clipboard as it was)
    let got = false;
    const ready = content.then(c =>
    {
        if (c === null)
            throw new Error("Nothing to copy");
        got = true;
        keep(recordsOnClipboard ? null : { text: c["text/plain"]!, records: c[RECORDS]! });
        return c;
    });
    const blob = (type: string, webType: string): Promise<Blob> =>
    {
        const b = ready.then(c => new Blob([c[type]!], { type: webType }));
        // (The browser waits for it; this only stops its failure counting as unhandled)
        b.catch(() => {});
        return b;
    };
    const items: Record<string, Promise<Blob>> = { "text/plain": blob("text/plain", "text/plain") };
    if (recordsOnClipboard)
        items["web " + RECORDS] = blob(RECORDS, "web " + RECORDS);
    // (Begun now, before anything is waited for)
    const written = navigator.clipboard.write([new ClipboardItem(items)]);
    let engineFailure: unknown = null;
    const c = await content.catch((e: unknown) => { engineFailure = e; return null; });
    try
    {
        await written;
    }
    catch (e)
    {
        if (got)
            Log.log("Copying to the clipboard", e);
    }
    // (The engine's failure, for the caller, as its own request would have given it)
    if (c === null && engineFailure !== null)
        throw engineFailure;
}

/**
 * Java: what View's pasteIntoEmpty reads from the clipboard: its Columnal content (the "web " format,
 * as ClipboardUtils.loadValuesFromClipboard reads it), and its text; each null if there is none (or it
 * can't be read).
 */
export async function readClipboard(): Promise<{ readonly records: string | null, readonly text: string | null }>
{
    let records: string | null = null;
    let text: string | null = null;
    try
    {
        for (const item of await navigator.clipboard.read())
        {
            if (records === null && item.types.includes("web " + RECORDS))
                records = await (await item.getType("web " + RECORDS)).text();
            if (text === null && item.types.includes("text/plain"))
                text = await (await item.getType("text/plain")).text();
        }
    }
    catch (e)
    {
        // (Firefox allows only readText without a gesture, as in the tests)
        try
        {
            text = await readClipboardText();
        }
        catch
        {
            Log.log("Pasting from the clipboard", e);
        }
    }
    if (records === null && text !== null)
        records = keptRecordsFor(text);
    return { records, text };
}
