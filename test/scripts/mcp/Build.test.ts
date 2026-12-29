// The built MCP server (scripts/mcp/build.ts and main.ts), run as an AI app runs it.
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const built = join(root, "dist-mcp/columnal-mcp.mjs");
const dir = mkdtempSync(join(tmpdir(), "columnal-mcp-build-"));

beforeAll(() =>
{
    execFileSync(process.execPath, ["--import", "tsx", "scripts/mcp/build.ts"], { cwd: root, stdio: "pipe" });
}, 180_000);

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("The built MCP server", () =>
{
    test("serves the file it is given over stdio, with the view built in", async () =>
    {
        const file = join(dir, "sun.clmnl");
        copyFileSync(join(root, "resources/examples/sunspots.clmnl"), file);
        const client = new Client({ name: "test", version: "1" });
        await client.connect(new StdioClientTransport({ command: process.execPath, args: [built, "--no-data", "--no-update-check", file] }));
        try
        {
            const listed = await client.callTool({ name: "list_tables", arguments: {} });
            expect(JSON.stringify(listed.content)).toContain("Ranked");
            expect((await client.callTool({ name: "read_rows", arguments: { table: "Ranked" } })).isError).toBe(true);
            const view = (await client.readResource({ uri: "ui://columnal/project.html" })).contents[0] as { text: string };
            expect(view.text).not.toContain("/*APP_STYLE*/");
            expect(view.text).not.toContain("/*VIEW_SCRIPT*/");
            expect(view.text).toContain("stf-text-space");
        }
        finally
        {
            await client.close();
        }
    });

    test("says how to use it, given an unknown option or two files", () =>
    {
        for (const args of [["--nonsense"], ["a.clmnl", "b.clmnl"]])
        {
            const result = spawnSync(process.execPath, [built, ...args], { encoding: "utf8" });
            expect(result.status).toBe(2);
            expect(result.stderr).toContain("Usage: columnal-mcp");
        }
    });
});
