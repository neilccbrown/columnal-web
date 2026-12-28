// Renaming, from a Calculate, a column which it passes on (not possible in Java).
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { FunctionList } from "../../../src/engine/functions/transformations/function/FunctionList.js";
import { ColumnId } from "../../../src/engine/identifiers/id/ColumnId.js";
import { HashMap } from "../../../src/engine/java/HashMap.js";
import { Aggregate } from "../../../src/engine/transformations/transformations/Aggregate.js";
import { Calculate } from "../../../src/engine/transformations/transformations/Calculate.js";
import { Sort } from "../../../src/engine/transformations/transformations/Sort.js";
import { TFunctionUtil } from "../../engine/tests-functions/fixtures/functions/TFunctionUtil.js";
import { settled } from "../base/settled.js";
import { engineHost, type RenderedApp } from "../fixtures/app.js";
import { at, closeStarted, start, table, tableId } from "./fixtures.js";
import { Pair } from "../../../src/engine/utility-adt/utility/adt/Pair.js";

afterEach(closeStarted);

const columns = (a: RenderedApp, id: string): string[] => table(a, id).getData().getColumns().map(c => c.getName().getRaw()).sort();

// T (data: A, B) <- S (sort by A) <- C (D = A * 2) <- C2 (E = A + D)
function startChain(): Promise<RenderedApp>
{
    return start(mgr =>
    {
        const parse = (src: string) => TFunctionUtil.parseExpression(src, mgr.getTypeManager(), FunctionList.getFunctionLookup(mgr.getUnitManager()));
        mgr.record(new Sort(mgr, at("S", 8, 1), tableId("T"), [new Pair(new ColumnId("A"), Sort.Direction.ASCENDING)]));
        mgr.record(new Calculate(mgr, at("C", 8, 5), tableId("S"), new HashMap([[new ColumnId("D"), parse("column\\\\A * 2")]])));
        mgr.record(new Calculate(mgr, at("C2", 8, 10), tableId("C"), new HashMap([[new ColumnId("E"), parse("column\\\\A + column\\\\D")]])));
    });
}

