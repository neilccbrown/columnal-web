// The app built into dist/, as `npm run build` does (without the type check), optionally with another
// version, so that it differs from the last build (a new version deployed).
import { build } from "vite";

export async function buildApp(version?: string): Promise<void>
{
    // (A production build, as Vitest sets NODE_ENV to "test", which Vite's builds take as not production)
    const nodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try
    {
        await build({ configFile: "vite.config.ts", logLevel: "warn", ...(version === undefined ? {} : { define: { __COLUMNAL_VERSION__: JSON.stringify(version) } }) });
    }
    finally
    {
        process.env.NODE_ENV = nodeEnv;
    }
}
