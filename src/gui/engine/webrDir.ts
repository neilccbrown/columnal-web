// Where webR's files are, relative to the app's base (scripts/webrFiles.ts serves them there, in a
// directory named after webR's version).
declare const __WEBR_DIR__: string;

// (Not defined outside a Vite build, e.g. when the engine runs in Node for the AI tools)
export const WEBR_DIR: string = typeof __WEBR_DIR__ === "undefined" ? "" : __WEBR_DIR__;

/** webR's directory's URL. */
export function webrUrl(): string
{
    // Outside a page (in Node) there is nowhere to serve it from, so R can't run:
    if (globalThis.location === undefined)
        return "";
    return new URL(import.meta.env.BASE_URL + WEBR_DIR, globalThis.location.href).href;
}
