// Builds scripts/perf/engine.ts for Node as Vite builds the app's engine worker (the same transform,
// without esbuild's keepNames, which tsx turns on and which slows the engine's hot paths), so that
// what it measures is what the app runs:
//   npx vite build --config scripts/perf/vite.engine.config.ts, then node scripts/perf/dist/engine.mjs ...
import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
    resolve: {
        alias: {
            "@resources": fileURLToPath(new URL("../../resources", import.meta.url)),
        },
    },
    build: {
        target: "es2022",
        ssr: fileURLToPath(new URL("./engine.ts", import.meta.url)),
        outDir: fileURLToPath(new URL("./dist", import.meta.url)),
        emptyOutDir: true,
        // (PERF_MINIFY=0 keeps the names, for a profile)
        minify: process.env.PERF_MINIFY !== "0",
        rolldownOptions: { output: { entryFileNames: "engine.mjs" } },
    },
    ssr: { noExternal: true },
});
