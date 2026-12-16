// The service worker, so the app works offline once loaded (Phase 13 step 7), built by vite-plugin-pwa
// (vite.config.ts), which puts the list of the app's files in self.__WB_MANIFEST:
// - The app's files (its page, scripts, styles, fonts, icons, the book and the licences) are cached
//   when it's first loaded, and again when a new version is deployed. The new version's worker waits
//   until the app's banner asks it to take over (SKIP_WAITING, from src/gui/offline.ts); the tab then
//   reloads.
// - webR's files (47 MB) are cached only once R has been used: the app sends cacheWebR when R has
//   started, with webR's directory, which is named after webR's version. They are all fetched (from
//   the directory's files.json) into a cache of that directory, and the caches of other versions'
//   directories are deleted. webR's requests are answered from that cache when they can be.
// - R packages (from repo.r-wasm.org) aren't: webR keeps those installed in IndexedDB.
/// <reference lib="webworker" />
import { clientsClaim } from "workbox-core";
import { cleanupOutdatedCaches, precacheAndRoute } from "workbox-precaching";
import { createPartialResponse } from "workbox-range-requests";
import { registerRoute } from "workbox-routing";

declare const self: ServiceWorkerGlobalScope & { readonly __WB_MANIFEST: (string | { url: string, revision: string | null })[] };

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
// (Once it's active, it answers the open tabs' requests too, rather than only those of tabs opened since)
clientsClaim();

const WEBR_CACHE = "columnal-webr ";
const webrRoot = new URL("webr/", self.registration.scope).href;

// webR's requests, from the cache when there.  Emscripten reads some of its files lazily, with
// synchronous requests from webR's worker: a HEAD for the file's length, then a GET of each range of
// it, which are answered from the whole file cached.
async function fromWebRCache({ request }: { request: Request }): Promise<Response>
{
    const cached = await caches.match(request, { ignoreMethod: true });
    if (cached === undefined)
        return fetch(request);
    if (request.method === "HEAD")
        return new Response(null, { status: cached.status, statusText: cached.statusText, headers: cached.headers });
    if (request.headers.has("range"))
        return createPartialResponse(request, cached);
    return cached;
}
const isWebR = ({ url }: { url: URL }): boolean => url.href.startsWith(webrRoot);
registerRoute(isWebR, fromWebRCache, "GET");
registerRoute(isWebR, fromWebRCache, "HEAD");

// One at a time (each R start in each tab asks):
let cachingWebR: Promise<void> = Promise.resolve();

async function cacheWebR(dir: string): Promise<void>
{
    const name = WEBR_CACHE + dir;
    const cache = await caches.open(name);
    // (files.json is put in last, so its being there means they all are)
    const list = dir + "files.json";
    if (await cache.match(list) === undefined)
    {
        const files = await (await fetch(list)).json() as string[];
        await cache.addAll(files.map(f => dir + f));
        await cache.put(list, new Response(JSON.stringify(files), { headers: { "Content-Type": "application/json" } }));
    }
    for (const key of await caches.keys())
    {
        if (key.startsWith(WEBR_CACHE) && key !== name)
            await caches.delete(key);
    }
}

self.addEventListener("message", e =>
{
    const data = e.data as { readonly type?: unknown, readonly dir?: unknown } | null;
    if (data?.type === "SKIP_WAITING")
        void self.skipWaiting();
    else if (data?.type === "cacheWebR" && typeof data.dir === "string" && data.dir.startsWith(webrRoot))
    {
        const dir = data.dir;
        cachingWebR = cachingWebR.then(() => cacheWebR(dir)).catch((err: unknown) => console.warn("Caching webR's files failed (they'll be cached when R next starts)", err));
        e.waitUntil(cachingWebR);
    }
});