test("renaming a passed-on column renames it where it starts, and in all after it", async () =>
{
    const a = await startChain();
    const client = a.mainWindow()!.engine.client;
    expect(await client.request("checkColumnRename", "C", "A", "Z", "@entire")).toBeNull();
    const header = await vi.waitUntil(() => [...document.querySelectorAll<HTMLElement>('[data-table="C"] .column-name')].find(e => e.textContent.trim() === "A"));
    await userEvent.click(header);
    const name = await vi.waitUntil(() => document.querySelector<HTMLInputElement>(".column-name-text-field"), { timeout: 5000 });
    await userEvent.fill(name, "Z");
    await userEvent.click(document.querySelector(".ok-button")!);
    await vi.waitUntil(() => document.querySelector(".alert-message")?.textContent.includes("rename column A back in table T and all further uses"), { timeout: 5000 });
    await userEvent.click([...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Yes")!);
    await vi.waitUntil(() => engineHost(a).tableManager.getSingleTableOrNull(tableId("C2")) !== null && columns(a, "T").join() === "B,Z", { timeout: 5000 });
    await vi.waitUntil(() => columns(a, "C2").join() === "B,D,E,Z", { timeout: 5000 });
    expect(columns(a, "S")).toEqual(["B", "Z"]);
    expect(columns(a, "C")).toEqual(["B", "D", "Z"]);
    expect(table(a, "C2").getData().getColumn(new ColumnId("E")).getType().getCollapsed(0)).toBeDefined();
});

test("a name already used further on is refused, and nothing changes", async () =>
{
    const a = await startChain();
    const alert = await a.mainWindow()!.engine.client.request("renameColumnThrough", "C", "A", "E");
    expect(alert?.message).toBe("Table C2 already has a column named E.  Nothing was renamed.");
    expect(columns(a, "T")).toEqual(["A", "B"]);
});

test("renaming a Calculate's own column renames it in later tables", async () =>
{
    const a = await startChain();
    const client = a.mainWindow()!.engine.client;
    expect(await client.request("setCalculateColumn", "C", "D", "Twice", "column\\\\A * 2", "UNNEEDED")).toBeNull();
    await vi.waitUntil(() => engineHost(a).tableManager.getSingleTableOrNull(tableId("C2")) !== null && columns(a, "C2").join() === "A,B,E,Twice", { timeout: 5000 });
    expect(columns(a, "C")).toEqual(["A", "B", "Twice"]);
    expect(table(a, "C2").getData().getColumn(new ColumnId("E")).getType().getCollapsed(0)).toBeDefined();
});

test("if later tables can't use the new name, the column is still renamed, with a warning", async () =>
{
    const a = await startChain();
    const alert = await a.mainWindow()!.engine.client.request("setCalculateColumn", "C", "D", "E", "column\\\\A * 2", "UNNEEDED");
    expect(alert?.message).toBe("Later tables weren't changed to use the new name.  Table C2 already has a column named E.");
    await vi.waitUntil(() => columns(a, "C").join() === "A,B,E", { timeout: 5000 });
});

test("renaming an Aggregate's own column renames it in later tables", async () =>
{
    const a = await start(mgr =>
    {
        const parse = (src: string) => TFunctionUtil.parseExpression(src, mgr.getTypeManager(), FunctionList.getFunctionLookup(mgr.getUnitManager()));
        mgr.record(new Aggregate(mgr, at("G", 8, 1), tableId("T"), [new Pair(new ColumnId("Total"), parse("@call function\\\\number\\sum(column\\\\A)"))], [new ColumnId("B")]));
        mgr.record(new Calculate(mgr, at("C", 8, 8), tableId("G"), new HashMap([[new ColumnId("D"), parse("column\\\\Total * 2")]])));
    });
    expect(await a.mainWindow()!.engine.client.request("setAggregateColumn", "G", "Total", "Sum", "@call function\\\\number\\sum(column\\\\A)", ["B"], "UNNEEDED")).toBeNull();
    await vi.waitUntil(() => engineHost(a).tableManager.getSingleTableOrNull(tableId("C")) !== null && columns(a, "C").join() === "B,D,Sum", { timeout: 5000 });
    expect(table(a, "C").getData().getColumn(new ColumnId("D")).getType().getCollapsed(0)).toBeDefined();
});

test("renaming a column which no later table uses replaces it", async () =>
{
    const a = await startChain();
    expect(await a.mainWindow()!.engine.client.request("setCalculateColumn", "C2", "E", "Sum", "column\\\\A", "UNNEEDED")).toBeNull();
    await vi.waitUntil(() => engineHost(a).tableManager.getSingleTableOrNull(tableId("C2")) !== null && columns(a, "C2").join() === "A,B,D,Sum", { timeout: 5000 });
});

test("renaming a data table's column keeps it hidden where it was, but not another table's column of that name", async () =>
{
    const a = await startChain();
    const client = a.mainWindow()!.engine.client;
    // (G calculates its own column A, which isn't the one renamed)
    const mgr = engineHost(a).tableManager;
    mgr.record(new Aggregate(mgr, at("G", 20, 1), tableId("T"), [new Pair(new ColumnId("A"), TFunctionUtil.parseExpression("@call function\\\\number\\sum(column\\\\A)", mgr.getTypeManager(), FunctionList.getFunctionLookup(mgr.getUnitManager())))], [new ColumnId("B")]));
    const info = (id: string) => a.mainWindow()!.grid()!.displays().find(d => d.info.id === id)!.info;
    await vi.waitUntil(() => a.mainWindow()!.grid()!.displays().some(d => d.info.id === "G"), { timeout: 5000 });
    await client.request("setDisplay", "G", "CUSTOM", ["A"]);
    await client.request("setDisplay", "T", "CUSTOM", ["A"]);
    await client.request("setDisplay", "C", "CUSTOM", ["A"]);
    expect(await client.request("editColumn", "T", info("T").version, "A", { columnName: "Z", type: "Number", defaultValue: "0" })).toBeNull();
    await vi.waitUntil(() => columns(a, "C").join() === "B,D,Z", { timeout: 5000 });
    await vi.waitUntil(() => info("T").hiddenColumns.join() === "Z" && info("C").hiddenColumns.join() === "Z", { timeout: 5000 });
    expect(columns(a, "G")).toEqual(["A", "B"]);
    expect(info("G").hiddenColumns).toEqual(["A"]);
    // (The change saved before the app is closed)
    await settled();
});
