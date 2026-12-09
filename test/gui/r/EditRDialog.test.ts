// Not a port: the R transformation's dialog (Java: EditRTransformationDialog), from making one and from
// its hat, and a table's error's details (Java: ErrorDetailsDialog).  TestRTransformation
// (RTransformation.test.ts) makes one through the GUI with packages to install.
import { afterEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { TableManager } from "../../../src/engine/data/data/TableManager.js";
import { RTransformation } from "../../../src/engine/transformations/transformations/RTransformation.js";
import { push, write } from "../base/keyboard.js";
import { copyToClipboard } from "../base/clipboard.js";
import { sleep } from "../base/util.js";
import { engineHost, type RenderedApp } from "../fixtures/app.js";
import { at, closeStarted, columnHeader, pickAt, settled, start, tableId } from "../transformations/fixtures.js";

const R_TIMEOUT = 120_000;

// (Closing waits for the project's last save, which waits for the engine, which can still be starting or
// running R: on CI's macOS machines that took more than the 30 s a hook has)
afterEach(closeStarted, R_TIMEOUT);

function r(id: string, sources: readonly string[], packages: readonly string[], expression: string): (mgr: TableManager) => void
{
    return mgr => { mgr.record(new RTransformation(mgr, at(id, 8, 1), sources.map(tableId), packages, expression)); };
}

const expressionArea = (): HTMLTextAreaElement => document.querySelector<HTMLTextAreaElement>(".r-expression")!;
const tableFields = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>(".edit-r-content .pick-table-field")];
const dialogError = (): string => document.querySelector(".edit-r-error")?.textContent.trim() ?? "";
const links = (): string[] => [...document.querySelectorAll(".r-insertable-link")].map(e => e.textContent);
const theR = (a: RenderedApp): RTransformation => engineHost(a).tableManager.getAllTables().find((t): t is RTransformation => t instanceof RTransformation)!;

async function openFromHat(a: RenderedApp, id: string): Promise<void>
{
    await engineHost(a)._test_whenRDone();
    await settled();
    const part = await vi.waitUntil(() => [...document.querySelectorAll<HTMLElement>(`.table-hat[data-table="${id}"] .styled-text-clickable`)][0]);
    await userEvent.click(part);
    await vi.waitUntil(() => document.activeElement === expressionArea());
}

