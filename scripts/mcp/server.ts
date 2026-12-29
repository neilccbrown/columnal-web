// The MCP server: the AI tools (src/ai/) over a project file, and an MCP Apps view of the project
// (view/) for AI apps which can show one.
import { fromJsonSchema, McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { basename } from "node:path";
import { getUiCapability, registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { version } from "../../package.json";
import { INSTRUCTIONS } from "../../src/ai/instructions.js";
import { object, type ObjectSchema } from "../../src/ai/schema.js";
import { AITools } from "../../src/ai/tools.js";
import { appLink, DEFAULT_APP_URL, openFile, openLink } from "./openInApp.js";
import type { UpdateCheck } from "./updates.js";
import { ProjectError, type ProjectFile, type ViewSource } from "./ProjectFile.js";

export const VIEW_URI = "ui://columnal/project.html";

const SERVER_INSTRUCTIONS = `${INSTRUCTIONS}

First use open_project (or new_project, if the user wants a new one). Changes are saved as you make
them; tell the user which file they are in. If the user would like to see the project, use
show_project once: what it shows keeps itself up to date.`;

const schema = (s: ObjectSchema) => fromJsonSchema<Record<string, unknown>>(s as unknown as Parameters<typeof fromJsonSchema>[0]);

function reply(value: unknown, structured?: object): CallToolResult
{
    return {
        content: [{ type: "text", text: JSON.stringify(value) }],
        ...(structured === undefined ? {} : { structuredContent: structured as Record<string, unknown> }),
    };
}

function failure(message: string): CallToolResult
{
    return { content: [{ type: "text", text: message }], isError: true };
}

async function answer(run: () => Promise<CallToolResult>): Promise<CallToolResult>
{
    try
    {
        return await run();
    }
    catch (e)
    {
        if (!(e instanceof ProjectError))
            throw e;
        return failure(e.message);
    }
}

export interface AppOptions
{
    // Where the web app is
    readonly url?: string;
    // Opens a file in the user's browser (tests give their own)
    readonly open?: (file: string) => Promise<void>;
    // Whether there is a newer extension; not asked if not given
    readonly update?: UpdateCheck;
}

export function createServer(project: ProjectFile, viewHtml: string, app: AppOptions = {}): McpServer
{
    const server = new McpServer({ name: "columnal", version }, { instructions: SERVER_INSTRUCTIONS });

    // What opening a project says, with a word about any newer version
    const opened = async (value: object): Promise<CallToolResult> =>
    {
        const update = await app.update?.();
        return reply(update === undefined || update === null ? value
            : { ...value, update: `A newer Columnal extension (${update.version}) is available. Tell the user, who can download it from ${update.download}` });
    };

    const path = object({ path: { type: "string", description: "The .clmnl file's full path" } });
    server.registerTool("open_project", { description: "Opens a Columnal project file, closing any other.", inputSchema: schema(path) },
        input => answer(async () => opened(await project.load(input["path"] as string))));
    server.registerTool("new_project", { description: "Creates a new, empty Columnal project file.", inputSchema: schema(path) },
        input => answer(async () => opened(await project.create(input["path"] as string))));

    // (Only the definitions are taken from this: the project has its own for each file)
    for (const tool of new AITools(null!, { allowData: false }).definitions)
    {
        server.registerTool(tool.name, { description: tool.description, inputSchema: schema(tool.inputSchema), annotations: { readOnlyHint: !tool.mutates, openWorldHint: false } },
            input => answer(async () =>
            {
                const result = await project.call(tool.name, input);
                if (!result.ok)
                    return failure(result.error);
                return reply(result.savedTo === undefined ? result.value : { result: result.value, savedTo: result.savedTo });
            }));
    }

    registerAppResource(server, "Columnal project", VIEW_URI, { description: "The open project's tables" },
        async () => ({ contents: [{ uri: VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: viewHtml }] }));

    registerAppTool(server, "show_project",
        { description: "Shows the user the open project's tables, which stay up to date as you change them.", _meta: { ui: { resourceUri: VIEW_URI } } },
        () => answer(async () =>
        {
            if (getUiCapability(server.server.getClientCapabilities()) === undefined)
                return reply("This app can't show the view. Describe the tables instead, or suggest opening the saved file in Columnal.");
            const value = { shown: "The view is shown to the user.", ...await project.viewSource() };
            return reply(value, value);
        }));

    // The view's own requests, hidden from the AI.  They return data whatever the AI is allowed, so
    // are refused to an app which doesn't say it has views (it might not hide them).
    const forView = (run: () => Promise<CallToolResult>): Promise<CallToolResult> =>
        getUiCapability(server.server.getClientCapabilities()) === undefined ? Promise.resolve(failure("Only for the project view")) : answer(run);
    const hidden = { ui: { resourceUri: VIEW_URI, visibility: ["app" as const] } };
    const source = { path: { type: "string" }, savePath: { type: "string" } } as const;

    registerAppTool(server, "view_state", { description: "For the project view", inputSchema: schema(object({ ...source, since: { type: "string" } })), _meta: hidden },
        input => forView(async () =>
        {
            const args = input as unknown as ViewSource & { readonly since: string };
            const update = await app.update?.() ?? null;
            const state = { ...await project.viewState(args, args.since), ...(update === null ? {} : { update }) };
            return reply(state, state);
        }));
    registerAppTool(server, "view_rows", { description: "For the project view", inputSchema: schema(object({ ...source, table: { type: "string" }, firstRow: { type: "integer", minimum: 0 } })), _meta: hidden },
        input => forView(async () =>
        {
            const args = input as unknown as ViewSource & { readonly table: string, readonly firstRow: number };
            const result = await project.viewRows(args, args.table, args.firstRow);
            return result.ok ? reply(result.value, result.value as object) : failure(result.error);
        }));

    registerAppTool(server, "open_in_app", { description: "For the project view", inputSchema: schema(object(source)), _meta: hidden },
        input => forView(async () =>
        {
            const { file, content } = await project.viewContent(input as unknown as ViewSource);
            const link = appLink(app.url ?? DEFAULT_APP_URL, basename(file).replace(/\.clmnl$/i, ""), content);
            let problem: string | null = null;
            if (link === null)
                problem = "The project is too big to open with a link.";
            else
            {
                try
                {
                    await openLink(link, app.open ?? openFile);
                }
                catch (e)
                {
                    console.error(e);
                    problem = "The browser couldn't be opened.";
                }
            }
            const value = { file, opened: problem === null, ...(problem === null ? {} : { problem }) };
            return reply(value, value);
        }));

    return server;
}
