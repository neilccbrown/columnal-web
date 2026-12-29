// The MCP server's check for a newer extension (scripts/mcp/updates.ts).
import { expect, test } from "vitest";
import { updateCheck } from "../../../scripts/mcp/updates.js";

const site = (body: string, status: number = 200, asked: string[] = []): typeof fetch => async url =>
{
    asked.push(String(url));
    return new Response(body, { status });
};

test("Says of a newer release, and where to get it", async () =>
{
    const asked: string[] = [];
    expect(await updateCheck("https://app.test/", "0.1.9", site('{"version":"0.1.10"}', 200, asked))()).toEqual({
        version: "0.1.10",
        download: "https://github.com/neilccbrown/columnal-web/releases/download/extension-v0.1.10/columnal.mcpb",
    });
    expect(asked).toEqual(["https://app.test/extension.json"]);
});

test("Says nothing of the same or an older one, or if it can't tell", async () =>
{
    for (const fetcher of [
        site('{"version":"0.2.0"}'),
        site('{"version":"0.1.9"}'),
        site('{"version":"1.0.0/../evil"}'),
        site("{}"),
        site("not JSON"),
        site('{"version":"9.0.0"}', 404),
        async () => { throw new Error("offline"); },
    ])
        expect(await updateCheck("https://app.test/", "0.2.0", fetcher)()).toBeNull();
});

test("Asks at most once a day", async () =>
{
    const asked: string[] = [];
    let time = 0;
    const check = updateCheck("https://app.test/", "0.1.0", site('{"version":"0.1.0"}', 200, asked), () => time);
    await check();
    time += 60_000;
    await check();
    expect(asked).toHaveLength(1);
    time += 24 * 60 * 60 * 1000;
    await check();
    expect(asked).toHaveLength(2);
});
