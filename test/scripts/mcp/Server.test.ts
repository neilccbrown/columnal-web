// The MCP server (scripts/mcp/), with an MCP client connected to it in this process.
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { appLink } from "../../../scripts/mcp/openInApp.js";
import { ProjectFile, type ProjectOptions } from "../../../scripts/mcp/ProjectFile.js";
import { createServer, type AppOptions } from "../../../scripts/mcp/server.js";

const EXAMPLE = new URL("../../../resources/examples/sunspots.clmnl", import.meta.url);
const WITH_R = new URL("../../offline/R.clmnl", import.meta.url);

let dir: string;
const closers: (() => void)[] = [];

beforeEach(() =>
{
    dir = mkdtempSync(join(tmpdir(), "columnal-mcp-"));
});

afterEach(() =>
{
    closers.splice(0).forEach(c => c());
    rmSync(dir, { recursive: true, force: true });
});

interface Reply
{
    readonly text: string;
    readonly structured: Record<string, unknown> | undefined;
    readonly isError: boolean;
}

async function connect(options: Partial<ProjectOptions> = {}, views: boolean = true, app: AppOptions = {})
{
    const project = new ProjectFile({ allowData: true, overwrite: false, ...options });
    const server = createServer(project, "<p>view</p>", app);
    const client = new Client({ name: "test", version: "1" }, { capabilities: views ? { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } } } : {} });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    await client.connect(clientSide);
    closers.push(() => project.close());
    const call = async (name: string, args: Record<string, unknown> = {}): Promise<Reply> =>
    {
        const result = await client.callTool({ name, arguments: args });
        return {
            text: result.content.map(c => c.type === "text" ? c.text : "").join(""),
            structured: result.structuredContent as Record<string, unknown> | undefined,
            isError: result.isError === true,
        };
    };
    return { client, call };
}

function example(name: string = "sun.clmnl", source: URL = EXAMPLE): string
{
    const path = join(dir, name);
    copyFileSync(source, path);
    return path;
}

