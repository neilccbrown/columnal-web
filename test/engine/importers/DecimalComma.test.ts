// Importing numbers written with a decimal comma (not in Java, where it was a TODO).
import { describe, expect, test } from "vitest";
import type { RecordSet } from "../../../src/engine/data/data/RecordSet.js";
import { GuessFormat } from "../../../src/engine/importers/importers/GuessFormat.js";
import { TextImporter } from "../../../src/engine/importers/importers/TextImporter.js";
import { JavaFile } from "../../../src/engine/java/JavaFile.js";
import { javaUtf8Bytes } from "../../../src/engine/java/JavaString.js";
import { DataTypeUtility } from "../../../src/engine/types/data/datatype/DataTypeUtility.js";
import { DummyManager } from "../tests-functions/fixtures/DummyManager.js";

// The second column, of a file with these values in it
function imported(values: readonly string[]): string
{
    const mgr = DummyManager.make();
    const file = new JavaFile("/tmp/import.csv", javaUtf8Bytes("Name;Amount\n" + values.map((v, i) => "Row" + "ABCDEF"[i] + ";" + v + "\n").join("")));
    const format = GuessFormat.Import._test_getResultNoGUI(GuessFormat.guessTextFormat(mgr.getTypeManager(), mgr.getUnitManager(), TextImporter.getInitial(file), null, null));
    const rs: RecordSet = TextImporter.makeRecordSet(mgr.getTypeManager(), file, format);
    const column = rs.getColumns()[1]!;
    return column.getType().getType().toString() + " = " + Array.from({ length: rs.getLength() }, (_, i) => DataTypeUtility.valueToString(column.getType().getCollapsed(i))).join(" | ");
}

describe("DecimalComma", () =>
{
    test("a column written with decimal commas", () =>
    {
        expect(imported(["1.234,56", "2,5", "-3", "1.000.000"])).toBe("Number = 1234.56 | 2.5 | -3 | 1000000");
        expect(imported(["1,5", "1.234"])).toBe("Number = 1.5 | 1234");
    });

    test("commas which may be between thousands stay so", () =>
    {
        expect(imported(["1,234", "5,678"])).toBe("Number = 1234 | 5678");
        expect(imported(["1,234.5", "2"])).toBe("Number = 1234.5 | 2");
    });

    test("the whole column must fit", () =>
    {
        // "1.5" can't be read with a decimal comma, so "2,5" is as before
        expect(imported(["1.5", "2,5"])).toBe("Number = 1.5 | 25");
    });

    test("with a currency symbol, and a value for blank", () =>
    {
        expect(imported(["€1,50", "€2,25"])).toContain("= 1.5 | 2.25");
        expect(imported(["1,5", "2,25", "3,5", "NA", "4"])).toContain("Is(1.5)");
    });
});
