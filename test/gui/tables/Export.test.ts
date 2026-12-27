// (Not in Java.)  Exporting a table through its menu's "Export Data..." to each exporter other than CSV
// (which ExportToCSV.test.ts covers): HTML, Excel and R's RDS.  The exporter is chosen in each of the
// dialog's ways (double-click, the keyboard, a click and OK), and the file downloaded is read back.
// (docs/gui-spec/tables.md)
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import * as XLSX from "xlsx";
import { CellPosition } from "../../../src/engine/data/data/CellPosition.js";
import { ColumnUtility } from "../../../src/engine/data/data/ColumnUtility.js";
import { ImmediateDataSource } from "../../../src/engine/data/data/DataSources.js";
import { EditableRecordSet } from "../../../src/engine/data/data/EditableRecordSet.js";
import { Table } from "../../../src/engine/data/data/Table.js";
import { ColumnId } from "../../../src/engine/identifiers/id/ColumnId.js";
import { TableId } from "../../../src/engine/identifiers/id/TableId.js";
import { Decimal } from "../../../src/engine/java/JavaBigDecimal.js";
import { JavaFile } from "../../../src/engine/java/JavaFile.js";
import { LocalDate } from "../../../src/engine/java/time/JavaTime.js";
import { ConvertFromR } from "../../../src/engine/r-interop/rinterop/ConvertFromR.js";
import { RRead } from "../../../src/engine/r-interop/rinterop/RRead.js";
import { DataType } from "../../../src/engine/types/data/datatype/DataType.js";
import { DataTypeUtility } from "../../../src/engine/types/data/datatype/DataTypeUtility.js";
import { DateTimeInfo } from "../../../src/engine/types/data/datatype/DateTimeInfo.js";
import { TypeManager } from "../../../src/engine/types/data/datatype/TypeManager.js";
import { UnitManager } from "../../../src/engine/types/data/unit/UnitManager.js";
import { Either } from "../../../src/engine/utility-adt/utility/adt/Either.js";
import type { Value } from "../../../src/engine/utility/utility/Value.js";
import { triggerTableHeaderContextMenu } from "../base/clickOnTableHeader.js";
import { closeApp, renderApp, savedFile, waitForLoaded, type RenderedApp } from "../fixtures/app.js";
import { settled } from "../base/settled.js";

let app: RenderedApp | null = null;
afterEach(async () =>
{
    if (app !== null)
        await closeApp(app);
    app = null;
});

const DATE = DataType.date(new DateTimeInfo(DateTimeInfo.DateTimeType.YEARMONTHDAY));

// Table T: a text, a number, a date and a boolean column, two rows
async function start(): Promise<RenderedApp>
{
    const content = savedFile(mgr =>
    {
        const column = (name: string, type: DataType, values: Value[]) => ColumnUtility.makeImmediateColumn(type, new ColumnId(name), values.map(v => Either.right<string, Value>(v)), DataTypeUtility.makeDefaultValue(type));
        mgr.record(new ImmediateDataSource(mgr, new Table.InitialLoadDetails(new TableId("T"), null, CellPosition.ORIGIN.offsetByRowCols(1, 1), null), new EditableRecordSet([
            column("Name", DataType.TEXT, ["Ann <A&B>", "Bob"]),
            column("Size", DataType.NUMBER, [new Decimal("1.5"), new Decimal(-20)]),
            column("Day", DATE, [LocalDate.of(2021, 3, 4), LocalDate.of(1999, 12, 31)]),
            column("Ok", DataType.BOOLEAN, [true, false]),
        ], () => 2)));
    });
    const a = app = await renderApp([{ name: "P", content }], 0);
    await waitForLoaded();
    await vi.waitUntil(() => document.querySelectorAll(".table").length === 1);
    await settled();
    return a;
}

// Opens the export dialog for T, has choose() pick an exporter, and gives the file downloaded
async function exportT(a: RenderedApp, choose: (items: HTMLElement[]) => Promise<void>): Promise<{ name: string, bytes: Uint8Array }>
{
    const grid = a.mainWindow()!.grid()!;
    await triggerTableHeaderContextMenu(grid.grid, grid.displays()[0]!.getPosition());
    await userEvent.click(await vi.waitUntil(() => document.querySelector(".id-tableDisplay-menu-exportData")));
    const items = await vi.waitUntil(() =>
    {
        const all = [...document.querySelectorAll<HTMLElement>(".exporter-item")];
        return all.length > 0 ? all : null;
    });
    // (In the order registered, the first selected)
    expect(items.map(e => e.textContent.trim())).toEqual(["Text files [CSV] (*.csv, *.txt)", "HTML files (*.html, *.htm)", "Excel files (*.xlsx)", "R data files (*.rds, *.Rdata)"]);
    expect(items[0]!.getAttribute("aria-selected")).toBe("true");
    const downloads: { name: string, href: string }[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement)
    {
        downloads.push({ name: this.download, href: this.href });
    });
    try
    {
        await choose(items);
        await vi.waitUntil(() => downloads.length === 1, { timeout: 5000 });
        expect(document.querySelector(".exporter-list")).toBeNull();
        return { name: downloads[0]!.name, bytes: new Uint8Array(await (await fetch(downloads[0]!.href)).arrayBuffer()) };
    }
    finally
    {
        click.mockRestore();
    }
}

