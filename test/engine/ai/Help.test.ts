// The examples which the AI is given (src/ai/help.ts), run by the engine.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { HELP_TOPICS, type HelpTopic } from "../../../src/ai/help.js";
import { AITools } from "../../../src/ai/tools.js";
import { EngineClient } from "../../../src/gui/engine/EngineClient.js";
import { InPageTransport } from "../../../src/gui/engine/transports.js";

let client: EngineClient;
let tools: AITools;

async function ok(name: string, input: unknown): Promise<unknown>
{
    const result = await tools.call(name, input);
    if (!result.ok)
        throw new Error(result.error);
    return result.value;
}

beforeAll(async () =>
{
    client = new EngineClient(new InPageTransport());
    tools = new AITools(client, { allowData: true });
    await ok("create_data_table", {
        name: "People",
        columns: [{ name: "Name", type: "Text" }, { name: "Score", type: "Number" }, { name: "Born", type: "Date" }, { name: "Age", type: "Optional(Number)" }],
        rows: [["Alice", "72", "2001-03-14", "Is(30)"]],
    });
});

afterAll(() => client.close());

const examples = Object.values(HELP_TOPICS as Readonly<Record<string, HelpTopic>>).flatMap(t => t.examples ?? []);

describe("AI help", () =>
{
    test.each(examples)("%s", async (expression, value) =>
    {
        await ok("add_calculate", { source: "People", name: "Result", columns: [{ name: "R", expression }] });
        const read = await ok("read_rows", { table: "Result" }) as { columns: string[], rows: string[][] };
        await ok("delete_table", { table: "Result" });
        const got = read.rows[0]![read.columns.indexOf("R")]!;
        // (Text is read without quotes)
        expect(got).toBe(value.startsWith("\"") ? value.slice(1, -1) : value);
    });

    test.each([["ALL_ROWS", "Score >= 0"], ["ANY_ROW", "Score > 50"], ["NO_ROWS", "Name = \"\""], ["STANDALONE", "sum(People#Score) > 0"]])("Check %s", async (type, expression) =>
    {
        expect(HELP_TOPICS.checks.text).toContain(expression);
        expect(await ok("add_check", { source: "People", type, expression })).toMatchObject({ checkResult: "OK" });
    });
});
