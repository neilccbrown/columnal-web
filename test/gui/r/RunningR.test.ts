// Not a port: running R in the app (Phase 12 step 2).  Java waited for R while making an R
// transformation; here the transformation says R is running, the engine runs R in webR, and then
// re-evaluates it (see RExecution).
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { TableManager } from "../../../src/engine/data/data/TableManager.js";
import { RTransformation } from "../../../src/engine/transformations/transformations/RTransformation.js";
import { engineHost, type RenderedApp } from "../fixtures/app.js";
import { at, closeStarted, settled, start, table, tableId } from "../transformations/fixtures.js";

// webR starts, and installs tibble, the first time:
const R_TIMEOUT = 120_000;

// (Closing waits for the project's last save, which waits for the engine, which can still be starting or
// running R: on CI's macOS machines that took more than the 30 s a hook has)
afterEach(closeStarted, R_TIMEOUT);

function values(a: RenderedApp, id: string): string[]
{
    const data = table(a, id).getData();
    const column = data.getColumns()[0]!;
    return Array.from({ length: data.getLength() }, (_, i) => String(column.getType().getCollapsed(i)));
}

const tableError = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-table="${CSS.escape(id)}"] .table-error`);

async function rDone(a: RenderedApp): Promise<void>
{
    await engineHost(a)._test_whenRDone();
    await settled(a);
}

// An R transformation at the given place, of the given tables
function r(id: string, row: number, column: number, sources: readonly string[], expression: string): (mgr: TableManager) => void
{
    return mgr => { mgr.record(new RTransformation(mgr, at(id, row, column), sources.map(tableId), [], expression)); };
}

test("a loaded R transformation says R is running, then shows R's result; one using it then runs", async () =>
{
    const a = await start(mgr =>
    {
        r("R1", 8, 1, ["T"], "data.frame(Doubled = T$A * 2)")(mgr);
        r("R2", 8, 5, ["R1"], "R1$Doubled + 1")(mgr);
    });
    // (R may already have finished, if webR was already running)
    const shown = tableError("R1");
    if (shown !== null)
    {
        expect(shown.textContent.trim()).toBe("Running R...");
        expect(shown.classList.contains("table-r-running")).toBe(true);
    }
    await rDone(a);
    expect(tableError("R1")).toBeNull();
    expect(table(a, "R1").getData().getColumnIds().map(c => c.getRaw())).toEqual(["Doubled"]);
    expect(values(a, "R1")).toEqual(["4", "2"]);
    expect(tableError("R2")).toBeNull();
    expect(values(a, "R2")).toEqual(["5", "3"]);
    expect((table(a, "R2") as RTransformation).isWaitingForR()).toBe(false);
}, R_TIMEOUT);

test("editing a source table's cell runs R again", async () =>
{
    const a = await start(r("R1", 8, 1, ["T"], "data.frame(Doubled = T$A * 2)"));
    await rDone(a);
    expect(values(a, "R1")).toEqual(["4", "2"]);
    const client = a.mainWindow()!.engine.client;
    const t = a.mainWindow()!.engine.tables.tables.value.find(info => info.id === "T")!;
    const result = await client.request("edit", t.id, t.version, 0, 0, "10");
    expect(result.kind).toBe("saved");
    await rDone(a);
    expect(values(a, "R1")).toEqual(["20", "2"]);
}, R_TIMEOUT);

test("Re-evaluate runs R again; while R runs, the Task Manager lists it", async () =>
{
    // (A number: as.character would give an R "deferred string", which RRead, as Java's, doesn't read)
    const a = await start(r("Now", 8, 1, [], "Sys.sleep(1)\nas.numeric(Sys.time())"));
    await rDone(a);
    const before = values(a, "Now");
    const link = document.querySelector<HTMLElement>('[data-table="Now"] .table-display-rerun')!;
    expect(link.textContent).toBe("⭮Re-evaluate");
    // Data tables have none:
    expect(document.querySelector('[data-table="T"] .table-display-rerun')).toBeNull();
    await userEvent.click(link);
    await vi.waitUntil(() => engineHost(a).tasks().some(task => task.name === "Running R for Now"), { timeout: 10_000 });
    expect(engineHost(a).tasks().find(task => task.name === "Running R for Now")!.priority).toBe("FETCH");
    await rDone(a);
    expect(values(a, "Now")).not.toEqual(before);
    expect(engineHost(a).tasks()).toEqual([]);
}, R_TIMEOUT);

test("R's error shows as the table's error", async () =>
{
    const a = await start(r("Bad", 8, 1, ["T"], "stop(\"Oh no\")"));
    await rDone(a);
    const error = tableError("Bad")!;
    expect(error.textContent).toContain("Error in saveRDS(stop(\"Oh no\"), file = \"/tmp/columnal/output.rds\") : Oh no");
    expect(error.classList.contains("table-r-running")).toBe(false);
    // What is saved is the R transformation, whatever R gave:
    const saved = await a.mainWindow()!.engine.client.request("save", []);
    expect(saved).toContain("@R stop(\"Oh no\")");
}, R_TIMEOUT);

