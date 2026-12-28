// Tests of the importers' parts that have no Java test (the rest are checked against the original
// Java in ImportersGolden.test.ts): copying values to the clipboard and back, the R importer's
// placement of several tables, the importer manager's choice of importer, and ExcelImporter's
// column names and number formatting.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { CellPosition } from "../../../src/engine/data/data/CellPosition.js";
import type { DataSource } from "../../../src/engine/data/data/DataSource.js";
import { ExcelImporter } from "../../../src/engine/importers/importers/ExcelImporter.js";
import type { Importer } from "../../../src/engine/importers/importers/Importer.js";
import type { ImporterDialogs } from "../../../src/engine/importers/importers/ImporterDialogs.js";
import { ClipboardUtils } from "../../../src/engine/importers/importers/ClipboardUtils.js";
import { ImporterManager } from "../../../src/engine/importers/importers/manager/ImporterManager.js";
import { RImporter } from "../../../src/engine/importers/importers/RImporter.js";
import { TextImporter } from "../../../src/engine/importers/importers/TextImporter.js";
import { GuessFormat } from "../../../src/engine/importers/importers/GuessFormat.js";
import type { ExpressionIdentifier } from "../../../src/engine/anns/Annotations.js";
import { JavaFile } from "../../../src/engine/java/JavaFile.js";
import { Platform } from "../../../src/engine/java/Platform.js";
import { DataType } from "../../../src/engine/types/data/datatype/DataType.js";
import { DataTypeUtility } from "../../../src/engine/types/data/datatype/DataTypeUtility.js";
import { Pair } from "../../../src/engine/utility-adt/utility/adt/Pair.js";
import { UserException } from "../../../src/engine/utility-error/error/UserException.js";
import { ErrorHandler } from "../../../src/engine/utility/log/ErrorHandler.js";
import { TranslationUtility } from "../../../src/engine/utility/utility/TranslationUtility.js";
import { Workers } from "../../../src/engine/utility/utility/Workers.js";
import { assertEquals } from "../../support/junit.js";
import { checkProperty } from "../../support/quickcheck.js";
import { DummyManager } from "../tests-functions/fixtures/DummyManager.js";
import { GenImmediateData } from "../tests-tables/fixtures/gen/GenImmediateData.js";

const R_RESOURCES = join(dirname(fileURLToPath(import.meta.url)), "..", "tests-gui-r", "importExport", "resources");

function runAll(): void
{
    for (let i = 0; i < 10; i++)
    {
        Platform._test_runPending();
        Workers._test_yield();
    }
}

function dialogs(overrides: Partial<ImporterDialogs>): ImporterDialogs
{
    return {
        showImportChoices: (_n, _i, then) => then(null),
        pickHTMLTable: (_f, _s, then) => then(null),
        pickRTables: (tables, then) => then(tables),
        pickImporter: (_s, _i, then) => then(null),
        ...overrides,
    };
}

afterEach(() => runAll());

describe("ClipboardUtils", () =>
{
    test("copy and paste back", async () =>
    {
        await checkProperty([new GenImmediateData({ numTables: { minTables: 1, maxTables: 1 } })], (data: GenImmediateData.ImmediateData_Mgr) =>
        {
            const rs = data.data[0]!.getData();
            const columns = rs.getColumns().map(c => new Pair(c.getName(), c.getType()));
            let copied: ReadonlyMap<string, string> | null = null;
            let completed: boolean | null = null;
            const length = rs.getLength();
            ClipboardUtils.copyValuesToClipboard(data.mgr.getUnitManager(), data.mgr.getTypeManager(), columns, () => new ClipboardUtils.RowRange(0, length - 1), c => { copied = c; }, b => { completed = b; });
            runAll();
            expect(completed).toBe(true);
            const content = copied! as ReadonlyMap<string, string>;
            const loaded = ClipboardUtils.loadValuesFromClipboard(data.mgr.getTypeManager(), content.get(ClipboardUtils.DATA_FORMAT)!)!;
            assertEquals(columns.length, loaded.length);
            const plainRows: string[] = [];
            for (let row = 0; row < length; row++)
                // PORT-NOTE: a Text column's values are copied without quotes or escapes (Java: with them)
                plainRows.push(columns.map(c =>
                {
                    const value = c.getSecond().getCollapsed(row);
                    return c.getSecond().getType().equals(DataType.TEXT) ? value as string : DataTypeUtility.valueToString(value);
                }).join(", "));
            assertEquals(plainRows.join("\n"), content.get(ClipboardUtils.PLAIN_TEXT));
            for (let c = 0; c < columns.length; c++)
            {
                assertEquals(columns[c]!.getFirst(), loaded[c]!.columnName);
                assertEquals(columns[c]!.getSecond().getType(), loaded[c]!.dataType);
                assertEquals(length, loaded[c]!.dataValues.length);
                for (let row = 0; row < length; row++)
                    assertEquals(DataTypeUtility.valueToString(columns[c]!.getSecond().getCollapsed(row)), DataTypeUtility.valueToString(loaded[c]!.dataValues[row]!.either(s => { throw new Error(s); }, v => v)));
            }
        }, { trials: 20 });
    });

    test("nothing to copy", () =>
    {
        let completed: boolean | null = null;
        ClipboardUtils.copyValuesToClipboard(DummyManager.make().getUnitManager(), DummyManager.make().getTypeManager(), [], () => new ClipboardUtils.RowRange(0, 0), () => { throw new Error("Should not copy"); }, b => { completed = b; });
        expect(completed).toBe(false);
    });

    // PORT-NOTE: Java completed nothing when copying failed; the engine's copy requests need an answer
    test("copying fails", async () =>
    {
        await checkProperty([new GenImmediateData({ numTables: { minTables: 1, maxTables: 1 } })], (data: GenImmediateData.ImmediateData_Mgr) =>
        {
            const columns = data.data[0]!.getData().getColumns().map(c => new Pair(c.getName(), c.getType()));
            let completed: boolean | null = null;
            // A UserException is shown (here, logged), and nothing is copied:
            ClipboardUtils.copyValuesToClipboard(data.mgr.getUnitManager(), data.mgr.getTypeManager(), columns, () => { throw new UserException("No rows"); }, () => { throw new Error("Should not copy"); }, b => { completed = b; });
            runAll();
            expect(completed).toBe(false);
        }, { trials: 1 });
    });

    test("not copied from Columnal", () =>
    {
        expect(ClipboardUtils.loadValuesFromClipboard(DummyManager.make().getTypeManager(), null)).toBeNull();
        // A UserException is shown (here, logged), and nothing is pasted:
        expect(ClipboardUtils.loadValuesFromClipboard(DummyManager.make().getTypeManager(), "COLUMNAL\nVERSION 1\n")).toBeNull();
    });
});

