// Tests for Java bugs that the port fixes (each marked with a PORT-NOTE in the source).
import { beforeAll, describe, expect, test } from "vitest";
import type { ExpressionIdentifier } from "../../../src/engine/anns/Annotations.js";
import { ColumnUtility } from "../../../src/engine/data/data/ColumnUtility.js";
import { EditableRecordSet } from "../../../src/engine/data/data/EditableRecordSet.js";
import { ColumnId } from "../../../src/engine/identifiers/id/ColumnId.js";
import { Decimal } from "../../../src/engine/java/JavaBigDecimal.js";
import { LocalDate, LocalDateTime, LocalTime, YearMonth, ZonedDateTime, ZoneId } from "../../../src/engine/java/time/JavaTime.js";
import { DefaultRVisitor } from "../../../src/engine/r-interop/rinterop/DefaultRVisitor.js";
import { ConvertFromR } from "../../../src/engine/r-interop/rinterop/ConvertFromR.js";
import { ConvertToR } from "../../../src/engine/r-interop/rinterop/ConvertToR.js";
import { RExecution } from "../../../src/engine/r-interop/rinterop/RExecution.js";
import { RUtility } from "../../../src/engine/r-interop/rinterop/RUtility.js";
import type { RValue } from "../../../src/engine/r-interop/rinterop/RValue.js";
import type { RVisitor } from "../../../src/engine/r-interop/rinterop/RVisitor.js";
import { RWrite } from "../../../src/engine/r-interop/rinterop/RWrite.js";
import { WebRSession } from "../../../src/engine/r-interop/rinterop/WebRSession.js";
import type { JellyType } from "../../../src/engine/types/jellytype/JellyTypes.js";
import { DataType, TagType } from "../../../src/engine/types/data/datatype/DataType.js";
import { DataTypeUtility } from "../../../src/engine/types/data/datatype/DataTypeUtility.js";
import { DateTimeInfo } from "../../../src/engine/types/data/datatype/DateTimeInfo.js";
import { TypeManager } from "../../../src/engine/types/data/datatype/TypeManager.js";
import type { Unit } from "../../../src/engine/types/data/unit/Unit.js";
import { UnitManager } from "../../../src/engine/types/data/unit/UnitManager.js";
import { Either } from "../../../src/engine/utility-adt/utility/adt/Either.js";
import { TaggedValue } from "../../../src/engine/utility/utility/TaggedValue.js";
import type { Value } from "../../../src/engine/utility/utility/Value.js";
import { configureWebR } from "../tests-gui-r/fixtures/webR.js";

