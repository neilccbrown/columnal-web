// Port of test.gui.PropFormat (tests-gui-format), ignored in Java ("@Ignore // TODO restore"): generated
// text and HTML files imported through the import dialog, whose values are then checked.  Guessing a text
// file's format without the dialog is in test/engine/importers/PropFormatNoGUI.test.ts.
import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
// (The app first: it loads the engine's classes in an order which their cycles allow)
import { closeStarted, start } from "../transformations/fixtures.js";
import { CleanDateColumnType, NumericColumnType, OrBlankColumnType } from "../../../src/engine/data/data/columntype/ColumnTypes.js";
import { TableId } from "../../../src/engine/identifiers/id/TableId.js";
import { ColumnId } from "../../../src/engine/identifiers/id/ColumnId.js";
import { ColumnInfo } from "../../../src/engine/importers/importers/ColumnInfo.js";
import { GuessFormat } from "../../../src/engine/importers/importers/GuessFormat.js";
import { parseBigDecimal } from "../../../src/engine/java/JavaBigDecimal.js";
import { Charset } from "../../../src/engine/java/JavaCharset.js";
import { LocalDate } from "../../../src/engine/java/time/JavaTime.js";
import { DataTypeUtility } from "../../../src/engine/types/data/datatype/DataTypeUtility.js";
import { DateTimeInfo } from "../../../src/engine/types/data/datatype/DateTimeInfo.js";
import { TypeManager } from "../../../src/engine/types/data/datatype/TypeManager.js";
import { Unit } from "../../../src/engine/types/data/unit/Unit.js";
import { UnitManager } from "../../../src/engine/types/data/unit/UnitManager.js";
import { TaggedValue } from "../../../src/engine/utility/utility/TaggedValue.js";
import { Utility } from "../../../src/engine/utility/utility/Utility.js";
import type { Value } from "../../../src/engine/utility/utility/Value.js";
import { GenFormattedData } from "../../engine/tests-gui-format/fixtures/gen/GenFormattedData.js";
import { javaEncode } from "../../support/charsets.js";
import { checkProperty } from "../../support/quickcheck.js";
import { selectGivenComboBoxItem } from "../base/comboUtil.js";
import { engineHost, type RenderedApp } from "../fixtures/app.js";
import { cells, description, drag, importFile, newTables, ok, ROW, WIDTH } from "./fixtures.js";
import { settled } from "../base/settled.js";

afterEach(closeStarted);

const LABELS: Record<string, string> = { " ": "Space", "\t": "Tab", "": "None" };

async function choose(label: string, value: string): Promise<void>
{
    const labels = [...document.querySelectorAll(".import-choice-label")].map(e => e.textContent.trim());
    const combo = document.querySelectorAll<HTMLElement>(".import-choice-combo")[labels.indexOf(label)]!;
    if (combo.textContent.trim() !== value)
    {
        await selectGivenComboBoxItem(page.elementLocator(combo), value);
        await settled();
    }
}

// The one new table's values are those intended
async function checkDataValues(a: RenderedApp, formatAndData: GenFormattedData.FormatAndData): Promise<void>
{
    await vi.waitUntil(() => newTables(a).length === 1, { timeout: 20_000 });
    const rs = engineHost(a).tableManager.getSingleTableOrThrow(new TableId(newTables(a)[0]!)).getData();
    const expected = formatAndData.loadedContent;
    expect(rs.getLength(), formatAndData.format.toString()).toBe(expected.length);
    for (let row = 0; row < expected.length; row++)
    {
        expect(rs.getColumns().length, "Row " + row).toBe(expected[row]!.length);
        for (let c = 0; c < rs.getColumns().length; c++)
        {
            const loaded: Value = rs.getColumns()[c]!.getType().getCollapsed(row);
            expect(Utility.compareValues(expected[row]![c]!, loaded), "Column " + c + " row " + row + " expected {{{" + String(expected[row]![c]) + "}}} was {{{" + String(loaded) + "}}}").toBe(0);
        }
    }
}

// Drags the area's top left corner to where the trim puts it (if the guess was elsewhere), and checks
// the rows and columns the area then starts at
async function setTrim(trim: GuessFormat.TrimChoice): Promise<void>
{
    const start = /^Rows ↕ (\d+)-\d+ of \d+\. {2}Columns ↔ (\d+)-\d+ of \d+\.$/;
    const [, row, column] = start.exec(description())!.map(Number);
    if (row !== trim.trimFromTop + 1 || column !== trim.trimFromLeft + 1)
    {
        // (The data's first cell is below two rows and right of one column)
        const corner = (r: number, c: number): { x: number, y: number } => ({ x: (1 + c) * WIDTH + 1, y: (2 + r) * ROW + 1 });
        await drag(corner(row! - 1, column! - 1), corner(trim.trimFromTop, trim.trimFromLeft));
    }
    const after = start.exec(description())!.map(Number);
    expect([after[1], after[2]], description()).toEqual([trim.trimFromTop + 1, trim.trimFromLeft + 1]);
    await settled();
}

