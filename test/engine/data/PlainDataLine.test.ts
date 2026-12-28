// PlainDataLine (not a port: a faster way to load the commonest data lines) against ANTLR's reading of the
// same lines: wherever it reads a line, its values must be ANTLR's.  The lines are made of fragments near
// the edges of what each reading accepts.
import fc from "fast-check";
import { describe, expect, test } from "vitest";
import { ColumnUtility } from "../../../src/engine/data/data/ColumnUtility.js";
import { ColumnId } from "../../../src/engine/identifiers/id/ColumnId.js";
import { NumberInfo } from "../../../src/engine/types/data/datatype/NumberInfo.js";
import { TypeManager } from "../../../src/engine/types/data/datatype/TypeManager.js";
import { UnitManager } from "../../../src/engine/types/data/unit/UnitManager.js";
import { TaggedValue } from "../../../src/engine/utility/utility/TaggedValue.js";
import type { Unit } from "../../../src/engine/types/data/unit/Unit.js";
import { PlainDataLine } from "../../../src/engine/data/data/PlainDataLine.js";
import { javaTrim } from "../../../src/engine/java/JavaString.js";
import type { DataParser2 } from "../../../src/engine/parsers/generated/DataParser2.js";
import { DataType } from "../../../src/engine/types/data/datatype/DataType.js";
import { DateTimeInfo } from "../../../src/engine/types/data/datatype/DateTimeInfo.js";
import { Either } from "../../../src/engine/utility-adt/utility/adt/Either.js";
import { UserException } from "../../../src/engine/utility-error/error/UserException.js";
import { Utility } from "../../../src/engine/utility/utility/Utility.js";
import type { Value } from "../../../src/engine/utility/utility/Value.js";

interface Kind
{
    readonly antlr: (p: DataParser2) => Either<string, Value>;
    readonly plain: (line: PlainDataLine) => Value | null;
    readonly fragments: readonly string[];
}

const temporal = (type: DateTimeInfo.DateTimeType, fragments: readonly string[]): Kind =>
{
    const info = new DateTimeInfo(type);
    return { antlr: p => info.parse(p), plain: line => line.temporal(info), fragments };
};

// Optional (Optional (Number)), and a type with a text, a spaced name, and names which start others
const num = DataType.number(NumberInfo.DEFAULT);
const manager = new TypeManager(new UnitManager());
const optional = (inner: DataType): DataType => manager.getMaybeType().instantiate([Either.right<Unit, DataType>(inner)], manager);
const tagged = (type: DataType, fragments: readonly string[]): Kind =>
{
    // The reader which loading uses, for a column of the type:
    const maker = ColumnUtility.makeImmediateColumn(type, new ColumnId("C"), new TaggedValue(0, null, manager.getMaybeType()));
    return { antlr: p => DataType.loadSingleItem(type, p, false), plain: line => maker.readPlain(line), fragments };
};
const OPTIONAL_FRAGMENTS = ["None", "Is (5)", "Is(5)", "Is ( -1.5 ) ", "Is (Is (3))", "Is (None)", "Nonesuch", "None x", "Is 5", "Is (5", "Is ()", "Is (5))", "Is (true)", "IsNone", "Is\t(\t2\t)", '"None"', "Is (@INVALID \"x\")", "none"];

const KINDS: readonly Kind[] = [
    { antlr: p => DataType.loadNumber(p), plain: line => line.number(), fragments: ["0", "12", "-12.345", "+5", "-0", "1.", "1.5.3", "-", ".5", "1e5", "007", "12abc", "１２", "- 5", "99999999999999999999", "1.0", "1.50", "+-1"] },
    { antlr: p => DataType.loadString(p), plain: line => line.string(), fragments: ['"abc"', '"a^qb"', '"a^xb"', '"^"', '""', '"a\tb"', '"unterminated', '"é"', "abc", '"a" x', '"a""b"', '"^n^r^t^a^c"'] },
    { antlr: p => DataType.loadBool(p), plain: line => line.bool(), fragments: ["true", "false", "TRUE", "truex", "true x", "fals", "true_", "false1"] },
    temporal(DateTimeInfo.DateTimeType.YEARMONTHDAY, ["1990-01-01", "2020-13-01", "1990-1-1", "1990-01-01x", "99999-01-01", "1990-01", "1990-02-30", "0001-01-01"]),
    temporal(DateTimeInfo.DateTimeType.YEARMONTH, ["1990-01", "1990-1", "1990-13", "1990-01-01", "2000-12"]),
    temporal(DateTimeInfo.DateTimeType.TIMEOFDAY, ["10:00:00", "10:00:00.5", "10:00:00.", "25:00:00", "1:2:3", "10:00", "23:59:59.999999999"]),
    temporal(DateTimeInfo.DateTimeType.DATETIME, ["1990-01-01 10:00:00", "1990-01-0110:00:00", "1990-01-01\t10:00:00.123", "1990-01-01  10:00:00", "1990-01-01", "1990-01-01 10:00:00Z"]),
    tagged(optional(num), OPTIONAL_FRAGMENTS),
    tagged(optional(optional(num)), OPTIONAL_FRAGMENTS),
    tagged(optional(DataType.TEXT), ['Is ("a, b)")', 'Is("")', "Is (abc)", "None"]),
];
const NOISE = ["", " ", "\t", '@INVALID "x"', ",", "x", "(", "^", " "];
const SEPARATORS = [" , ", ",", " ,", ", ", "\t,\t", " ", ",,", ""];