describe("ExcelImporter.importFile", () =>
{
    test("a file that can't be read is reported, with no import dialog", () =>
    {
        const shown: { title: string, message: string }[] = [];
        const previous = ErrorHandler.getErrorHandler();
        ErrorHandler.setErrorHandler(new class extends ErrorHandler
        {
            protected override doShowError(title: string, errWrap: (s: string) => string, e: Error): void
            {
                shown.push({ title, message: errWrap(e.message) });
            }
        }());
        try
        {
            new ExcelImporter().importFile(dialogs({ showImportChoices: () => { throw new Error("Should not show"); } }), DummyManager.make(), CellPosition.ORIGIN, new JavaFile("/tmp/not.xls", new Uint8Array([78, 111, 116])), new URL("file:///tmp/not.xls"), () => { throw new Error("Should not load"); });
            runAll();
        }
        finally
        {
            ErrorHandler.setErrorHandler(previous);
        }
        expect(shown.length).toBe(1);
        expect(shown[0]!.title).toBe(TranslationUtility.getString("error.importing.excel"));
        expect(shown[0]!.message).not.toBe("");
    });
});

describe("RImporter", () =>
{
    const importR = (fileName: string, pick: ImporterDialogs["pickRTables"]): DataSource[] =>
    {
        const loaded: DataSource[] = [];
        new RImporter().importFile(dialogs({ pickRTables: pick }), DummyManager.make(), CellPosition.ORIGIN.offsetByRowCols(1, 2), new JavaFile("/" + fileName, new Uint8Array(readFileSync(join(R_RESOURCES, fileName)))), new URL("file:///" + fileName), ds => loaded.push(ds));
        runAll();
        return loaded;
    };

    test("one table", () =>
    {
        const loaded = importR("mtcars.rds", () => { throw new Error("Should not ask"); });
        expect(loaded.length).toBe(1);
        expect(loaded[0]!._test_getPrevPosition()).toEqual(CellPosition.ORIGIN.offsetByRowCols(1, 2));
    });

    test("several tables, side by side", () =>
    {
        let offered: readonly string[] = [];
        const loaded = importR("df-df2.Rdata", (tables, then) =>
        {
            offered = tables.map(t => t.getFirst());
            then(tables);
        });
        expect(offered.length).toBeGreaterThan(1);
        expect(loaded.map(t => t.getId().getRaw())).toEqual(offered);
        // Each table is placed to the right of the previous one, with a blank column between:
        let column = 2;
        for (const t of loaded)
        {
            expect(t._test_getPrevPosition()).toEqual(CellPosition.ORIGIN.offsetByRowCols(1, column));
            column += t.getData().getColumns().length + 1;
        }
    });

    test("several tables, cancelled", () =>
    {
        expect(importR("df-df2.Rdata", (_tables, then) => then(null))).toEqual([]);
    });
});

