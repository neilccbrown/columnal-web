// Loading a Columnal file whose data rows don't all have a value for each column (not in Java, which left it to
// fail as a parse error): the error says what is wrong, and blank lines in the data are ignored.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { TableId } from "../../../src/engine/identifiers/id/TableId.js";
import { DummyManager } from "../tests-functions/fixtures/DummyManager.js";
import { TTableUtil } from "./fixtures/TTableUtil.js";

// Src has four columns, and three rows
const base = readFileSync("test/engine/transformations/golden-handwritten/java2-version2.rec", "utf8");
const firstRow = 'AAA   "apple" , 3 , Circle ( 2 ) , 2021-03-04';
expect(base).toContain(firstRow);

function messages(e: unknown): string
{
    const all: string[] = [];
    for (let cur: unknown = e; cur instanceof Error; cur = cur.cause)
        all.push(cur.message);
    return all.join(" / ");
}

function loadRows(replacement: string): { readonly rows: number } | { readonly error: string }
{
    const mgr = new DummyManager();
    try
    {
        mgr.loadAll(base.replace(firstRow, replacement), _w => {});
        return { rows: [...TTableUtil.streamFlattened(mgr.getSingleTableOrThrow(new TableId("Src")).getData())].length };
    }
    catch (e)
    {
        return { error: messages(e) };
    }
}

describe("Data rows of the wrong length", () =>
{
    test("the right length loads", () =>
    {
        expect(loadRows(firstRow)).toEqual({ rows: 3 });
    });

    test("a blank line is ignored", () =>
    {
        expect(loadRows("AAA\n" + firstRow + "\nAAA   ")).toEqual({ rows: 3 });
    });

    test.each([
        ["one value", 'AAA   "apple"', /The row has 1 value but the table has 4 columns/],
        ["three values", 'AAA   "apple" , 3 , Circle ( 2 )', /The row has 3 values but the table has 4 columns/],
        ["three values and a comma", 'AAA   "apple" , 3 , Circle ( 2 ) ,', /The row has 3 values but the table has 4 columns/],
        ["five values", firstRow + " , 5", /The row has more values than the table's 4 columns/],
    ])("%s", (_name, row, message) =>
    {
        const result = loadRows(row);
        expect("error" in result ? result.error : "loaded " + result.rows).toMatch(message);
    });
});
