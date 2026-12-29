import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { defineConfig, type Plugin } from "vite";
import vue from "@vitejs/plugin-vue";
import { VitePWA } from "vite-plugin-pwa";
import { book } from "./scripts/book.js";
import { webrFiles } from "./scripts/webrFiles.js";

const fontsDir = fileURLToPath(new URL("./resources/gui/fonts/", import.meta.url));

// The built app ships the fonts' licences (the OFL requires them to go with the fonts), and its own,
// in licences/:
function licences(): Plugin
{
    return {
        name: "columnal-licences",
        apply: "build",
        generateBundle()
        {
            for (const name of readdirSync(fontsDir).filter(n => n.startsWith("OFL-")))
                this.emitFile({ type: "asset", fileName: "licences/" + name, source: readFileSync(fontsDir + name) });
            this.emitFile({ type: "asset", fileName: "licences/LICENSE.txt", source: readFileSync(new URL("./LICENSE.txt", import.meta.url)) });
        },
    };
}

// The package's version, which is also the MCP server's extension's:
const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

// Tells the extension which version of it is the latest (scripts/mcp/updates.ts); CI releases that one
// before publishing the site:
function extensionVersion(): Plugin
{
    return {
        name: "columnal-extension-version",
        apply: "build",
        generateBundle()
        {
            this.emitFile({ type: "asset", fileName: "extension.json", source: JSON.stringify({ version }) + "\n" });
        },
    };
}

// Installable, and working offline once loaded (Phase 13 step 7): the web app manifest, and the service
// worker (src/sw/sw.ts), which caches the app's files (but webR's, which it caches once R is used), and
// is registered by the app (src/gui/offline.ts), which asks before moving to a new version:
const pwa = VitePWA({
    strategies: "injectManifest",
    srcDir: "src/sw",
    filename: "sw.ts",
    injectRegister: false,
    manifest: {
        name: "Columnal",
        short_name: "Columnal",
        description: "Safer, smoother data table processing.",
        start_url: ".",
        scope: ".",
        display: "standalone",
        background_color: "#ffffff",
        theme_color: "#511bba",
        icons: [
            { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
            { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
        ],
    },
    includeManifestIcons: false,
    injectManifest: {
        globPatterns: ["**/*.{html,js,css,ttf,png,webmanifest,txt,md}"],
        globIgnores: ["webr/**"],
        // (The app's script is over 7 MB)
        maximumFileSizeToCacheInBytes: 16 * 1024 * 1024,
    },
});

export default defineConfig({
    plugins: [vue(), licences(), extensionVersion(), webrFiles(), book(), pwa],
    // The version, for the About dialog:
    define: { __COLUMNAL_VERSION__: JSON.stringify(version) },
    resolve: {
        alias: {
            "@resources": fileURLToPath(new URL("./resources", import.meta.url)),
        },
    },
    build: {
        target: "es2022",
    },
    worker: {
        format: "es",
    },
});
