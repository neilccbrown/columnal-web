// The AI tools (src/ai/) against the engine itself, over the in-page transport.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import sunspots from "../../../resources/examples/sunspots.clmnl?raw";
import { AITools } from "../../../src/ai/tools.js";
import { EngineClient } from "../../../src/gui/engine/EngineClient.js";
import { InPageTransport } from "../../../src/gui/engine/transports.js";

let client: EngineClient;
let tools: AITools;

beforeEach(() =>
{
    client = new EngineClient(new InPageTransport());
    tools = new AITools(client, { allowData: true });
});

afterEach(() => client.close());

// The parts of the tools' results which the tests look at
interface Result
{
    readonly table: string;
    readonly columns: readonly string[];
    readonly rows: string[][];
    readonly rowCount?: number;
    readonly checkResult?: string;
    readonly error?: string;
    readonly definition: { readonly columns: readonly { readonly name: string, readonly expression: string }[] };
}

async function ok<T = Result>(name: string, input: unknown): Promise<T>
{
    const result = await tools.call(name, input);
    if (!result.ok)
        throw new Error(result.error);
    return result.value as T;
}

async function error(name: string, input: unknown): Promise<string>
{
    const result = await tools.call(name, input);
    expect(result.ok, JSON.stringify(result)).toBe(false);
    return result.ok ? "" : result.error;
}

const tableNames = async (): Promise<string[]> => (await client.request("tableList")).map(t => t.id).sort();

const values = async (table: string): Promise<string[][]> => (await ok("read_rows", { table })).rows;

async function makeSales(): Promise<void>
{
    await ok("create_data_table", {
        name: "Sales",
        columns: [{ name: "Region", type: "Text" }, { name: "Price", type: "Number" }, { name: "Quantity", type: "Number" }],
        rows: [["North", "2", "10"], ["South", "3", "1"], ["North", "5", "4"]],
    });
}

