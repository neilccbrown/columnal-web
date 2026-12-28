// The MCP view's graph of tables (scripts/mcp/view/graph.ts).
import { expect, test } from "vitest";
import { layoutGraph, type GraphTable } from "../../../scripts/mcp/view/graph.js";

const tables = (...list: [string, ...string[]][]): GraphTable[] => list.map(([id, ...sources]) => ({ id, sources }));
const rows = (t: GraphTable[]): string[] => layoutGraph(t).rows.map(r => `${r.id}:${r.lane}`);

test("Keeps a chain in one column, sources first", () =>
{
    expect(rows(tables(["C", "B"], ["B", "A"], ["A"]))).toEqual(["A:0", "B:0", "C:0"]);
});

test("Branches to another column, and joins back", () =>
{
    const graph = tables(["A"], ["B", "A"], ["C", "A"], ["D", "B", "C"]);
    expect(rows(graph)).toEqual(["A:0", "B:1", "C:0", "D:0"]);
    expect(layoutGraph(graph).lanes).toBe(2);
    expect(layoutGraph(graph).edges).toHaveLength(4);
});

test("Never puts a table on another's line", () =>
{
    // A feeds C past B, which is unconnected:
    const graph = layoutGraph(tables(["A"], ["X"], ["B", "X"], ["C", "A", "B"]));
    const lane = new Map(graph.rows.map((r, i) => [r.id, { lane: r.lane, row: i }]));
    for (const edge of graph.edges)
    {
        const from = lane.get(edge.from)!;
        const between = graph.rows.slice(from.row + 1, lane.get(edge.to)!.row);
        expect(between.filter(r => r.lane === from.lane), `${edge.from} to ${edge.to}`).toEqual([]);
    }
});

test("Does not start a branch under an unrelated table", () =>
{
    // S's branch to F, listed after the join J, must not sit in J's column:
    expect(rows(tables(["M"], ["S"], ["R", "S"], ["J", "R", "M"], ["F", "S"], ["C", "S"])))
        .toEqual(["M:0", "S:1", "R:2", "J:0", "F:2", "C:1"]);
});

test("Ignores missing sources and copes with cycles", () =>
{
    expect(rows(tables(["A", "Gone"]))).toEqual(["A:0"]);
    const cycle = layoutGraph(tables(["A", "B"], ["B", "A"]));
    expect(cycle.rows).toHaveLength(2);
    expect(cycle.edges).toHaveLength(1);
});
