// columnal-mcp: a local MCP server for working on Columnal projects from an AI app.
//   node columnal-mcp.mjs [--overwrite] [--no-data] [--app-url=URL] [--no-update-check] [file.clmnl]
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import viewHtml from "virtual:columnal-view";
import { version } from "../../package.json";
import { DEFAULT_APP_URL } from "./openInApp.js";
import { ProjectFile } from "./ProjectFile.js";
import { settings } from "./options.js";
import { createServer } from "./server.js";
import { updateCheck } from "./updates.js";

const USAGE = `Usage: columnal-mcp [--overwrite] [--no-data] [--app-url=URL] [--no-update-check] [file.clmnl]
  --overwrite  save over the file opened, instead of to a copy (<name>-ai.clmnl)
  --no-data    don't let the AI read table values (it still sees names, types and expressions)
  --app-url    where the web app is, for the view's "Open in Columnal"
  --no-update-check  don't ask that site whether there is a newer version of this`;

async function main(args: readonly string[]): Promise<void>
{
    const chosen = settings(args, process.env);
    if (chosen === null)
    {
        console.error(USAGE);
        process.exitCode = 2;
        return;
    }
    // Standard output carries the protocol, so anything the engine logs goes to standard error:
    console.log = console.info = console.debug = (...what: unknown[]) => console.error(...what);
    const project = new ProjectFile(chosen);
    if (chosen.file !== undefined)
        await project.load(chosen.file);
    const url = chosen.appUrl ?? DEFAULT_APP_URL;
    const update = chosen.checkUpdates ? updateCheck(url, version) : undefined;
    // (Asked at once, so as to know by the time it is wanted)
    void update?.();
    const server = createServer(project, viewHtml, { url, ...(update === undefined ? {} : { update }) });
    await server.connect(new StdioServerTransport());
    process.stdin.on("end", () => void server.close().then(() => process.exit(0)));
}

await main(process.argv.slice(2));
