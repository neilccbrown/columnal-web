// Where webR's files are, relative to the app's base (scripts/webrFiles.ts serves them there, in a
// directory named after webR's version).
declare const __WEBR_DIR__: string;

export const WEBR_DIR: string = __WEBR_DIR__;

/** webR's directory's URL. */
export function webrUrl(): string
{
    return new URL(import.meta.env.BASE_URL + WEBR_DIR, globalThis.location.href).href;
}
