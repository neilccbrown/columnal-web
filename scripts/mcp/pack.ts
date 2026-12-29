// Packs the built MCP server (npm run mcp:build first) as a Claude Desktop extension,
// dist-mcp/columnal.mcpb, which installs by double-clicking: an MCP Bundle, a zip of the server and a
// manifest (https://github.com/modelcontextprotocol/mcpb).  "npm run mcp:pack" does both.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const path = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

const bundle = path("../../dist-mcp/bundle");
const output = path("../../dist-mcp/columnal.mcpb");
const { version, license } = JSON.parse(readFileSync(path("../../package.json"), "utf8")) as { version: string, license: string };

rmSync(bundle, { recursive: true, force: true });
mkdirSync(bundle + "/server", { recursive: true });
mkdirSync(bundle + "/licences");
copyFileSync(path("../../dist-mcp/columnal-mcp.mjs"), bundle + "/server/columnal-mcp.mjs");
copyFileSync(path("../../public/icons/icon-512.png"), bundle + "/icon.png");
copyFileSync(path("../../LICENSE.txt"), bundle + "/licences/LICENSE.txt");
// (The licences of the fonts built into the server's view)
for (const file of readdirSync(path("../../resources/gui/fonts")).filter(f => f.startsWith("OFL-Noto")))
    copyFileSync(path("../../resources/gui/fonts/" + file), `${bundle}/licences/${file}`);

// The tools which the AI sees, to list when installing, asked of the server itself
async function tools(): Promise<{ name: string, description: string }[]>
{
    const client = new Client({ name: "pack", version });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [bundle + "/server/columnal-mcp.mjs", "--no-update-check"] }));
    const listed = (await client.listTools()).tools;
    await client.close();
    return listed
        .filter(t => (t._meta?.["ui"] as { visibility?: string[] } | undefined)?.visibility?.includes("model") ?? true)
        .map(t => ({ name: t.name, description: t.description ?? "" }));
}

const manifest = {
    manifest_version: "0.3",
    name: "columnal",
    display_name: "Columnal",
    version,
    description: "Work on Columnal projects: tables of data, and transformations of them.",
    long_description: "Lets Claude open a Columnal project file (.clmnl) and add filters, sorts, calculations, summaries, joins and checks to it, and shows you the tables as it goes.  Changes are saved to a copy beside your file, unless you choose otherwise.  R code in a project is never run.  \"Open in Columnal\" opens the project in the web app, in your browser.",
    author: { name: "Neil Brown" },
    repository: { type: "git", url: "https://github.com/neilccbrown/columnal-web" },
    homepage: "https://web.columnal.xyz/",
    license,
    icon: "icon.png",
    server: {
        type: "node",
        entry_point: "server/columnal-mcp.mjs",
        mcp_config: {
            command: "node",
            args: ["${__dirname}/server/columnal-mcp.mjs"],
            env: {
                COLUMNAL_SHARE_DATA: "${user_config.share_data}",
                COLUMNAL_OVERWRITE: "${user_config.overwrite}",
                COLUMNAL_CHECK_UPDATES: "${user_config.check_updates}",
            },
        },
    },
    user_config: {
        share_data: {
            type: "boolean",
            title: "Let Claude read table values",
            description: "If off, Claude sees table and column names, types, expressions and error messages (which can quote values), but can't read rows.",
            default: true,
        },
        overwrite: {
            type: "boolean",
            title: "Save over the file opened",
            description: "If off, changes are saved to a copy, <name>-ai.clmnl.",
            default: false,
        },
        check_updates: {
            type: "boolean",
            title: "Say when there is a newer version",
            description: "Asks web.columnal.xyz, at most once a day, which version of this extension is the latest.  Nothing about you or your projects is sent.",
            default: true,
        },
    },
    tools: await tools(),
    compatibility: { platforms: ["darwin", "win32"], runtimes: { node: ">=24" } },
};
writeFileSync(bundle + "/manifest.json", JSON.stringify(manifest, null, 2) + "\n");

rmSync(output, { force: true });
// Run with npx rather than as a dependency of the project, whose own dependencies have security
// advisories which would then show in this one's audit
execFileSync("npx", ["--yes", "@anthropic-ai/mcpb@2.1.2", "pack", bundle, output], { stdio: "inherit", shell: process.platform === "win32" });
