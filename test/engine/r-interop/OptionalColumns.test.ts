// (Not in Java.)  Columns of an Optional type, with some values missing, sent to R and back: as they
// are, through an RDS file, and through R itself (in webR).  ConvertToR gives R a vector with NA (to R)
// for each missing value, and ConvertFromR gives back an Optional column with None there.  Java's
// generator of R-compatible tables (GenRCompatibleRecordSet, which TestRLoadSave's testRoundTrip
// uses) never makes such a column, so nothing else runs ConvertToR's code for them.
import { beforeAll, describe, expect, test } from "vitest";
import type { ExpressionIdentifier } from "../../../src/engine/anns/Annotations.js";
import { ColumnUtility } from "../../../src/engine/data/data/ColumnUtility.js";
import { EditableRecordSet } from "../../../src/engine/data/data/EditableRecordSet.js";
import type { RecordSet } from "../../../src/engine/data/data/RecordSet.js";
import { ColumnId } from "../../../src/engine/identifiers/id/ColumnId.js";
import { Decimal } from "../../../src/engine/java/JavaBigDecimal.js";
import { JavaFile } from "../../../src/engine/java/JavaFile.js";
import { LocalDate, LocalDateTime, LocalTime, YearMonth, ZonedDateTime, ZoneId } from "../../../src/engine/java/time/JavaTime.js";
import { ConvertFromR } from "../../../src/engine/r-interop/rinterop/ConvertFromR.js";
import { ConvertToR } from "../../../src/engine/r-interop/rinterop/ConvertToR.js";
import { RRead } from "../../../src/engine/r-interop/rinterop/RRead.js";
import type { RValue } from "../../../src/engine/r-interop/rinterop/RValue.js";
import { RWrite } from "../../../src/engine/r-interop/rinterop/RWrite.js";
import { WebRSession } from "../../../src/engine/r-interop/rinterop/WebRSession.js";
import { DataType, TagType } from "../../../src/engine/types/data/datatype/DataType.js";
import { DataTypeUtility } from "../../../src/engine/types/data/datatype/DataTypeUtility.js";
import { DateTimeInfo } from "../../../src/engine/types/data/datatype/DateTimeInfo.js";
import { TypeManager } from "../../../src/engine/types/data/datatype/TypeManager.js";
import type { Unit } from "../../../src/engine/types/data/unit/Unit.js";
import { UnitManager } from "../../../src/engine/types/data/unit/UnitManager.js";
import type { JellyType } from "../../../src/engine/types/jellytype/JellyType.js";
import { Either } from "../../../src/engine/utility-adt/utility/adt/Either.js";
import { TaggedValue } from "../../../src/engine/utility/utility/TaggedValue.js";
import type { Value } from "../../../src/engine/utility/utility/Value.js";
import { configureWebR } from "../tests-gui-r/fixtures/webR.js";

const R_TIMEOUT = 300_000;
const ROWS = 3;

const id = (s: string): ExpressionIdentifier => s as ExpressionIdentifier;
const date = (t: DateTimeInfo.DateTimeType): DataType => DataType.date(new DateTimeInfo(t));

// Each column's inner type, and its values (null for None).  (The dates and times are whole
// numbers of seconds, and the dates and times whole quarters of a day, which R's doubles hold
// exactly as days.)
function columns(tm: TypeManager): [string, DataType, (Value | null)[]][]
{
    const colour = tm.registerTaggedType(id("Colour"), [], [new TagType<JellyType>(id("Red"), null), new TagType<JellyType>(id("Green"), null)])!;
    return [
        ["Num", DataType.NUMBER, [new Decimal("1.5"), null, new Decimal(-3)]],
        ["Txt", DataType.TEXT, [null, "hi", ""]],
        ["Ok", DataType.BOOLEAN, [true, null, false]],
        ["Day", date(DateTimeInfo.DateTimeType.YEARMONTHDAY), [LocalDate.of(2021, 3, 4), LocalDate.of(1960, 1, 1), null]],
        ["Month", date(DateTimeInfo.DateTimeType.YEARMONTH), [null, YearMonth.of(2020, 2), YearMonth.of(1999, 12)]],
        ["Time", date(DateTimeInfo.DateTimeType.TIMEOFDAY), [LocalTime.of(13, 45, 10), null, LocalTime.of(0, 0, 1)]],
        ["When", date(DateTimeInfo.DateTimeType.DATETIME), [LocalDateTime.of(2005, 10, 21, 18, 0, 0, 0), null, LocalDateTime.of(1969, 12, 31, 6, 0, 0, 0)]],
        ["Zoned", date(DateTimeInfo.DateTimeType.DATETIMEZONED), [null, ZonedDateTime.of(2005, 10, 21, 18, 0, 0, 0, ZoneId.of("UTC")), ZonedDateTime.of(2001, 1, 2, 6, 0, 0, 0, ZoneId.of("UTC"))]],
        ["Colour", colour.instantiate([], tm), [new TaggedValue(1, null, colour), null, new TaggedValue(0, null, colour)]],
    ];
}

