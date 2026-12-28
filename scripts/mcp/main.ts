// columnal-mcp: a local MCP server for working on Columnal projects from an AI app.
//   node columnal-mcp.mjs [--overwrite] [--no-data] [--app-url=URL] [file.clmnl]
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import viewHtml from "virtual:columnal-view";
import { ProjectFile } from "./ProjectFile.js";
import { createServer } from "./server.js";

const USAGE = `Usage: columnal-mcp [--overwrite] [--no-data] [--app-url=URL] [file.clmnl]
  --overwrite  save over the file opened, instead of to a copy (<name>-ai.clmnl)
  --no-data    don't let the AI read table values (it still sees names, types and expressions)
  --app-url    where the web app is, for the view's "Open in Columnal"`;

async function main(args: readonly string[]): Promise<void>
{
    const appUrl = args.find(a => a.startsWith("--app-url="))?.substring("--app-url=".length);
    const flags = args.filter(a => a.startsWith("--") && !a.startsWith("--app-url="));
    const files = args.filter(a => !a.startsWith("--"));
    if (flags.some(f => f !== "--overwrite" && f !== "--no-data") || files.length > 1)
    {
        console.error(USAGE);
        process.exitCode = 2;
        return;
    }
    // Standard output carries the protocol, so anything the engine logs goes to standard error:
    console.log = console.info = console.debug = (...what: unknown[]) => console.error(...what);
    const project = new ProjectFile({ allowData: !flags.includes("--no-data"), overwrite: flags.includes("--overwrite") });
    if (files[0] !== undefined)
        await project.load(files[0]);
    const server = createServer(project, viewHtml, appUrl === undefined ? {} : { url: appUrl });
    await server.connect(new StdioServerTransport());
    process.stdin.on("end", () => void server.close().then(() => process.exit(0)));
}

await main(process.argv.slice(2));