describe("the R transformation's dialog", () =>
{
    test("from the hat: its packages, tables and expression, the caret at the end; OK edits it, renaming it only if its name was automatic", async () =>
    {
        const a = await start(r("Mine", ["T"], ["stats", "utils"], "nrow(T)"));
        await openFromHat(a, "Mine");
        expect(document.querySelector<HTMLInputElement>(".r-package-field")!.value).toBe("stats, utils");
        expect(document.querySelector<HTMLInputElement>(".r-package-field")!.placeholder).toBe("None");
        expect(tableFields().map(f => f.value)).toEqual(["T"]);
        expect(expressionArea().value).toBe("nrow(T)");
        expect([expressionArea().selectionStart, expressionArea().selectionEnd]).toEqual([7, 7]);
        // Enter is a new line, not OK; Escape doesn't close it:
        await push("Enter");
        await write("+ ncol(T)");
        await push("Escape");
        expect(document.querySelector(".edit-r-content")).not.toBeNull();
        await userEvent.click(document.querySelector(".ok-button")!);
        await vi.waitUntil(() => theR(a).getRExpression() === "nrow(T)\n+ ncol(T)", { timeout: 5000 });
        expect(theR(a).getId().getRaw()).toBe("Mine");
        expect(theR(a).getPackagesToLoad()).toEqual(["stats", "utils"]);
        await engineHost(a)._test_whenRDone();
        await settled();
        // (Saved as Java's: a line each, after the table's tag)
        expect(await a.mainWindow()!.engine.client.request("save", [])).toMatch(/@R nrow\(T\)\n\S* ?@R \+ ncol\(T\)/);
        // (R reads it as two expressions, as Java's R did, and gives the last: ncol(T))
        expect(String(theR(a).getData().getColumns()[0]!.getType().getCollapsed(0))).toBe("2");
    }, R_TIMEOUT);

    test("made from the transformation picker: no tables, \"1+2\" selected; renamed to the suggested name; cancelled, it stays", async () =>
    {
        const a = await start();
        // One cancelled, from U (to its right):
        await userEvent.click(document.querySelector('[data-table="U"] .table-title')!, { button: "right", position: { x: 2, y: 5 } });
        await userEvent.click(await vi.waitUntil(() => document.querySelector(".id-tableDisplay-menu-transform")));
        await userEvent.click(await vi.waitUntil(() => document.querySelector<HTMLButtonElement>(".id-transform-runr")));
        await vi.waitUntil(() => document.activeElement === expressionArea(), { timeout: 10_000 });
        expect(expressionArea().value).toBe("1+2");
        expect([expressionArea().selectionStart, expressionArea().selectionEnd]).toEqual([0, 3]);
        expect(tableFields()).toEqual([]);
        await userEvent.click(document.querySelector(".cancel-button")!);
        await settled();
        expect(engineHost(a).tableManager.getAllTables().filter(t => t instanceof RTransformation).map(t => (t as RTransformation).getRExpression())).toEqual(["1+2"]);

        // One from T, edited:
        await userEvent.click(document.querySelector('[data-table="T"] .table-title')!, { button: "right", position: { x: 2, y: 5 } });
        await userEvent.click(await vi.waitUntil(() => document.querySelector(".id-tableDisplay-menu-transform")));
        await userEvent.click(await vi.waitUntil(() => document.querySelector<HTMLButtonElement>(".id-transform-runr")));
        await vi.waitUntil(() => document.activeElement === expressionArea(), { timeout: 10_000 });
        await write("2*21");
        await userEvent.click(document.querySelector(".ok-button")!);
        const edited = (): RTransformation | undefined => engineHost(a).tableManager.getAllTables().find((t): t is RTransformation => t instanceof RTransformation && t.getRExpression() === "2*21");
        await vi.waitUntil(() => edited() !== undefined, { timeout: 5000 });
        expect(edited()!.getId().getRaw()).toBe(RTransformation.suggestedName("2*21").getRaw());
        expect(edited()!.getInputTables()).toEqual([]);
    }, R_TIMEOUT);

    test("offers the R names of the source tables and their columns, which clicking inserts", async () =>
    {
        const a = await start(r("Mine", ["T"], [], "x"));
        await openFromHat(a, "Mine");
        await vi.waitUntil(() => links().length > 0);
        expect(links()).toEqual(["T", "T$A", "T$B"]);
        expect(document.querySelector(".r-insertable-link")!.getAttribute("title")).toBe("Click to insert");
        // (At the caret, the end; then the expression has the focus)
        await userEvent.click([...document.querySelectorAll<HTMLElement>(".r-insertable-link")].find(e => e.textContent === "T$B")!);
        expect(expressionArea().value).toBe("xT$B");
        await vi.waitUntil(() => document.activeElement === expressionArea());
        // A table added (typed and chosen) is offered within a second:
        await userEvent.click(document.querySelector(".id-fancylist-add")!);
        await vi.waitUntil(() => document.activeElement === tableFields()[1]);
        await write("U");
        await push("Enter");
        await vi.waitUntil(() => links().includes("U$A"), { timeout: 3000 });
        expect(links()).toEqual(["T", "U", "T$A", "T$B", "U$A", "U$B"]);
    }, R_TIMEOUT);

    test("a column clicked in the grid while the expression has the focus goes into it, adding its table; a table clicked after a table field goes into it", async () =>
    {
        const a = await start(r("Mine", [], [], "nrow("));
        await openFromHat(a, "Mine");
        await pickAt(columnHeader("U", "B"));
        await vi.waitUntil(() => expressionArea().value === "nrow(U$B");
        expect(tableFields().map(f => f.value)).toEqual(["U"]);
        // A table field, then T clicked within 200 ms:
        await userEvent.click(tableFields()[0]!);
        await pickAt(document.querySelector('[data-table="T"] .table-title')!.getBoundingClientRect());
        await vi.waitUntil(() => tableFields()[0]!.value === "T");
        // With the packages field focused (neither the expression nor a table field lately), neither a table
        // nor a column can be picked:
        await userEvent.click(document.querySelector(".r-package-field")!);
        // (Not a wait for the page: the fields focused in the last 250 ms take what is picked)
        await sleep(300);
        const pane = document.querySelector<HTMLElement>("[data-testid=pick-pane]")!;
        for (const box of [document.querySelector('[data-table="U"] .table-title')!.getBoundingClientRect(), columnHeader("U", "A")])
        {
            pane.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: box.left + 5, clientY: box.top + 5 }));
            await settled();
            expect(document.querySelector(".pick-table-overlay.pick-select")).toBeNull();
        }
        expect(tableFields().map(f => f.value)).toEqual(["T"]);
        await userEvent.click(document.querySelector(".ok-button")!);
        await vi.waitUntil(() => theR(a).getRExpression() === "nrow(U$B", { timeout: 5000 });
        expect(theR(a).getInputTables().map(t => t.getRaw())).toEqual(["T"]);
    }, R_TIMEOUT);

    test("errors: a blank expression, and a table name that isn't valid; a name typed without choosing it is taken", async () =>
    {
        const a = await start(r("Mine", ["T"], [], "x"));
        await openFromHat(a, "Mine");
        await userEvent.clear(expressionArea());
        await userEvent.click(document.querySelector(".ok-button")!);
        await vi.waitUntil(() => dialogError() === "Error: R expression cannot be blank");
        await userEvent.type(expressionArea(), "nrow(U)");
        await userEvent.clear(tableFields()[0]!);
        await userEvent.type(tableFields()[0]!, "1 bad");
        await userEvent.click(document.querySelector(".ok-button")!);
        await vi.waitUntil(() => dialogError() === "Error: Invalid table identifier: \"1 bad\"");
        // (Java took only a table chosen, so U typed would still be T)
        await userEvent.clear(tableFields()[0]!);
        await userEvent.type(tableFields()[0]!, "U");
        await userEvent.click(document.querySelector(".ok-button")!);
        await vi.waitUntil(() => theR(a).getInputTables().map(t => t.getRaw()).join() === "U", { timeout: 5000 });
    }, R_TIMEOUT);
});

describe("a table's error's details", () =>
{
    test("clicking the error shows it, with Copy (which leaves it showing) and OK", async () =>
    {
        const a = await start(r("Bad", ["T"], [], "stop(\"Oh no\")"));
        await engineHost(a)._test_whenRDone();
        await settled();
        const error = document.querySelector<HTMLElement>('[data-table="Bad"] .table-error')!;
        await userEvent.click(error);
        const details = await vi.waitUntil(() => document.querySelector<HTMLElement>(".error-details"));
        expect(details.textContent).toContain("Error in saveRDS(stop(\"Oh no\"), file = \"/tmp/columnal/output.rds\") : Oh no\nExecution halted");
        expect(document.querySelector(".light-dialog")?.textContent).toContain("Error details");
        expect(await copyToClipboard(() => userEvent.click(document.querySelector(".copy-button")!))).toBe(details.textContent);
        expect(document.querySelector(".error-details")).not.toBeNull();
        await userEvent.click(document.querySelector(".ok-button")!);
        await vi.waitUntil(() => document.querySelector(".error-details") === null);
        // (The click didn't select a cell under the error)
        expect(a.mainWindow()!.grid()!.grid.getSelection()).toBeNull();
    }, R_TIMEOUT);
});