describe("AI tools", () =>
{
    test("Makes a data table and reads it", async () =>
    {
        await makeSales();
        expect(await values("Sales")).toEqual([["North", "2", "10"], ["South", "3", "1"], ["North", "5", "4"]]);
    });

    test("Rejects a bad value, leaving no table", async () =>
    {
        expect(await error("create_data_table", { name: "T", columns: [{ name: "N", type: "Number" }], rows: [["abc"]] })).toContain("abc");
        expect(await tableNames()).toEqual([]);
    });

    test("Makes a data table of any type", async () =>
    {
        await client.request("setTypeInfo", { units: "", types: "@TYPE Colour @tagged (Red|Other(Text))\n" });
        const columns = [
            ["Length", "Number{m}", "5"], ["Born", "Date", "2001-03-14"], ["Month", "DateYM", "2020-01"], ["At", "Time", "14:30:00"],
            ["When", "DateTime", "2020-01-31 14:30:00"], ["Age", "Optional(Number)", "Is(30)"], ["Nick", "Optional(Text)", "Is(\"Al\")"],
            ["Gone", "Optional(Date)", "None"], ["List", "[Optional(Number)]", "[Is(1), None]"], ["Point", "(x: Number, y: Text)", "(x: 1, y: \"a\")"],
            ["Colour", "Colour", "Other(\"mauve\")"], ["Name", "Text", "Is(3)"],
        ] as const;
        const made = await ok<{ columns: { name: string, type: string }[] }>("create_data_table", {
            name: "All", columns: columns.map(([name, type]) => ({ name, type })), rows: [columns.map(c => c[2])],
        });
        // (Tagged types are shown with their tags, e.g. Optional(Number) <None | Is:Number>)
        expect(made.columns.map(c => c.type.replace(/ <[^>]*>/g, ""))).toEqual(columns.map(c => c[1]));
        expect(await values("All")).toEqual([columns.map(c => c[2])]);
        // And it loads again:
        await client.request("load", await client.request("save", []));
        expect(await values("All")).toEqual([columns.map(c => c[2])]);
        expect(await ok<string>("get_help", { topic: "types" })).toContain("@TYPE Colour");
    });

    test("Rejects unknown types and values of the wrong type, leaving no table", async () =>
    {
        for (const type of ["Nope", "Number{zog}", "Optional", "Optional(", ""])
            expect(await error("create_data_table", { name: "T", columns: [{ name: "N", type }], rows: [] })).toContain("not a type");
        for (const [type, value] of [["Optional(Number)", "3"], ["Date", "2020-13-01"], ["[Number]", "[a]"]])
            expect(await error("create_data_table", { name: "T", columns: [{ name: "N", type }], rows: [[value]] })).toContain("not a valid");
        expect(await tableNames()).toEqual([]);
    });

    test("Declares types, and uses them", async () =>
    {
        await ok("add_type", { name: "Colour", tags: [{ name: "Red" }, { name: "Other", type: "Text" }] });
        await ok("create_data_table", { name: "Paint", columns: [{ name: "C", type: "Colour" }], rows: [["Red"], ["Other(\"mauve\")"]] });
        // A second type, which uses the first, leaves the table as it was:
        await ok("add_type", { name: "Pair", typeVariables: ["t"], tags: [{ name: "Pair", type: "(a: t, c: Colour)" }] });
        await ok("add_calculate", { source: "Paint", name: "Named", columns: [{ name: "N", expression: "@match C @case Colour\\Red @then \"red\" @case Other(x) @then x @endmatch" }] });
        expect((await ok("read_rows", { table: "Named" })).rows.map(r => r[1])).toEqual(["red", "mauve"]);
        await client.request("load", await client.request("save", []));
        expect(await values("Paint")).toEqual([["Red"], ["Other(\"mauve\")"]]);
        expect(await ok<string>("get_help", { topic: "types" })).toContain("@TYPE Pair");
    });

    test("Declares units, and uses them", async () =>
    {
        await ok("add_unit", { name: "apple", description: "Apples" });
        await ok("add_unit", { name: "crate", of: "apple", scale: "40" });
        await ok("add_unit", { name: "apples", aliasFor: "apple" });
        await ok("create_data_table", { name: "Stock", columns: [{ name: "N", type: "Number{crate}" }], rows: [["2"]] });
        await ok("add_calculate", { source: "Stock", name: "Loose", columns: [{ name: "A", expression: "convert unit(unit{apples}, N)" }] });
        expect((await ok("read_rows", { table: "Loose" })).rows[0]).toContain("80");
        await client.request("load", await client.request("save", []));
        expect(await values("Stock")).toEqual([["2"]]);
    });

    test("Rejects bad declarations, declaring nothing", async () =>
    {
        await ok("add_type", { name: "Colour", tags: [{ name: "Red" }] });
        await ok("add_unit", { name: "apple" });
        const before = await client.request("typeInfo");
        for (const [name, tags] of [["Colour", [{ name: "A" }]], ["Number", [{ name: "A" }]], ["Optional", [{ name: "A" }]], ["T", []],
            ["T", [{ name: "A" }, { name: "A" }]], ["T", [{ name: "1" }]], ["T", [{ name: "A", type: "Nope" }]], ["T", [{ name: "A", type: "[" }]], ["1", [{ name: "A" }]]])
            await error("add_type", { name, tags });
        for (const unit of [{ name: "apple" }, { name: "m" }, { name: "1" }, { name: "x", aliasFor: "nope" }, { name: "x", of: "nope" },
            { name: "x", scale: "2" }, { name: "x", of: "m", scale: "two" }, { name: "x", aliasFor: "m", of: "m" }])
            await error("add_unit", unit);
        expect(await client.request("typeInfo")).toEqual(before);
    });

    test("Rejects days which the month doesn't have", async () =>
    {
        for (const [type, value] of [["Date", "2020-02-30"], ["Date", "2021-02-29"], ["Date", "31/04/2020"], ["Date", "31/02/2020"], ["Date", "Feb 30 2020"], ["DateTime", "2020-02-30 10:15:00"], ["DateTimeZoned", "2020-02-30 10:15:00 UTC"]])
            expect(await error("create_data_table", { name: "T", columns: [{ name: "D", type }], rows: [[value]] })).toContain("not a valid");
        await ok("create_data_table", { name: "T", columns: [{ name: "D", type: "Date" }], rows: [["2020-02-29"]] });
        expect(await error("add_filter", { source: "T", expression: "D = date{2021-02-29}" })).toContain("expression");
        expect(await error("add_calculate", { source: "T", columns: [{ name: "E", expression: "date{Apr 31 2020}" }] })).toContain("expression");
    });

    test("Adds each kind of transformation", async () =>
    {
        await makeSales();
        await ok("add_calculate", { source: "Sales", name: "Totals", columns: [{ name: "Total", expression: "Price * Quantity" }, { name: "Big", expression: "@if (Price * Quantity) > 10 @then true @else false @endif" }] });
        // (The calculated columns are in the engine's order, not necessarily that given)
        const totals = await ok("read_rows", { table: "Totals" });
        const column = (name: string): string[] => totals.rows.map(r => r[totals.columns.indexOf(name)]!);
        expect(column("Total")).toEqual(["20", "3", "20"]);
        expect(column("Big")).toEqual(["true", "false", "true"]);
        await ok("add_filter", { source: "Sales", name: "North only", expression: "Region = \"North\"" });
        expect((await values("North only")).length).toBe(2);
        await ok("add_sort", { source: "Sales", name: "Sorted", by: [{ column: "Price", direction: "DESCENDING" }] });
        expect((await values("Sorted"))[0]![1]).toBe("5");
        await ok("add_aggregate", { source: "Totals", name: "By region", splitBy: ["Region"], columns: [{ name: "Revenue", expression: "sum(Total)" }, { name: "Orders", expression: "group count" }] });
        expect(await values("By region")).toEqual([["North", "40", "2"], ["South", "3", "1"]]);
        await ok("add_join", { primary: "Sales", secondary: "By region", name: "Joined", keepUnmatched: false, on: [{ primaryColumn: "Region", secondaryColumn: "Region" }] });
        expect((await values("Joined")).length).toBe(3);
        await ok("add_concatenate", { sources: ["North only", "Sales"], name: "Both" });
        expect((await values("Both")).length).toBe(5);
        await ok("add_hide_columns", { source: "Sales", name: "No price", hidden: ["Price"] });
        expect((await values("No price"))[0]).toEqual(["North", "10"]);
        const check = await ok("add_check", { source: "Sales", type: "ALL_ROWS", expression: "Price > 2" });
        expect(check.checkResult).toBe("Fail");
    });

    test("Reports expression errors without changing anything", async () =>
    {
        await makeSales();
        for (const expression of ["Pricey > 2", "Price + \"a\" > 2", "Price >", "Price"])
            expect(await error("add_filter", { source: "Sales", expression })).toContain("expression");
        expect(await error("add_calculate", { source: "Sales", columns: [{ name: "A", expression: "Price" }, { name: "B", expression: "nonsense(" }] })).toContain("nonsense");
        expect(await tableNames()).toEqual(["Sales"]);
    });

    test("Changes and deletes tables", async () =>
    {
        await makeSales();
        await ok("add_filter", { source: "Sales", name: "Cheap", expression: "Price < 3" });
        const changed = await ok("set_expression", { table: "Cheap", expression: "Price < 4" });
        expect(changed.rowCount).toBe(2);
        await ok("rename_table", { table: "Cheap", newName: "Low price" });
        await ok("delete_table", { table: "Low price" });
        expect(await tableNames()).toEqual(["Sales"]);
    });

    test("Changes calculate, aggregate and check expressions", async () =>
    {
        await makeSales();
        await ok("add_calculate", { source: "Sales", name: "Totals", columns: [{ name: "Total", expression: "Price * Quantity" }] });
        await ok("set_expression", { table: "Totals", column: "Total", expression: "Price + Quantity" });
        await ok("set_expression", { table: "Totals", column: "Double", expression: "Price * 2" });
        const totals = (await ok<Result[]>("list_tables", {})).find(t => t.table === "Totals")!;
        expect(totals.definition.columns).toEqual(expect.arrayContaining([{ name: "Total", expression: "Price + Quantity" }, { name: "Double", expression: "Price * 2" }]));
        expect(totals.definition.columns.length).toBe(2);

        await ok("add_aggregate", { source: "Sales", name: "All", splitBy: [], columns: [{ name: "Sum", expression: "sum(Price)" }] });
        await ok("set_expression", { table: "All", column: "Sum", expression: "sum(Quantity)" });
        expect(await values("All")).toEqual([["15"]]);

        const check = await ok("add_check", { source: "Sales", type: "ANY_ROW", expression: "Price > 100" });
        expect(check.checkResult).toBe("Fail");
        const changed = await ok("set_expression", { table: check.table, expression: "Price > 4" });
        expect(changed.checkResult).toBe("OK");
        expect(await error("set_expression", { table: changed.table, expression: "Price" })).toContain("Boolean");
    });

    test("Saves what it made, which loads again", async () =>
    {
        await makeSales();
        await ok("add_filter", { source: "Sales", name: "Cheap", expression: "Price < 3" });
        const saved = await client.request("save", []);
        await client.request("load", saved);
        expect(await tableNames()).toEqual(["Cheap", "Sales"]);
        expect((await values("Cheap")).length).toBe(1);
    });

    test("Describes an existing project with expressions as typed", async () =>
    {
        await client.request("load", sunspots);
        const tables = await ok<Result[]>("list_tables", {});
        expect(tables.length).toBe(9);
        const text = JSON.stringify(tables);
        expect(text).not.toContain("@call");
        expect(text).toContain("maximum(Mean)");
        expect(tables.filter(t => t.error !== undefined)).toEqual([]);
    });

    test("Finds functions", async () =>
    {
        const found = await ok<{ name: string }[]>("search_functions", { query: "round decimal" });
        expect(found.map(f => f.name)).toContain("round decimal");
    });

    test("Keeps data private unless allowed", async () =>
    {
        await makeSales();
        const result = await new AITools(client, { allowData: false }).call("read_rows", { table: "Sales" });
        expect(result.ok).toBe(false);
    });

    test("Rejects input which doesn't fit the schema", async () =>
    {
        expect(await error("add_sort", { source: "Sales" })).toContain("input.by is missing");
        expect(await error("list_tables", { extra: 1 })).toContain("not an input");
        expect(await error("no_such_tool", {})).toContain("no tool");
    });
});