function table(tm: TypeManager): RecordSet
{
    const optional = (inner: DataType): DataType => tm.getMaybeType().instantiate([Either.right<Unit, DataType>(inner)], tm);
    return new EditableRecordSet(columns(tm).map(([name, inner, values]) =>
        ColumnUtility.makeImmediateColumn(optional(inner), new ColumnId(name), values.map(v => Either.right<string, Value>(v === null ? tm.maybeMissing() : tm.maybePresent(v))), tm.maybeMissing())), () => ROWS);
}

// Each column, as "type: value ; value ; value"
function shown(rs: RecordSet): Record<string, string>
{
    return Object.fromEntries(rs.getColumns().map(c => [c.getName().getRaw(), c.getType().getType().toString().replace(/ <[^<>]*(<[^<>]*>[^<>]*)*>$/, "") + ": " + Array.from({ length: ROWS }, (_x, i) => DataTypeUtility.valueToString(c.getType().getCollapsed(i))).join(" ; ")]));
}

describe("Optional columns to R and back", () =>
{
    beforeAll(() => configureWebR());

    test.each(["as they are", "through an RDS file", "through R"])("%s", async route =>
    {
        const tm = new TypeManager(new UnitManager());
        const asR = ConvertToR.convertTableToR(table(tm), ConvertFromR.TableType.DATA_FRAME);
        let back: RValue = asR;
        if (route === "through an RDS file")
            back = RRead.readRData(new JavaFile("/t.rds", RWrite.writeRData(asR)));
        else if (route === "through R")
            back = await WebRSession.run({ rExpression: "t", packages: [], tables: [["t", RWrite.writeRData(asR)]] });
        const got = shown(ConvertFromR.convertRToTable(tm, back, false)[0]!.getSecond());
        expect(Object.keys(got)).toEqual(columns(tm).map(c => c[0]));
        expect(got["Num"]).toBe("Optional(Number): Is(1.5) ; None ; Is(-3)");
        expect(got["Txt"]).toBe("Optional(Text): None ; Is(\"hi\") ; Is(\"\")");
        expect(got["Ok"]).toBe("Optional(Boolean): Is(true) ; None ; Is(false)");
        expect(got["Day"]).toBe("Optional(Date): Is(2021-03-04) ; Is(1960-01-01) ; None");
        // R has no year and month, or time of day: they are the month's first day, and seconds
        expect(got["Month"]).toBe("Optional(Date): None ; Is(2020-02-01) ; Is(1999-12-01)");
        expect(got["Time"]).toBe("Optional(Number): Is(49510) ; None ; Is(1)");
        expect(got["When"]).toBe("Optional(DateTime): Is(2005-10-21 18:00:00) ; None ; Is(1969-12-31 06:00:00)");
        // (Each moment, in UTC, the zone the values were in)
        expect(got["Zoned"]).toMatch(/^Optional\(DateTime(Zoned)?\): None ; Is\(2005-10-21 18:00:00( UTC)?\) ; Is\(2001-01-02 06:00:00( UTC)?\)$/);
        // A type of tags without values is a factor, with its tags as the levels:
        expect(got["Colour"]).toBe("Optional(Colour <Red | Green>): Is(Green) ; None ; Is(Red)");
    }, R_TIMEOUT);

    test("in R, each missing value is NA", async () =>
    {
        const tm = new TypeManager(new UnitManager());
        const rds = RWrite.writeRData(ConvertToR.convertTableToR(table(tm), ConvertFromR.TableType.TIBBLE));
        const result = await WebRSession.run({ rExpression: "data.frame(column = names(t), na = vapply(t, function(c) paste(is.na(c), collapse = ' '), ''))", packages: [], tables: [["t", rds]] });
        const rs = ConvertFromR.convertRToTable(tm, result, false)[0]!.getSecond();
        const na = Object.fromEntries(Array.from({ length: rs.getLength() }, (_x, i) => rs.getColumns().map(c => c.getType().getCollapsed(i) as string)));
        expect(na).toEqual(Object.fromEntries(columns(tm).map(([name, _type, values]) => [name, values.map(v => v === null ? "TRUE" : "FALSE").join(" ")])));
    }, R_TIMEOUT);
});