describe("MCP server", () =>
{
    test("Offers the tools, the view's hidden from the model", async () =>
    {
        const { client } = await connect();
        const tools = (await client.listTools()).tools;
        expect(tools.map(t => t.name)).toEqual(expect.arrayContaining(["open_project", "list_tables", "add_filter", "show_project", "view_rows"]));
        expect(tools.find(t => t.name === "view_rows")!._meta?.["ui"]).toMatchObject({ visibility: ["app"] });
        const resource = await client.readResource({ uri: "ui://columnal/project.html" });
        expect(resource.contents[0]).toMatchObject({ mimeType: "text/html;profile=mcp-app", text: "<p>view</p>" });
    });

    test("Asks for a project first", async () =>
    {
        const { call } = await connect();
        expect(await call("list_tables")).toMatchObject({ isError: true });
    });

    test("Saves changes to a copy, leaving the file opened", async () =>
    {
        const path = example();
        const { call } = await connect();
        await call("open_project", { path });
        expect(existsSync(join(dir, "sun-ai.clmnl"))).toBe(false);
        const added = await call("add_filter", { source: "Ranked", expression: "Peak > 200", name: "Strong" });
        expect(added.isError, added.text).toBe(false);
        expect(readFileSync(path, "utf8")).toBe(readFileSync(EXAMPLE, "utf8"));
        expect(readFileSync(join(dir, "sun-ai.clmnl"), "utf8")).toContain("Strong");
        // (The copy opens, and opening again takes another name)
        const again = await call("open_project", { path: join(dir, "sun-ai.clmnl") });
        expect(again.text).toContain("sun-ai-2.clmnl");
        expect((await call("list_tables")).text).toContain("Strong");
    });

    test("Can save over the file opened", async () =>
    {
        const path = example();
        const { call } = await connect({ overwrite: true });
        await call("open_project", { path });
        await call("delete_table", { table: "Ranked" });
        expect(readFileSync(path, "utf8")).not.toContain("Ranked");
        expect(existsSync(join(dir, "sun-ai.clmnl"))).toBe(false);
    });

    test("Creates a project, but not over a file", async () =>
    {
        const { call } = await connect();
        const path = join(dir, "new.clmnl");
        await call("new_project", { path });
        await call("create_data_table", { name: "T", columns: [{ name: "N", type: "Number" }], rows: [["1"], ["2"]] });
        expect(readFileSync(path, "utf8")).toContain("@COLUMN N");
        expect((await call("new_project", { path })).isError).toBe(true);
        expect((await call("new_project", { path: join(dir, "notes.txt") })).isError).toBe(true);
    });

    test("Does not run a file's R", async () =>
    {
        const path = example("r.clmnl", WITH_R);
        const { call } = await connect();
        await call("open_project", { path });
        expect((await call("list_tables")).text).toContain("untrusted");
    });

    test("Gives the view the tables and rows, even with data kept from the AI", async () =>
    {
        const path = example();
        const { call } = await connect({ allowData: false });
        await call("open_project", { path });
        expect((await call("read_rows", { table: "Ranked" })).isError).toBe(true);
        const source = await shown(call);
        const state = (await call("view_state", { ...source, since: "" })).structured!;
        expect(state["file"]).toBe("sun.clmnl");
        expect((state["tables"] as unknown[]).length).toBe(9);
        const sources = new Map((state["tables"] as { id: string, sources: string[] }[]).map(t => [t.id, t.sources]));
        expect([...sources.values()].filter(s => s.length > 0).length).toBeGreaterThan(0);
        expect([...sources.values()].flat().filter(s => !sources.has(s))).toEqual([]);
        expect((await call("view_state", { ...source, since: state["version"] })).structured).toEqual({ version: state["version"] });
        const rows = (await call("view_rows", { ...source, table: "Ranked", firstRow: 0 })).structured!;
        expect((rows["rows"] as { text: string }[][])[0]!.slice(0, 2).map(c => c.text)).toEqual(["19", "268.8"]);
    });

    test("Answers the view from another process, following changes", async () =>
    {
        // (As Claude Desktop does: the AI's requests go to one server, the view's to another)
        const path = example();
        const ai = await connect();
        const view = await connect();
        await ai.call("open_project", { path });
        const source = await shown(ai.call);
        const before = (await view.call("view_state", { ...source, since: "" })).structured!;
        await ai.call("add_filter", { source: "Ranked", expression: "Peak > 200", name: "Strong" });
        const after = (await view.call("view_state", { ...source, since: before["version"] })).structured!;
        expect(after["file"]).toBe("sun-ai.clmnl");
        expect((after["tables"] as unknown[]).length).toBe(10);
        expect((await view.call("view_rows", { ...source, table: "Strong", firstRow: 0 })).isError).toBe(false);
    });

    test("Opens the saved project in the app, through a page forwarding to it", async () =>
    {
        const path = example();
        const pages: string[] = [];
        const { call } = await connect({}, true, { url: "http://app.test/", open: async file => { pages.push(readFileSync(file, "utf8")); } });
        await call("open_project", { path });
        await call("add_filter", { source: "Ranked", expression: "Peak > 200", name: "Strong" });
        const source = await shown(call);
        expect((await call("open_in_app", { ...source })).structured).toEqual({ file: join(dir, "sun-ai.clmnl"), opened: true });
        const link = /location\.replace\("(.*)"\)/.exec(pages[0]!)![1]!;
        const [, data, name] = /^http:\/\/app\.test\/#import=([^&]+)&name=(.*)$/.exec(link)!;
        expect(name).toBe("sun-ai");
        expect(gunzipSync(Buffer.from(data!, "base64url")).toString()).toBe(readFileSync(join(dir, "sun-ai.clmnl"), "utf8"));
    });

    test("Gives the file's path when the project can't be opened", async () =>
    {
        const path = example();
        const { call } = await connect({}, true, { open: async () => { throw new Error("no browser"); } });
        await call("open_project", { path });
        const source = await shown(call);
        expect((await call("open_in_app", { ...source })).structured).toMatchObject({ file: path, opened: false });
        // (Random text doesn't compress, so is too big for a link)
        expect(appLink("http://app.test/", "big", randomBytes(3_000_000).toString("base64"))).toBeNull();
    });

    test("Passes on news of a newer extension, to the AI and the view", async () =>
    {
        const update = { version: "9.0.0", download: "https://example.test/columnal.mcpb" };
        const { call } = await connect({}, true, { update: async () => update });
        expect((await call("open_project", { path: example() })).text).toContain("9.0.0");
        const source = await shown(call);
        const state = (await call("view_state", { ...source, since: "" })).structured!;
        expect(state["update"]).toEqual(update);
        expect((await call("view_state", { ...source, since: state["version"] })).structured).toEqual({ version: state["version"], update });
    });

    test("Says when a file needs a newer extension", async () =>
    {
        const path = join(dir, "new.clmnl");
        writeFileSync(path, readFileSync(EXAMPLE, "utf8").replace(/^VERSION \d+$/m, "VERSION 99"));
        const { call } = await connect();
        const reply = await call("open_project", { path });
        expect(reply.isError).toBe(true);
        expect(reply.text).toContain("Install a newer extension");
    });

    test("Refuses the view's requests to an app without views", async () =>
    {
        const path = example();
        const { call } = await connect({ allowData: false }, false);
        await call("open_project", { path });
        expect((await call("view_rows", { path, savePath: path, table: "Ranked", firstRow: 0 })).isError).toBe(true);
        expect((await call("show_project")).text).toContain("can't show");
    });
});

// The project which show_project tells the view to show
async function shown(call: (name: string) => Promise<Reply>): Promise<{ path: string, savePath: string }>
{
    const { path, savePath } = (await call("show_project")).structured as { path: string, savePath: string };
    return { path, savePath };
}
