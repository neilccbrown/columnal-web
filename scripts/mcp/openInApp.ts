// Opens a project in the web app, in the user's browser.  The whole project goes in the link (see
// src/gui/project/linkImport.ts), which is too long to give to the AI app to open (some allow only
// about 2,000 characters), so a page which forwards to it is written and opened instead.
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

export const DEFAULT_APP_URL = "https://web.columnal.xyz/";

// Chrome's limit is 2MB
const MAX_LINK = 1_900_000;

// How long the browser has to read the page before it is deleted
const KEEP_MS = 60_000;

/** The link which opens a project in the app, or null if the project is too big for one. */
export function appLink(appUrl: string, name: string, content: string): string | null
{
    const link = `${appUrl}#import=${gzipSync(content, { level: 9 }).toString("base64url")}&name=${encodeURIComponent(name)}`;
    return link.length > MAX_LINK ? null : link;
}

/** Opens a file with whatever the system opens it with. */
export function openFile(file: string): Promise<void>
{
    const [command, args] = process.platform === "darwin" ? ["open", [file]]
        : process.platform === "win32" ? ["cmd", ["/c", "start", "", file]]
        : ["xdg-open", [file]];
    return new Promise((resolve, reject) => execFile(command as string, args as string[], error => error === null ? resolve() : reject(error)));
}

/** Writes a page forwarding to the link, and opens it. */
export async function openLink(link: string, open: (file: string) => Promise<void> = openFile): Promise<void>
{
    // (A directory only this user can read, as the page holds the project)
    const dir = mkdtempSync(join(tmpdir(), "columnal-open-"));
    const remove = (): void => rmSync(dir, { recursive: true, force: true });
    const page = join(dir, "open.html");
    const url = JSON.stringify(link).replaceAll("<", "\\u003c");
    writeFileSync(page, `<!DOCTYPE html>\n<meta charset="utf-8">\n<title>Opening Columnal</title>\n<p>Opening Columnal…</p>\n<script>location.replace(${url});</script>\n`, { mode: 0o600 });
    process.once("exit", remove);
    setTimeout(() =>
    {
        remove();
        process.removeListener("exit", remove);
    }, KEEP_MS).unref();
    await open(page);
}
