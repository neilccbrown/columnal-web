// Port of test.gui.transformation.TestRTransformation (tests-gui-r): making an R transformation through
// the GUI, with packages to install.  R runs in webR, whose packages come from repo.r-wasm.org.
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { CellPosition } from "../../../src/engine/data/data/CellPosition.js";
import { ColumnUtility } from "../../../src/engine/data/data/ColumnUtility.js";
import { ImmediateDataSource } from "../../../src/engine/data/data/DataSources.js";
import { EditableRecordSet } from "../../../src/engine/data/data/EditableRecordSet.js";
import { KnownLengthRecordSet } from "../../../src/engine/data/data/KnownLengthRecordSet.js";
import { Table } from "../../../src/engine/data/data/Table.js";
import { ColumnId } from "../../../src/engine/identifiers/id/ColumnId.js";
import { TableId } from "../../../src/engine/identifiers/id/TableId.js";
import { RExecution } from "../../../src/engine/r-interop/rinterop/RExecution.js";
import { RTransformation } from "../../../src/engine/transformations/transformations/RTransformation.js";
import { DataType } from "../../../src/engine/types/data/datatype/DataType.js";
import { Either } from "../../../src/engine/utility-adt/utility/adt/Either.js";
import { RectangleBounds } from "../../../src/gui-logic/stf/gui/grid/RectangleBounds.js";
import { TBasicUtil } from "../../engine/tests-basic/fixtures/data/TBasicUtil.js";
import { clickOnItemInBounds } from "../base/clickTableLocation.js";
import { push, write } from "../base/keyboard.js";
import { keyboardMoveTo } from "../base/scrollTo.js";
import { sleep } from "../base/util.js";
import { closeApp, engineHost, renderApp, savedFile, waitForLoaded, type RenderedApp } from "../fixtures/app.js";

let app: RenderedApp | null = null;
afterEach(async () =>
{
    if (app !== null)
        await closeApp(app);
    app = null;
});

// The R functionality is tested more thoroughly in other tests,
// this is about testing the GUI, and the package installation.
test("testR", async () =>
{
    const original = new KnownLengthRecordSet([ColumnUtility.makeImmediateColumn(DataType.TEXT, new ColumnId("The Strings"), [Either.right("Hello"), Either.right("There")], "")], 2);

    // Java: TAppUtil.openDataAsTable
    const content = savedFile(mgr => mgr.record(new ImmediateDataSource(mgr, new Table.InitialLoadDetails(new TableId("Table1"), null, CellPosition.ORIGIN.offsetByRowCols(1, 1), null), new EditableRecordSet(original))));
    const a = app = await renderApp([{ name: "P", content }], 0);
    await waitForLoaded();
    await vi.waitUntil(() => document.querySelectorAll(".table").length === 1);
    // Uninstall one package first to check installation works:
    // (Java: R CMD REMOVE digest, first; here, from Columnal's library in webR, which installing puts
    // back, once the app has set webR up)
    await RExecution.runRExpressionNow("unlink('/columnal-lib/digest', recursive = TRUE)\n1");
    const grid = a.mainWindow()!.grid()!.grid;
    document.querySelector<HTMLElement>("[data-testid=grid]")!.focus();
    await sleep(500);
    const targetPos = engineHost(a).tableManager.getNextInsertPosition(null);
    await keyboardMoveTo(grid, targetPos);
    await clickOnItemInBounds("[data-testid=grid]", grid, new RectangleBounds(targetPos, targetPos));
    await sleep(500);
    await userEvent.click(await vi.waitUntil(() => document.querySelector(".id-new-transform")));
    await sleep(500);
    await userEvent.click(await vi.waitUntil(() => document.querySelector(".id-transform-runr")));
    // First run can take quite a while:
    // (Java waited for R to run the new transformation's "1+2"; here R runs meanwhile, and the dialog
    // shows at once)
    await vi.waitUntil(() => document.activeElement?.classList.contains("r-expression") === true, { timeout: 10_000 });
    // Focus should begin in the expression, so let's do that first:
    await write("digest(str_c(Table1$\"The Strings\"))");

    await userEvent.click(document.querySelector(".id-fancylist-add")!);
    await write("Ta");
    await push("ArrowDown");
    await push("Enter");

    await userEvent.click(document.querySelector(".r-package-field")!);
    await write("digest, stringr");

    await userEvent.click(document.querySelector(".ok-button")!);

    // Since we're installing packages, wait a bit longer than usual:
    // (until R has run the transformation as edited)
    await vi.waitUntil(() => [...engineHost(a).tableManager.getAllTables()].some(t => t instanceof RTransformation && t.getRExpression().startsWith("digest") && !t.isWaitingForR()), { timeout: 200_000, interval: 500 });
    await engineHost(a)._test_whenRDone();

    // Now check table exists, with correct output
    expect([...engineHost(a).tableManager.getAllTables()].length).toBe(2);
    const rTransformation = TBasicUtil.checkNonNull([...engineHost(a).tableManager.getAllTables()].find(t => t instanceof RTransformation) ?? null) as RTransformation;
    expect(rTransformation.getData().getColumnIds()).toEqual([new ColumnId("Result")]);
    expect(rTransformation.getData().getColumns()[0]!.getType().getCollapsed(0)).toBe("497859090e5f950944a1e8cf3989dd8d");
}, 300_000);
