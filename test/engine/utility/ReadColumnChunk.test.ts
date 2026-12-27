// Utility.readColumnChunk, which reads one column of a text file (the Java left a TODO that the last
// column isn't handled: it is).
import { describe, expect, test } from "vitest";
import { JavaFile } from "../../../src/engine/java/JavaFile.js";
import { Charset } from "../../../src/engine/java/JavaCharset.js";
import { Utility } from "../../../src/engine/utility/utility/Utility.js";

function column(text: string, delimiter: string, index: number): string[]
{
    const file = new JavaFile("/tmp/columns.txt", new TextEncoder().encode(text));
    const values: string[] = [];
    Utility.readColumnChunk(Utility.skipFirstNRows(file, Charset.UTF_8, 0), delimiter, "\"", index, values);
    return values;
}

describe("readColumnChunk", () =>
{
    test("the last column, whether plain, quoted, empty or missing", () =>
    {
        expect(column("a,b\nc,\"d,\"\"e\"\"\"\nf,\ng\n\"h,i\",j", ",", 1)).toEqual(["b", "d,\"e\"", "", "", "j"]);
    });

    test("a delimiter of several characters, and a quoted column before the last", () =>
    {
        expect(column("\"a\"::b\n\"c::d\"::\"e\"", "::", 1)).toEqual(["b", "e"]);
        expect(column("\"a\"::b\n\"c::d\"::\"e\"", "::", 0)).toEqual(["a", "c::d"]);
    });
});
