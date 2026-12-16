// A Vite plugin which serves webR's files (R compiled to WebAssembly, from the webr npm package) at
// <base>webr/<webR's version>/, untouched: by the dev server (and so in GUI tests), and copied into the
// build, with webR's licence (its binaries are GPLv3) in licences/.  Vite
// mustn't transform them (it breaks webR's worker script), so they aren't imported as modules; the
// engine loads webR's script itself by importing "webr", and webR fetches the rest from here.  The
// directory is named after webR's version so that the service worker's cache of them (src/sw/sw.ts)
// never mixes two versions; files.json in it lists them, for the service worker to cache them all.
// The app finds the directory, relative to the base, in __WEBR_DIR__.
import { cpSync, createReadStream, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join, normalize, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin, ResolvedConfig } from "vite";

const distDir = fileURLToPath(new URL("../node_modules/webr/dist/", import.meta.url));
const version = (JSON.parse(readFileSync(fileURLToPath(new URL("../node_modules/webr/package.json", import.meta.url)), "utf8")) as { version: string }).version;
/** Where webR's files are, relative to the app's base. */
export const webrDir = "webr/" + version + "/";

// What webR loads (its REPL, tests, source maps and the other builds of its script aren't needed):
function needed(relative: string): boolean
{
    const top = relative.split(/[\\/]/)[0]!;
    return ["R.js", "R.wasm", "libRblas.so", "libRlapack.so", "webr-worker.js", "vfs"].includes(top);
}

const types: Record<string, string> = {
    ".js": "text/javascript",
    ".wasm": "application/wasm",
    ".json": "application/json",
};

// Every file webR may load, relative to its directory, with / between names:
function neededFiles(dir: string = distDir): string[]
{
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    {
        const path = join(dir, entry.name);
        const rel = relative(distDir, path).split(/[\\/]/).join("/");
        if (!needed(rel))
            return [];
        return entry.isDirectory() ? neededFiles(path) : [rel];
    });
}

export function webrFiles(): Plugin
{
    let config: ResolvedConfig;
    return {
        name: "columnal-webr-files",
        config()
        {
            return { define: { __WEBR_DIR__: JSON.stringify(webrDir) } };
        },
        configResolved(resolved)
        {
            config = resolved;
        },
        configureServer(server)
        {
            const prefix = server.config.base + webrDir;
            server.middlewares.use((req, res, next) =>
            {
                const url = (req.url ?? "").split("?")[0]!;
                if (!url.startsWith(prefix))
                {
                    next();
                    return;
                }
                const rel = normalize(decodeURIComponent(url.substring(prefix.length)));
                const file = join(distDir, rel);
                if (rel.startsWith("..") || !file.startsWith(distDir) || !needed(rel) || !existsSync(file) || !statSync(file).isFile())
                {
                    res.statusCode = 404;
                    res.end();
                    return;
                }
                res.setHeader("Content-Type", types[extname(file)] ?? "application/octet-stream");
                res.setHeader("Content-Length", statSync(file).size);
                createReadStream(file).pipe(res);
            });
        },
        writeBundle()
        {
            const outDir = join(config.root, config.build.outDir, webrDir);
            cpSync(join(distDir, "..", "LICENSE.md"), join(config.root, config.build.outDir, "licences", "webR-LICENSE.md"));
            cpSync(distDir, outDir, { recursive: true, filter: source => source.replace(/[\\/]$/, "") === distDir.replace(/[\\/]$/, "") || needed(source.substring(distDir.length).replace(/^[\\/]/, "")) });
            writeFileSync(join(outDir, "files.json"), JSON.stringify(neededFiles()));
        },
    };
}
