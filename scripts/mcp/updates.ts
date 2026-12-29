// Whether a newer extension has been released than the one running.  The web app's site says which is
// the latest (extension.json, made by vite.config.ts); CI releases it on GitHub before publishing the
// site (.github/workflows/ci.yml).  Nothing is sent but the request itself, and any failure just means
// no notice.

export const RELEASES_URL = "https://github.com/neilccbrown/columnal-web/releases";

export interface Update
{
    readonly version: string;
    readonly download: string;
}

export type UpdateCheck = () => Promise<Update | null>;

const VERSION = /^\d+\.\d+\.\d+$/;
const TIMEOUT_MS = 3000;
// The server may be left running for days
const KEEP_MS = 24 * 60 * 60 * 1000;

function isNewer(version: string, than: string): boolean
{
    const a = version.split(".").map(Number);
    const b = than.split(".").map(Number);
    const differs = a.findIndex((n, i) => n !== b[i]);
    return differs >= 0 && a[differs]! > b[differs]!;
}

async function latest(appUrl: string, current: string, fetcher: typeof fetch): Promise<Update | null>
{
    try
    {
        const response = await fetcher(new URL("extension.json", appUrl), { signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (!response.ok)
            return null;
        const { version } = await response.json() as { version?: unknown };
        if (typeof version !== "string" || !VERSION.test(version) || !isNewer(version, current))
            return null;
        // (Made here rather than taken from the site, so that the link can only be to a release)
        return { version, download: `${RELEASES_URL}/download/extension-v${version}/columnal.mcpb` };
    }
    catch
    {
        return null;
    }
}

/** A check which asks the site at most once a day. */
export function updateCheck(appUrl: string, current: string, fetcher: typeof fetch = fetch, now: () => number = Date.now): UpdateCheck
{
    let asked: { readonly at: number, readonly answer: Promise<Update | null> } | null = null;
    return () =>
    {
        if (asked === null || now() - asked.at >= KEEP_MS)
            asked = { at: now(), answer: latest(appUrl, current, fetcher) };
        return asked.answer;
    };
}
