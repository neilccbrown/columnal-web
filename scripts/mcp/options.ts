// The server's settings: command line flags, or environment variables, which the Claude Desktop
// extension sets from what the user chose (see pack.ts).
import type { ProjectOptions } from "./ProjectFile.js";

export interface Settings extends ProjectOptions
{
    readonly appUrl: string | undefined;
    readonly file: string | undefined;
    // Whether to ask the web app's site if there is a newer extension
    readonly checkUpdates: boolean;
}

/** The settings, or null if the arguments are wrong. */
export function settings(args: readonly string[], env: Readonly<Record<string, string | undefined>>): Settings | null
{
    const appUrl = args.find(a => a.startsWith("--app-url="))?.substring("--app-url=".length);
    const flags = args.filter(a => a.startsWith("--") && !a.startsWith("--app-url="));
    const files = args.filter(a => !a.startsWith("--"));
    if (flags.some(f => f !== "--overwrite" && f !== "--no-data" && f !== "--no-update-check") || files.length > 1)
        return null;
    // (The extension's variables are "true" or "false".  Anything else, were that to change, takes
    // the more careful choice.)
    const share = env["COLUMNAL_SHARE_DATA"];
    const check = env["COLUMNAL_CHECK_UPDATES"];
    return {
        allowData: !flags.includes("--no-data") && (share === undefined || share === "true"),
        overwrite: flags.includes("--overwrite") || env["COLUMNAL_OVERWRITE"] === "true",
        checkUpdates: !flags.includes("--no-update-check") && (check === undefined || check === "true"),
        appUrl,
        file: files[0],
    };
}