describe("Java bug fixes", () =>
{
    // Java's ConvertFromR.getTaggedTypeForFactors tried the same type name 100 times, so a factor
    // couldn't be imported if a type with that name but different tags already existed.
    test("factor whose type name is taken", () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        typeManager.registerTaggedType("a 2" as ExpressionIdentifier, [], [new TagType<JellyType>("a" as ExpressionIdentifier, null), new TagType<JellyType>("c" as ExpressionIdentifier, null)]);
        const factor: RValue = {
            visit<T>(visitor: RVisitor<T>): T
            {
                return visitor.visitFactorList([1, 2, 1], ["a", "b"]);
            },
        };
        const converted = ConvertFromR.convertRToTypedValueList(typeManager, factor);
        expect(converted.getFirst().toString()).toBe("a 2 1 <a | b>");
        expect(converted.getSecond().length).toBe(3);
    });

    // Java's RUtility.dateVector put a time before 1970 with a fraction of a second out by twice
    // that fraction.  (These are the times R gives for these numbers of days.)
    test.each([
        [-0.25 / 86400, "1969-12-31T23:59:59.750"],
        [-1.5 / 86400, "1969-12-31T23:59:58.500"],
        [-2.75 / 86400, "1969-12-31T23:59:57.250"],
    ])("date-time of %d days", (days, expected) =>
    {
        const converted = ConvertFromR.convertRToTypedValueList(new TypeManager(new UnitManager()), RUtility.dateVector([days], null));
        expect(String(converted.getSecond()[0])).toBe(expected);
    });

    // Java's RRead read R's compact ("ALTREP") vectors wrongly.  It ignored their attributes (so a
    // sorted Date vector, which R keeps as a wrapper with the class, came back as numbers, and a factor
    // as numbers); read a wrapped integer vector as its wrapper's whole state (a list, so a data frame
    // column of one was wrong); read a compact integer sequence as doubles; and read a deferred string
    // (what as.character of numbers gives) as the text "Unsupported base#deferred_string".  Each
    // expression here gives one of these, as R (webR) saves it.
    describe("R's compact vectors", () =>
    {
        beforeAll(() => configureWebR());

        const read = async (rExpression: string): Promise<{ type: string, values: unknown[] }> =>
        {
            const typeManager = new TypeManager(new UnitManager());
            const column = ConvertFromR.convertRToTable(typeManager, await RExecution.runRExpressionNow(rExpression), false)[0]!.getSecond().getColumns()[0]!;
            return { type: column.getType().getType().toString(), values: Array.from({ length: column.getLength() }, (_, i) => column.getType().getCollapsed(i)) };
        };
        const strings = (values: unknown[]): string[] => values.map(v => v instanceof TaggedValue ? v.getTagName() + (v.getInner() === null ? "" : " " + String(v.getInner())) : String(v));

        test.each([
            // A deferred string, of doubles (scipen as it was), and of a compact integer sequence:
            ["as.character(c(1.5, 2, NA, 1e5, 1/3))", ["Is 1.5", "Is 2", "None", "Is 1e+05", "Is 0.333333333333333"]],
            ["{ options(scipen = 5); as.character(c(1e5, 1e-5)) }", ["100000", "0.00001"]],
            ["as.character(1:3)", ["1", "2", "3"]],
            // A compact integer sequence, and a wrapped integer vector:
            ["1:4", ["1", "2", "3", "4"]],
            ["sort(c(3L, 1L, 2L))", ["1", "2", "3"]],
            ["data.frame(a = sort(c(3L, 1L, 2L)), b = 1:3)", ["1", "2", "3"]],
            // Wrapped vectors with attributes: a Date, a factor, names:
            ["{ x <- sort(c(18264, 18262, 18263)); class(x) <- 'Date'; x }", ["2020-01-01", "2020-01-02", "2020-01-03"]],
            ["{ x <- sort(c(2L, 1L, 2L)); attr(x, 'levels') <- c('a', 'b'); class(x) <- 'factor'; x }", ["a", "b", "b"]],
            ["{ x <- sort(c(3, 1, 2)); names(x) <- c('a', 'b', 'c'); x }", ["1", "2", "3"]],
        ])("%s", async (rExpression, expected) =>
        {
            expect(strings((await read(rExpression)).values)).toEqual(expected);
        }, 120_000);

        test("a compact integer sequence is integers", async () =>
        {
            const isInts = (await RExecution.runRExpressionNow("1:4")).visit(new class extends DefaultRVisitor<boolean>
            {
                public override visitIntList(): boolean
                {
                    return true;
                }
            }(false));
            expect(isInts).toBe(true);
        }, 120_000);
    });
    // Tables sent to R (by an R transformation, or exported as .rds): what R has, and what comes back
    describe("Sending to R", () =>
    {
        beforeAll(() => configureWebR());

        type Columns = [string, DataType, (Value | null)[]][];
        const date = (t: DateTimeInfo.DateTimeType): DataType => DataType.date(new DateTimeInfo(t));

        // The table of these columns (each null value None, in an Optional column), as R data
        const toR = (tm: TypeManager, columns: Columns, optional: boolean): Uint8Array =>
        {
            const typeOf = (inner: DataType): DataType => optional ? tm.getMaybeType().instantiate([Either.right<Unit, DataType>(inner)], tm) : inner;
            const valueOf = (v: Value | null): Value => !optional ? v! : v === null ? tm.maybeMissing() : tm.maybePresent(v);
            const length = columns[0]![2].length;
            const rs = new EditableRecordSet(columns.map(([name, inner, values]) => ColumnUtility.makeImmediateColumn(typeOf(inner), new ColumnId(name), values.map(v => Either.right<string, Value>(valueOf(v))), valueOf(values[0]!))), () => length);
            return RWrite.writeRData(ConvertToR.convertTableToR(rs, ConvertFromR.TableType.DATA_FRAME));
        };
        // The text R gives for rExpression, with the table as t
        const inR = async (tm: TypeManager, columns: Columns, optional: boolean, rExpression: string): Promise<string> =>
            RUtility.getStringNN(RUtility.getListItem(await WebRSession.run({ rExpression, packages: [], tables: [["t", toR(tm, columns, optional)]] }), 0));
        // The table, back from R: each column's type and values
        const back = async (tm: TypeManager, columns: Columns, optional: boolean): Promise<string[]> =>
        {
            const rs = ConvertFromR.convertRToTable(tm, await WebRSession.run({ rExpression: "t", packages: [], tables: [["t", toR(tm, columns, optional)]] }), false)[0]!.getSecond();
            // (Without an Optional type's tags)
            return rs.getColumns().map(c => c.getType().getType().toString().replace(/ <None \| Is:.*>$/, "") + ": " + Array.from({ length: rs.getLength() }, (_x, i) => DataTypeUtility.valueToString(c.getType().getCollapsed(i))).join(" ; "));
        };

        // Java's RWrite named a factor's "levels" attribute by a string rather than a symbol, and gave
        // it no class, so R had a type of tags without values (such as iris's Species) as plain
        // integers: levels() was NULL, as.character gave numbers, and comparing with a tag's name was
        // FALSE.
        test.each([false, true])("tags without values are a factor (Optional: %s)", async optional =>
        {
            const tm = new TypeManager(new UnitManager());
            const colour = tm.registerTaggedType("Colour" as ExpressionIdentifier, [], [new TagType<JellyType>("Red" as ExpressionIdentifier, null), new TagType<JellyType>("Green" as ExpressionIdentifier, null)])!;
            const columns: Columns = [["C", colour.instantiate([], tm), [new TaggedValue(1, null, colour), new TaggedValue(0, null, colour), new TaggedValue(1, null, colour)]]];
            expect(await inR(tm, columns, optional, "{ x <- t$C; paste(c(class(x), levels(x), as.character(x), x == 'Green'), collapse = ' ') }"))
                .toBe("factor Red Green Green Red Green TRUE FALSE TRUE");
        }, 120_000);

        // Java marked no vector with a class as an object (only the table), and R's built-in generic
        // functions look for methods only for objects: as.character of a date gave its number of
        // days, and [ dropped its class (giving numbers).
        test("a date is an object", async () =>
        {
            const tm = new TypeManager(new UnitManager());
            const columns: Columns = [["D", date(DateTimeInfo.DateTimeType.YEARMONTHDAY), [LocalDate.of(2021, 3, 4), LocalDate.of(1999, 12, 31)]]];
            expect(await inR(tm, columns, false, "paste(c(is.object(t$D), as.character(t$D), class(t$D[2]), format(t$D[2])), collapse = ' ')"))
                .toBe("TRUE 2021-03-04 1999-12-31 Date 1999-12-31");
        }, 120_000);

        // Java gave R a date-time without a zone as a Date holding a fraction of a day: R showed only
        // the day, and it came back a few nanoseconds out (18:47:22 as 18:47:22.000000041).  In an
        // Optional column, a date-time with a zone did the same, losing its zone.
        test.each([
            [false, DateTimeInfo.DateTimeType.DATETIME, [LocalDateTime.of(2005, 10, 21, 18, 47, 22, 0), LocalDateTime.of(1969, 12, 31, 23, 59, 59, 500_000_000)],
                "POSIXct POSIXt  2005-10-21 18:47:22.000 1969-12-31 23:59:59.500", "DateTime: 2005-10-21 18:47:22 ; 1969-12-31 23:59:59.5"],
            [true, DateTimeInfo.DateTimeType.DATETIME, [LocalDateTime.of(2005, 10, 21, 18, 47, 22, 0), null],
                "POSIXct POSIXt  2005-10-21 18:47:22.000 NA", "Optional(DateTime): Is(2005-10-21 18:47:22) ; None"],
            [true, DateTimeInfo.DateTimeType.DATETIMEZONED, [null, ZonedDateTime.of(2005, 10, 21, 18, 47, 22, 0, ZoneId.of("Europe/Paris"))],
                "POSIXct Europe/Paris NA 2005-10-21 18:47:22.000", "Optional(DateTimeZoned): None ; Is(2005-10-21 18:47:22 Europe/Paris)"],
        ] as const)("a date-time (Optional: %s, %s)", async (optional, type, values, rHas, backAs) =>
        {
            const tm = new TypeManager(new UnitManager());
            const columns: Columns = [["W", date(type), [...values]]];
            expect(await inR(tm, columns, optional, "{ x <- t$W; paste(c(class(x)[1:min(2, length(class(x)))], if (is.null(attr(x, 'tzone'))) '' else attr(x, 'tzone'), format(x, '%Y-%m-%d %H:%M:%OS3')), collapse = ' ') }"))
                .toBe(rHas);
            expect(await back(tm, columns, optional)).toEqual([backAs]);
        }, 120_000);

        // Java wrote each missing value in an Optional number, date or time as NaN, which R took as
        // NaN rather than NA (is.na was TRUE, but R showed NaN).
        test("missing values are NA", async () =>
        {
            const tm = new TypeManager(new UnitManager());
            const columns: Columns = [
                ["Num", DataType.NUMBER, [new Decimal("1.5"), null]],
                ["Day", date(DateTimeInfo.DateTimeType.YEARMONTHDAY), [null, LocalDate.of(2021, 3, 4)]],
                ["Month", date(DateTimeInfo.DateTimeType.YEARMONTH), [YearMonth.of(2020, 2), null]],
                ["Time", date(DateTimeInfo.DateTimeType.TIMEOFDAY), [null, LocalTime.of(13, 45, 10)]],
                ["When", date(DateTimeInfo.DateTimeType.DATETIME), [LocalDateTime.of(2005, 10, 21, 18, 0, 0, 0), null]],
                ["Zoned", date(DateTimeInfo.DateTimeType.DATETIMEZONED), [null, ZonedDateTime.of(2005, 10, 21, 18, 0, 0, 0, ZoneId.of("UTC"))]],
            ];
            expect(await inR(tm, columns, true, "paste(vapply(t, function(c) paste(is.na(c), is.nan(unclass(c)), collapse = ' '), ''), collapse = ' | ')"))
                .toBe(columns.map(([_name, _type, values]) => values.map(v => (v === null ? "TRUE" : "FALSE") + " FALSE").join(" ")).join(" | "));
            expect(await inR(tm, columns, true, "paste(format(t$Num), collapse = ' ')")).toBe("1.5  NA");
        }, 120_000);
    });
});
