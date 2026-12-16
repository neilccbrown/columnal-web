// The offline tests' server: the app built, then served by `vite preview`, as it would be deployed.
// (The preview server reads the files as they are asked for, so a test can build a new version under it.)
import { preview, type PreviewServer } from "vite";
import type { TestProject } from "vitest/node";
import { buildApp } from "./build.js";

declare module "vitest"
{
    export interface ProvidedContext
    {
        // The built app's URL
        appUrl: string;
    }
}

let server: PreviewServer | null = null;

export default async function setup(project: TestProject): Promise<() => Promise<void>>
{
    await buildApp();
    server = await preview({ configFile: "vite.config.ts", logLevel: "warn", preview: { port: 4180, strictPort: false } });
    project.provide("appUrl", server.resolvedUrls!.local[0]!);
    return async () => { await server?.close(); };
}
