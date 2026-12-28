// The GUI–engine messages (src/gui/engine): requests, replies and events, through both transports.
import { afterEach, describe, expect, it, vi } from "vitest";
import { CellPosition } from "../../../src/engine/data/data/CellPosition.js";
import { Table } from "../../../src/engine/data/data/Table.js";
import { TableId } from "../../../src/engine/identifiers/id/TableId.js";
import { RTransformation } from "../../../src/engine/transformations/transformations/RTransformation.js";
import { EngineClient, EngineRequestError } from "../../../src/gui/engine/EngineClient.js";
import type { EngineEvent, EngineMethod, TableInfo } from "../../../src/gui/engine/protocol.js";
import { InPageTransport, WorkerTransport, type EngineTransport } from "../../../src/gui/engine/transports.js";
import { savedFile } from "../fixtures/app.js";
import { GRID_FIXTURE } from "../fixtures/gridFixture.js";

let client: EngineClient | null = null;

function start(transport: EngineTransport): { client: EngineClient, tables: () => readonly TableInfo[] }
{
    const c = new EngineClient(transport);
    client = c;
    let tables: readonly TableInfo[] = [];
    c.listen((e: EngineEvent) =>
    {
        if (e.kind === "tables")
            tables = e.tables;
    });
    return { client: c, tables: () => tables };
}

afterEach(() =>
{
    client?.close();
    client = null;
});

function table(tables: readonly TableInfo[], id: string): TableInfo
{
    const t = tables.find(t => t.id === id);
    expect(t, "table " + id).toBeDefined();
    return t!;
}

describe("in the page", () =>
{
    it("loads, describes the tables, and gives their rows", async () =>
    {
        const transport = new InPageTransport();
        const { client, tables } = start(transport);
        expect(await client.request("load", GRID_FIXTURE)).toEqual({ errors: [], columnWidths: [] });
        await client.whenIdle();

        const t = table(tables(), "T");
        expect(t).toMatchObject({ kind: "data", column: 1, row: 1, columnNames: ["N", "Name"], columnEditable: [true, true], columnNumber: [true, false],
            columnStyles: [["stf-cell-number"], ["stf-cell-text"]], error: null });
        const c = table(tables(), "C");
        expect(c).toMatchObject({ kind: "transformation", column: 4, row: 1, columnNames: ["N", "Name", "Double"] });

        expect(await client.request("length", c.id, c.version)).toBe(3);
        const rows = await client.request("rows", c.id, c.version, 0, 3);
        expect(rows?.map(r => r[2]!.text)).toEqual(["2", "5", "-6"]);
        expect(rows?.[0]![1]).toEqual({ kind: "value", text: "a", plain: true });

        // Tests can read the engine's objects directly:
        expect(transport.host.tableManager.getAllTables().map(t => t.getId().getRaw()).sort()).toEqual(["C", "T"]);
    });

    it("saves what it loaded", async () =>
    {
        const { client } = start(new InPageTransport());
        await client.request("load", GRID_FIXTURE);
        const saved = await client.request("save", ["COLUMNWIDTH 3 150"]);
        expect(saved).toContain("CALCULATE Double @EXPRESSION");
        expect(saved).toContain("POSITION 4 1");
        // With the display details, which loading gives back:
        expect(saved).toContain("COLUMNWIDTH 3 150");
        expect((await client.request("load", saved)).columnWidths).toEqual([[3, 150]]);
    });

    it("says when something to save changed", async () =>
    {
        const { client, tables } = start(new InPageTransport());
        let modified = 0;
        client.listen(e =>
        {
            if (e.kind === "modified")
                modified += 1;
        });
        await client.request("load", GRID_FIXTURE);
        await client.whenIdle();
        // Loading adds tables, which is one event:
        expect(modified).toBe(1);
        const t = table(tables(), "T");
        await client.request("setPosition", t.id, t.column, t.row);
        await client.whenIdle();
        // Not moved: nothing changed
        expect(modified).toBe(1);
        await client.request("setPosition", t.id, t.column, t.row + 1);
        await client.whenIdle();
        expect(modified).toBe(2);
        await client.request("edit", t.id, t.version, 0, 0, "7");
        await client.whenIdle();
        expect(modified).toBe(3);
    });

    it("answers nothing for a replaced table, and skips old rows requests", async () =>
    {
        const { client, tables } = start(new InPageTransport());
        await client.request("load", GRID_FIXTURE);
        await client.whenIdle();
        const t = table(tables(), "T");
        expect(await client.request("length", t.id, t.version + 1000)).toBeNull();
        // Only the newest two requests for a table are done:
        const answers = await Promise.all([0, 1, 2].map(r => client.request("rows", t.id, t.version, r, r + 1)));
        expect(answers.map(a => a?.[0]![0]!.text ?? null)).toEqual([null, "2.5", "-3"]);
    });

    it("reports load errors and failed requests", async () =>
    {
        const { client } = start(new InPageTransport());
        await expect(client.request("load", "not a Columnal file")).rejects.toBeInstanceOf(EngineRequestError);
        await expect(client.request("receive" as EngineMethod as "idle")).rejects.toThrow("Unknown engine request: receive");
    });
});