async function testGuessFormatGUI(formatAndData: GenFormattedData.FormatAndData): Promise<void>
{
    await closeStarted();
    const a = await start();
    const format = formatAndData.format.initialTextFormat;
    await importFile(a, "test.csv", javaEncode(formatAndData.textContent.join("\n"), format.charset) as BlobPart);
    await vi.waitUntil(() => cells(".import-dest-grid").length > 0, { timeout: 20_000 });
    await choose("Encoding", format.charset.name());
    await choose("Column separator", LABELS[format.separator ?? ""] ?? format.separator!);
    await choose("Column quote", LABELS[format.quote ?? ""] ?? format.quote!);
    await vi.waitUntil(() => cells(".import-dest-grid").length > 0, { timeout: 20_000 });
    await setTrim(formatAndData.format.trimChoice);
    await ok();
    await checkDataValues(a, formatAndData);
}

// The HTML file's table picked, then the dialog, with its trimming of spaces turned off
async function testGuessFormatHTML(formatAndData: GenFormattedData.FormatAndData): Promise<void>
{
    await closeStarted();
    const a = await start();
    await importFile(a, "test.html", formatAndData.htmlContent);
    const frame = await vi.waitUntil(() => document.querySelector<HTMLIFrameElement>(".pick-html-table-frame"), { timeout: 20_000 });
    const link = await vi.waitUntil(() => frame.contentDocument?.querySelector<HTMLElement>("a.gui_import"), { timeout: 20_000 });
    const cell = link.querySelector("th")!.getBoundingClientRect();
    const frameBox = frame.getBoundingClientRect();
    const layer = document.querySelector<HTMLElement>(".pick-html-table-layer")!;
    const layerBox = layer.getBoundingClientRect();
    await userEvent.click(layer, { position: { x: frameBox.left + cell.left + 5 - layerBox.left, y: frameBox.top + cell.top + 5 - layerBox.top } });
    await vi.waitUntil(() => cells(".import-dest-grid").length > 0, { timeout: 20_000 });
    await userEvent.click(document.querySelector(".import-choice .check-box")!);
    await settled();
    // The area guessed can leave out the first rows of random data, so set it, as for a text file.  (The
    // names are from the header row, which isn't among the rows, so none are trimmed from the top.)
    const trim = formatAndData.format.trimChoice;
    await setTrim(new GuessFormat.TrimChoice(0, 0, trim.trimFromLeft, trim.trimFromRight));
    await ok();
    await checkDataValues(a, formatAndData);
}

test("testGuessFormat", () => checkProperty([new GenFormattedData()], async (formatAndData: GenFormattedData.FormatAndData) =>
{
    await testGuessFormatHTML(formatAndData);
}, { trials: 4 }), 300_000);

test("testGuessFormatGUI", () => checkProperty([new GenFormattedData()], testGuessFormatGUI, { trials: 4 }), 300_000);

test("testAwkwardDate", async () =>
{
    const textRows = ["19/10/54", "30/12/34"];
    const target: Value[][] = [
        [DataTypeUtility.value(new DateTimeInfo(DateTimeInfo.DateTimeType.YEARMONTHDAY), LocalDate.of(1954, 10, 19))!],
        [DataTypeUtility.value(new DateTimeInfo(DateTimeInfo.DateTimeType.YEARMONTHDAY), LocalDate.of(2034, 12, 30))!],
    ];
    await testGuessFormatGUI(new GenFormattedData.FormatAndData(
        new GuessFormat.FinalTextFormat(new GuessFormat.InitialTextFormat(Charset.UTF_8, ",", null), new GuessFormat.TrimChoice(0, 0, 0, 0), [new ColumnInfo(new CleanDateColumnType(DateTimeInfo.DateTimeType.YEARMONTHDAY, true, DateTimeInfo.m(" ", DateTimeInfo.F.DAY, DateTimeInfo.F.MONTH_NUM, DateTimeInfo.F.YEAR2), LocalDate.FROM), new ColumnId("A"))]),
        textRows, "", target));
}, 60_000);

test("testNumOrMissing", async () =>
{
    const typeManager = new TypeManager(new UnitManager());
    const textRows = ["1", "3", "NA", "-8910.444", "NA"];
    const number = (s: string): TaggedValue => new TaggedValue(1, DataTypeUtility.value(parseBigDecimal(s, false)), typeManager.getMaybeType());
    const none = (): TaggedValue => new TaggedValue(0, null, typeManager.getMaybeType());
    const target: Value[][] = [number("1"), number("3"), none(), number("-8910.444"), none()].map(v => [v]);
    await testGuessFormatGUI(new GenFormattedData.FormatAndData(
        new GuessFormat.FinalTextFormat(new GuessFormat.InitialTextFormat(Charset.UTF_8, ",", null), new GuessFormat.TrimChoice(0, 0, 0, 0), [new ColumnInfo(new OrBlankColumnType(new NumericColumnType(Unit.SCALAR, 0, null, null), "NA"), new ColumnId("A"))]),
        textRows, "", target));
}, 60_000);
