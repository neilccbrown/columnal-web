// Working offline (Phase 13 step 7): the service worker (src/sw/sw.ts) is registered in the built app;
// when a new version's worker is waiting, the update banner (UpdateBanner.vue) offers to reload into it.
// The worker is asked to cache webR's files once R has started, and the browser to keep the app's
// storage (projects, R packages) when the user first makes a project.
import { shallowRef } from "vue";
import { Workbox } from "workbox-window";
import { webrUrl } from "./engine/webrDir.js";

/** Whether a new version is ready, its service worker waiting to take over: the update banner shows. */
export const updateAvailable = shallowRef(false);

let workbox: Workbox | null = null;

/** Registers the service worker: in the built app only (the dev server, and so the GUI tests, has none). */
export function registerServiceWorker(): void
{
    if (!import.meta.env.PROD || !("serviceWorker" in navigator))
        return;
    const wb = workbox = new Workbox(import.meta.env.BASE_URL + "sw.js", { scope: import.meta.env.BASE_URL });
    // (Also when one was already waiting as the tab opened)
    wb.addEventListener("waiting", () => { updateAvailable.value = true; });
    void wb.register();
}

/** The update banner's Reload: the waiting worker takes over, and the tab reloads into the new version. */
export function applyUpdate(): void
{
    const wb = workbox;
    if (wb === null)
    {
        location.reload();
        return;
    }
    wb.addEventListener("controlling", () => location.reload());
    wb.messageSkipWaiting();
}

/** R has started: the service worker caches webR's files (once), so R works offline from then on. */
export function cacheWebR(): void
{
    if (!("serviceWorker" in navigator))
        return;
    void navigator.serviceWorker.ready.then(r => r.active?.postMessage({ type: "cacheWebR", dir: webrUrl() }));
}

let askedToKeep = false;

/**
 * A project has been made: asks the browser (once a tab) to keep the app's storage, so its projects and
 * R packages aren't evicted when space runs short.  Chrome and Safari decide by themselves; Firefox asks
 * the user.  (Not waited for: the prompt can stay open.)
 */
export function keepStorage(): void
{
    if (askedToKeep)
        return;
    askedToKeep = true;
    const storage = navigator.storage as StorageManager | undefined;
    if (storage === undefined || typeof storage.persist !== "function")
        return;
    void storage.persisted().then(kept => kept || storage.persist()).catch(() => false);
}