describe("in the worker", () =>
{
    it("loads and gives rows", async () =>
    {
        const { client, tables } = start(new WorkerTransport());
        expect(await client.request("load", GRID_FIXTURE)).toEqual({ errors: [], columnWidths: [] });
        await client.whenIdle();
        const c = table(tables(), "C");
        const rows = await client.request("rows", c.id, c.version, 0, 3);
        expect(rows?.map(r => r[2]!.text)).toEqual(["2", "5", "-6"]);
    });

    it("runs R in webR, from the worker, and then gives R's result", async () =>
    {
        const { client, tables } = start(new WorkerTransport());
        const project = savedFile(mgr => mgr.record(new RTransformation(mgr, new Table.InitialLoadDetails(new TableId("R"), null, CellPosition.ORIGIN.offsetByRowCols(1, 1), null), [], [], "c(6, 8)")));
        expect(await client.request("load", project)).toEqual({ errors: [], columnWidths: [] });
        await vi.waitUntil(() => tables().some(t => t.id === "R" && !t.rRunning), { timeout: 120_000, interval: 100 });
        const r = table(tables(), "R");
        expect(r).toMatchObject({ error: null, columnNames: ["Result"], canReevaluate: true });
        const rows = await client.request("rows", r.id, r.version, 0, 2);
        expect(rows?.map(row => row[0]!.text)).toEqual(["6", "8"]);
    }, 120_000);

    it("imports an HTML file, which the page parses (the worker has no DOM)", async () =>
    {
        const { client, tables } = start(new WorkerTransport());
        const events: EngineEvent[] = [];
        client.listen(e =>
        {
            if (e.kind === "importDialog" || e.kind === "importChoices")
                events.push(e);
        });
        expect(await client.request("load", GRID_FIXTURE)).toEqual({ errors: [], columnWidths: [] });
        const html = "<table><tr><th>X</th></tr><tr><td>1</td></tr><tr><td>2</td></tr></table>";
        await client.request("importFile", "t.html", new TextEncoder().encode(html), null, null, 20, 1);
        await expect.poll(() => events.length).toBe(1);
        const ask = events[0]!;
        if (ask.kind !== "importDialog" || ask.dialog.kind !== "pickHTMLTable")
            throw new Error("Expected the HTML table picker: " + JSON.stringify(ask));
        expect(new TextDecoder().decode(ask.dialog.bytes)).toBe(html);
        // (As PickHTMLTableDialog would, having read the table)
        await client.request("htmlTablePicked", ask.request, { vals: [["X"], ["1"], ["2"]], columnNames: ["X"] });
        await expect.poll(() => events.length).toBe(2);
        const choices = events[1]!;
        if (choices.kind !== "importChoices")
            throw new Error("Expected the import dialog");
        const source = await client.request("importSource", choices.session);
        expect(source.kind).toBe("table");
        const trim = source.kind === "table" ? source.trim! : { top: 0, bottom: 0, left: 0, right: 0 };
        const dest = await client.request("importDest", choices.session, trim);
        expect(dest.kind === "table" ? dest.rows.map(r => r[0]!.text) : null).toEqual(["1", "2"]);
        await client.request("importClose", choices.session, true);
        await client.whenIdle();
        await expect.poll(() => tables().map(t => t.id).filter(id => id !== "T" && id !== "C").length).toBe(1);
    });
});
