// Builds the MCP server (npm run mcp:build) into one file, dist-mcp/columnal-mcp.mjs, which runs with
// Node alone: the project view's page is built first and included in it.
import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { build, type Rollup } from "vite";

const path = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

const viewBuild = await build({
    configFile: false,
    logLevel: "warn",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: { write: false, modulePreload: false, rolldownOptions: { input: path("view/view.ts"), output: { format: "es", codeSplitting: false } } },
}) as Rollup.RollupOutput | Rollup.RollupOutput[];
const output = (Array.isArray(viewBuild) ? viewBuild[0]! : viewBuild).output;
const script = output[0].code.replaceAll("</script", "<\\/script");
// (The app's style sheets which the view's script imports)
const style = output.flatMap(o => o.type === "asset" && o.fileName.endsWith(".css") ? [String(o.source)] : []).join("\n");
if (style === "")
    throw new Error("The view's build gave no style sheet");
// (Functions, as a replacement string would treat the "$"s specially)
const viewHtml = readFileSync(path("view/view.html"), "utf8")
    .replace("/*APP_STYLE*/", () => style)
    .replace("/*VIEW_SCRIPT*/", () => script);

await build({
    configFile: false,
    logLevel: "warn",
    publicDir: false,
    resolve: { alias: { "@resources": path("../../resources"), "webr": path("noWebR.ts") } },
    define: { __WEBR_DIR__: JSON.stringify("") },
    plugins: [{
        name: "columnal-view",
        resolveId: id => id === "virtual:columnal-view" ? "\0columnal-view" : null,
        load: id => id === "\0columnal-view" ? "export default " + JSON.stringify(viewHtml) + ";" : null,
    }],
    ssr: { noExternal: true, target: "node" },
    build: {
        ssr: path("main.ts"),
        outDir: path("../../dist-mcp"),
        emptyOutDir: true,
        target: "node24",
        rolldownOptions: { output: { entryFileNames: "columnal-mcp.mjs", codeSplitting: false } },
    },
});
console.log("Built dist-mcp/columnal-mcp.mjs");
