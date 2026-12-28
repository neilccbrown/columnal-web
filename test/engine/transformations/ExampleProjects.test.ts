// The example projects offered on the initial window (resources/examples/) load without error and
// give the results their descriptions promise.
import { describe, expect, test } from "vitest";
import sunspots from "../../../resources/examples/sunspots.clmnl?raw";
import { Table } from "../../../src/engine/data/data/Table.js";
import type { TableManager } from "../../../src/engine/data/data/TableManager.js";
import { TableId } from "../../../src/engine/identifiers/id/TableId.js";
import { DummyManager } from "../tests-functions/fixtures/DummyManager.js";
import { TTableUtil } from "../tests-tables/fixtures/TTableUtil.js";

function load(src: string): TableManager
{
    const mgr = new DummyManager();
    mgr.loadAll(src, _w => {});
    return mgr;
}

function rows(mgr: TableManager, table: string): string[][]
{
    const t: Table = mgr.getSingleTableOrThrow(new TableId(table));
    return [...TTableUtil.streamFlattened(t.getData())].map(r => r.getSecond().map(v => String(v)));
}

describe("Sunspot cycles example", () =>
{
    test("Loads, and the saved file loads again", () =>
    {
        const mgr = load(sunspots);
        expect(mgr.getAllTables().length).toBe(9);
        // (The saved file has the same tables)
        expect(load(TTableUtil.save(mgr)).getAllTables().length).toBe(9);
    });

    test("Ranks the 25 cycles by peak, cycle 19 first", () =>
    {
        const mgr = load(sunspots);
        const ranked = rows(mgr, "Ranked");
        expect(ranked.length).toBe(25);
        // Columns: Cycle, Peak, Years
        expect(ranked[0]!.slice(0, 2)).toEqual(["19", "268.8"]);
        expect(ranked[24]!.slice(0, 2)).toEqual(["6", "76.4"]);
        // Descending:
        const peaks = ranked.map(r => Number(r[1]));
        expect(peaks).toEqual([...peaks].sort((a, b) => b - a));
    });

    test("The check passes and every year before cycle 1 is left out", () =>
    {
        const mgr = load(sunspots);
        expect(rows(mgr, "Years in cycle")).toEqual([["true"]]);
        expect(rows(mgr, "Yearly").length).toBe(277);
        expect(rows(mgr, "Numbered").length).toBe(277);
        expect(rows(mgr, "InCycle").length).toBe(271);
        expect(rows(mgr, "Joined").length).toBe(271);
    });
});
