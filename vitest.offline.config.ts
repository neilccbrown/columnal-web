import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

// Working offline (Phase 13 step 7): the built app, served by `vite preview` (test/offline/globalSetup.ts),
// in each browser through Playwright, which can take the browser offline: the service worker only runs in
// the built app, and the GUI tests' browser (Vitest's) needs its connection.
export default defineConfig({
    resolve: {
        alias: {
            "@resources": fileURLToPath(new URL("./resources", import.meta.url)),
        },
    },
    test: {
        include: ["test/offline/**/*.test.ts"],
        environment: "node",
        globalSetup: ["test/offline/globalSetup.ts"],
        // (webR starts, installs tibble, and its 47 MB are cached)
        testTimeout: 300_000,
        hookTimeout: 300_000,
    },
});