test("to HTML, chosen by a double-click: a table of the values as text, escaped", async () =>
{
    const a = await start();
    const { name, bytes } = await exportT(a, items => userEvent.dblClick(items[1]!));
    expect(name).toBe("T.html");
    const html = new DOMParser().parseFromString(new TextDecoder().decode(bytes), "text/html");
    const rows = [...html.querySelectorAll("tr")].map(tr => [...tr.querySelectorAll("td")].map(td => td.textContent.trim()));
    expect(rows).toEqual([
        ["Name", "Size", "Day", "Ok"],
        ["Ann <A&B>", "1.5", "2021-03-04", "true"],
        ["Bob", "-20", "1999-12-31", "false"],
    ]);
});

test("to Excel, chosen by the keyboard: numbers, dates and booleans as Excel's own", async () =>
{
    const a = await start();
    const { name, bytes } = await exportT(a, async items =>
    {
        // Down twice from CSV (the list has the focus), and Enter:
        await vi.waitUntil(() => document.activeElement?.classList.contains("exporter-list") === true);
        await userEvent.keyboard("{ArrowDown}{ArrowDown}");
        expect(items[2]!.getAttribute("aria-selected")).toBe("true");
        await userEvent.keyboard("{Enter}");
    });
    expect(name).toBe("T.xlsx");
    const sheet = XLSX.read(bytes, { type: "array", cellNF: true }).Sheets["Sheet0"]!;
    // Its type, value and number format:
    const cell = (ref: string): { t: string, v: unknown, z: unknown } =>
    {
        const c = sheet[ref] as XLSX.CellObject;
        return { t: c.t, v: c.v, z: c.z };
    };
    expect(["A1", "B1", "C1", "D1"].map(r => cell(r).v)).toEqual(["Name", "Size", "Day", "Ok"]);
    expect(cell("A2")).toEqual({ t: "s", v: "Ann <A&B>", z: "General" });
    expect(cell("B2")).toEqual({ t: "n", v: 1.5, z: "General" });
    expect(cell("B3")).toEqual({ t: "n", v: -20, z: "General" });
    // 4 March 2021 is Excel's day 44259, 31 December 1999 its 36525:
    expect(cell("C2")).toEqual({ t: "n", v: 44259, z: "yyyy-MM-dd" });
    expect(cell("C3")).toEqual({ t: "n", v: 36525, z: "yyyy-MM-dd" });
    expect(cell("D2")).toEqual({ t: "b", v: true, z: "General" });
    expect(cell("D3")).toEqual({ t: "b", v: false, z: "General" });
});

test("to R's RDS, chosen by a click and OK (Down past the last stays on it): a data frame R reads back", async () =>
{
    const a = await start();
    const { name, bytes } = await exportT(a, async items =>
    {
        await vi.waitUntil(() => document.activeElement?.classList.contains("exporter-list") === true);
        await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
        expect(items[3]!.getAttribute("aria-selected")).toBe("true");
        await userEvent.keyboard("{ArrowUp}");
        expect(items[2]!.getAttribute("aria-selected")).toBe("true");
        await userEvent.click(items[3]!);
        expect(items[3]!.getAttribute("aria-selected")).toBe("true");
        await userEvent.click(items[3]!.closest("[role=dialog]")!.querySelector(".ok-button")!);
    });
    expect(name).toBe("T.rds");
    const typeManager = new TypeManager(new UnitManager());
    // Compressed (gzip):
    expect([...bytes.slice(0, 2)]).toEqual([0x1f, 0x8b]);
    const rs = ConvertFromR.convertRToTable(typeManager, RRead.readRData(new JavaFile("/T.rds", bytes)), false)[0]!.getSecond();
    expect(rs.getColumnIds().map(c => c.getRaw())).toEqual(["Name", "Size", "Day", "Ok"]);
    const values = (column: string): string[] => [0, 1].map(i => DataTypeUtility.valueToString(rs.getColumn(new ColumnId(column)).getType().getCollapsed(i)));
    expect(values("Name")).toEqual(["\"Ann <A&B>\"", "\"Bob\""]);
    expect(values("Size")).toEqual(["1.5", "-20"]);
    expect(values("Day")).toEqual(["2021-03-04", "1999-12-31"]);
    expect(values("Ok")).toEqual(["true", "false"]);
});