describe("ImporterManager", () =>
{
    test("picks the importer by extension", () =>
    {
        const used: string[] = [];
        const fake = (name: string, exts: string[]): Importer => ({
            getSupportedFileTypes: () => exts,
            getName: () => name,
            importFile: () => { used.push(name); },
        });
        const manager = new (ImporterManager as unknown as new () => ImporterManager)();
        manager.registerImporter(fake("text", ["*.txt", "*.csv"]));
        manager.registerImporter(fake("html", ["*.html"]));
        let asked = false;
        const d = dialogs({ pickImporter: (_s, importers, then) => { asked = true; then(importers[1]!); } });
        manager.importFile(d, DummyManager.make(), CellPosition.ORIGIN, new JavaFile("/a/b.csv"), new URL("file:///a/b.csv"), () => {});
        // (Ignoring case: a bug fix, as Java matched with case)
        manager.importFile(d, DummyManager.make(), CellPosition.ORIGIN, new JavaFile("/a/b.HTML"), new URL("file:///a/b.HTML"), () => {});
        expect(used).toEqual(["text", "html"]);
        expect(asked).toBe(false);
        // An extension none handles: asked, and the importer picked used:
        manager.importFile(d, DummyManager.make(), CellPosition.ORIGIN, new JavaFile("/a/b.xyz"), new URL("file:///a/b.xyz"), () => {});
        expect(used).toEqual(["text", "html", "html"]);
        expect(asked).toBe(true);
        expect(manager.guessImporterFromFileExtension("HTML")!.getName()).toBe("html");
        expect(manager.guessImporterFromFileExtension("xyz")).toBeNull();
    });

    test("checkURL", () =>
    {
        expect(ImporterManager.checkURL("https://example.com/x.csv").either(e => e, u => u.href)).toBe("https://example.com/x.csv");
        expect(ImporterManager.checkURL("example.com/x.csv").either(e => e, u => u.href)).toBe("http://example.com/x.csv");
        expect(ImporterManager.checkURL("").isLeft()).toBe(true);
    });
});

describe("ExcelImporter", () =>
{
    test("excelColumnName", () =>
    {
        // (Java's were wrong after Z: see BugFixes.test.ts)
        expect([0, 1, 25, 26, 27, 51, 52, 701, 702, 703, 18277, 18278].map(i => ExcelImporter.excelColumnName(i).getRaw()))
            .toEqual(["A", "B", "Z", "AA", "AB", "AZ", "BA", "ZZ", "AAA", "AAB", "ZZZ", "AAAA"]);
    });

    test("formatNumber", () =>
    {
        // (Java's used "%f": see BugFixes.test.ts)
        expect([0, -0, 1, -1, 3.14159265, 0.0000005, 2.5e-7, 123456789.12345679, 1e20, -0.0000001, 0.1 + 0.2].map(d => ExcelImporter.formatNumber(d)))
            .toEqual(["0", "0", "1", "-1", "3.14159265", "0.0000005", "0.00000025", "123456789.12345679", "100000000000000000000", "-0.0000001", "0.30000000000000004"]);
    });

    test("a text import which fails after its format is picked is reported", () =>
    {
        const shown: { title: string, message: string }[] = [];
        const previous = ErrorHandler.getErrorHandler();
        ErrorHandler.setErrorHandler(new class extends ErrorHandler
        {
            protected override doShowError(title: string, errWrap: (s: string) => string, e: Error): void
            {
                shown.push({ title, message: errWrap(e.message) });
            }
        }());
        try
        {
            TextImporter.importTextFile(dialogs({ showImportChoices: (_n, imp, then) =>
            {
                const format = imp.currentSrcFormat().get()!;
                const trimChoice = imp.loadSource(format).trimChoice;
                then(new GuessFormat.ImportInfo("Imported" as ExpressionIdentifier, imp.loadDest(format, trimChoice).getFirst()) as never);
            } }), DummyManager.make(), new JavaFile("/a.csv", new TextEncoder().encode("A,B\n1,2\n3,4\n")), CellPosition.ORIGIN, () => { throw new UserException("No room"); });
            runAll();
        }
        finally
        {
            ErrorHandler.setErrorHandler(previous);
        }
        const title = TranslationUtility.getString("import.text.error");
        expect(shown).toEqual([{ title, message: title + ": No room" }]);
    });

    test("an empty text file can't be imported", () =>
    {
        // As in Java, loadDest fails (see the PORT-NOTE in GuessFormat):
        let failed = false;
        TextImporter.importTextFile(dialogs({ showImportChoices: (_n, imp, then) =>
        {
            try
            {
                imp.loadDest(imp.currentSrcFormat().get()!, imp.loadSource(imp.currentSrcFormat().get()!).trimChoice);
            }
            catch (_e)
            {
                failed = true;
            }
            then(null);
        } }), DummyManager.make(), new JavaFile("/empty.txt", new Uint8Array()), CellPosition.ORIGIN, () => {});
        runAll();
        expect(failed).toBe(true);
    });
});