// ANTLR's values for the line (as DataSource loads it), or null if it fails (or the error, if not a
// UserException, when asked for)
function antlr(kinds: readonly Kind[], line: string): Value[] | null;
function antlr(kinds: readonly Kind[], line: string, otherError: true): Value[] | Error | null;
function antlr(kinds: readonly Kind[], line: string, otherError = false): Value[] | Error | null
{
    const values: Either<string, Value>[] = [];
    try
    {
        Utility.loadData([line], p =>
        {
            for (let i = 0; i < kinds.length; i++)
            {
                if (i !== 0)
                    p.comma();
                values.push(kinds[i]!.antlr(p));
            }
        });
    }
    catch (e)
    {
        return otherError && !(e instanceof UserException) ? e as Error : null;
    }
    if (values.length !== kinds.length)
        return null;
    return values.map(v => v.either<Value | null>(_ => null, v => v)).some(v => v === null) ? null : values.map(v => v.getRight("valid"));
}

// The plain reading of the line (as DataSource.loadPlainRow reads it), or null where it leaves it to ANTLR
function plain(kinds: readonly Kind[], line: string): Value[] | null
{
    const reader = new PlainDataLine(line);
    const values: Value[] = [];
    try
    {
        reader.skipSpaces();
        for (let i = 0; i < kinds.length; i++)
        {
            if (i !== 0 && !reader.comma())
                return null;
            const value = kinds[i]!.plain(reader);
            if (value === null)
                return null;
            values.push(value);
        }
    }
    catch (e)
    {
        if (!(e instanceof UserException))
            throw e;
        return null;
    }
    return reader.end() ? values : null;
}

function expectSame(kinds: readonly Kind[], line: string): boolean
{
    let p: Value[] | null;
    try
    {
        p = plain(kinds, line);
    }
    catch (e)
    {
        // Any other error (such as Java's InternalException for a year-month of month 13, which the
        // conversion both share gives) must be ANTLR's too
        const a = antlr(kinds, line, true);
        expect(a, JSON.stringify(line)).toBeInstanceOf(Error);
        expect((a as Error).message, JSON.stringify(line)).toBe((e as Error).message);
        return false;
    }
    if (p === null)
        return false;
    const a = antlr(kinds, line);
    expect(a, JSON.stringify(line)).not.toBeNull();
    for (let i = 0; i < p.length; i++)
    {
        expect(typeof p[i], JSON.stringify(line)).toBe(typeof a![i]);
        expect(Utility.compareValues(p[i]!, a![i]!), JSON.stringify(line)).toBe(0);
        expect(String(p[i]), JSON.stringify(line)).toBe(String(a![i]));
    }
    return true;
}

describe("PlainDataLine", () =>
{
    test("reads the commonest lines", () =>
    {
        const kinds = [KINDS[0]!, KINDS[1]!, KINDS[0]!, KINDS[3]!, KINDS[2]!];
        expect(expectSame(kinds, '0 , "G1" , -1.5 , 1990-01-01 , true\n')).toBe(true);
        expect(expectSame([KINDS[4]!, KINDS[5]!, KINDS[6]!], "2000-12,10:00:00.5\t,  1990-01-01 10:00:00\n")).toBe(true);
    });

    test("reads tagged values", () =>
    {
        const kinds = KINDS.slice(-3);
        expect(expectSame(kinds, 'Is (5) , Is (Is (3)),None\n')).toBe(true);
        expect(expectSame(kinds, 'None , Is ( None ) , Is ("a, b)")\n')).toBe(true);
    });

    test("gives ANTLR's values wherever it reads a line", () =>
    {
        const fragment = (kind: Kind) => fc.oneof({ weight: 4, arbitrary: fc.constantFrom(...kind.fragments) }, { weight: 1, arbitrary: fc.constantFrom(...NOISE, ...KINDS.flatMap(k => k.fragments)) });
        const line = fc.array(fc.constantFrom(...KINDS), { minLength: 1, maxLength: 4 }).chain(kinds => fc.tuple(
            fc.constant(kinds),
            fc.tuple(...kinds.map(k => fragment(k))),
            fc.array(fc.oneof({ weight: 5, arbitrary: fc.constantFrom(" , ", ",") }, { weight: 1, arbitrary: fc.constantFrom(...SEPARATORS) }), { minLength: kinds.length, maxLength: kinds.length }),
            fc.oneof({ weight: 5, arbitrary: fc.constant("") }, { weight: 1, arbitrary: fc.constantFrom(...NOISE) }),
        ));
        let read = 0;
        fc.assert(fc.property(line, ([kinds, items, separators, trailing]) =>
        {
            const text = items.map((item, i) => (i === 0 ? "" : separators[i]!) + item).join("") + trailing;
            // (As Utility.getDetailLines gives the lines)
            if (expectSame(kinds, javaTrim(text) + "\n"))
                read += 1;
        }), { numRuns: 3000 });
        // (So that the comparison is not empty)
        expect(read).toBeGreaterThan(150);
    });
});
