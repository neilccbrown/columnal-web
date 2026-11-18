// A Vite plugin which serves webR's files (R compiled to WebAssembly, from the webr npm package) at
// <base>webr/, untouched: by the dev server (and so in GUI tests), and copied into the build, with
// webR's licence (its binaries are GPLv3) in licences/.  Vite
// mustn't transform them (it breaks webR's worker script), so they aren't imported as modules; the
// engine loads webR's script itself by importing "webr", and webR fetches the rest from here.
import { cpSync, createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin, ResolvedConfig } from "vite";

const distDir = fileURLToPath(new URL("../node_modules/webr/dist/", import.meta.url));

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

export function webrFiles(): Plugin
{
    let config: ResolvedConfig;
    return {
        name: "columnal-webr-files",
        configResolved(resolved)
        {
            config = resolved;
        },
        configureServer(server)
        {
            const prefix = server.config.base + "webr/";
            server.middlewares.use((req, res, next) =>
            {
                const url = (req.url ?? "").split("?")[0]!;
                if (!url.startsWith(prefix))
                {
                    next();
                    return;
                }
                const relative = normalize(decodeURIComponent(url.substring(prefix.length)));
                const file = join(distDir, relative);
                if (relative.startsWith("..") || !file.startsWith(distDir) || !needed(relative) || !existsSync(file) || !statSync(file).isFile())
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
            const outDir = join(config.root, config.build.outDir, "webr");
            cpSync(join(distDir, "..", "LICENSE.md"), join(config.root, config.build.outDir, "licences", "webR-LICENSE.md"));
            cpSync(distDir, outDir, { recursive: true, filter: source => source.replace(/[\\/]$/, "") === distDir.replace(/[\\/]$/, "") || needed(source.substring(distDir.length).replace(/^[\\/]/, "")) });
        },
    };
}
