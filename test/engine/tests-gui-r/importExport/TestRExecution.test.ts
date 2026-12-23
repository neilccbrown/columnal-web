// Port of test.importExport.TestRExecution (tests-gui-r).  The test doesn't use the GUI, so it is a
// Vitest engine test (see ENGINE_TESTS_IN_GUI_MODULES in scripts/port-status.ts).  R runs in webR
// (in Node), through RExecution.runRExpressionNow: Java's runRExpression waited for R, which the
// engine's runRExpression doesn't (see RExecution), so these tests wait for R as Java's did.
import { beforeAll, describe, test } from "vitest";
import type { ExpressionIdentifier } from "../../../../src/engine/anns/Annotations.js";
import type { EditableColumn } from "../../../../src/engine/data/data/EditableColumn.js";
import { KnownLengthRecordSet } from "../../../../src/engine/data/data/KnownLengthRecordSet.js";
import { MemoryArrayColumn } from "../../../../src/engine/data/data/MemoryArrayColumn.js";
import { MemoryNumericColumn } from "../../../../src/engine/data/data/MemoryNumericColumn.js";
import { MemoryStringColumn } from "../../../../src/engine/data/data/MemoryStringColumn.js";
import type { RecordSet } from "../../../../src/engine/data/data/RecordSet.js";
import { ColumnId } from "../../../../src/engine/identifiers/id/ColumnId.js";
import { type Decimal, parseBigDecimal } from "../../../../src/engine/java/JavaBigDecimal.js";
import { javaEquals } from "../../../../src/engine/java/JavaObject.js";
import { ConvertFromR } from "../../../../src/engine/r-interop/rinterop/ConvertFromR.js";
import { RExecution } from "../../../../src/engine/r-interop/rinterop/RExecution.js";
import { RPrettyPrint } from "../../../../src/engine/r-interop/rinterop/RPrettyPrint.js";
import { WebRSession } from "../../../../src/engine/r-interop/rinterop/WebRSession.js";
import { DataType, SpecificDataTypeVisitor } from "../../../../src/engine/types/data/datatype/DataType.js";
import { DataTypeUtility } from "../../../../src/engine/types/data/datatype/DataTypeUtility.js";
import { NumberInfo } from "../../../../src/engine/types/data/datatype/NumberInfo.js";
import { TypeManager } from "../../../../src/engine/types/data/datatype/TypeManager.js";
import { UnitManager } from "../../../../src/engine/types/data/unit/UnitManager.js";
import { Either } from "../../../../src/engine/utility-adt/utility/adt/Either.js";
import { UserException } from "../../../../src/engine/utility-error/error/UserException.js";
import { TaggedValue } from "../../../../src/engine/utility/utility/TaggedValue.js";
import { ListEx, RecordMap } from "../../../../src/engine/utility/utility/Utility.js";
import type { Value } from "../../../../src/engine/utility/utility/Value.js";
import { assertEquals, assertTrue, fail } from "../../../support/junit.js";
import { TBasicUtil } from "../../tests-basic/fixtures/data/TBasicUtil.js";
import { configureWebR } from "../fixtures/webR.js";

// Installing tibble (the first time) and loading it take a while in Node:
const R_TIMEOUT = 120_000;

// Relative comparison, as R's floating-point results can differ in the last digits between builds:
function assertNumbersClose(expected: readonly number[], actual: readonly number[]): void
{
    assertEquals(expected.length, actual.length);
    for (let i = 0; i < expected.length; i++)
    {
        assertTrue("Expected " + expected[i] + " but found " + actual[i], Math.abs(expected[i]! - actual[i]!) <= Math.abs(expected[i]!) * 1e-9);
    }
}

describe("TestRExecution", () =>
{
    beforeAll(() => configureWebR());

    test("testSimple", async () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        const column = ConvertFromR.convertRToTable(typeManager, await RExecution.runRExpressionNow("c(6, 8)"), false)[0]!.getSecond().getColumns()[0]!;
        TBasicUtil.assertValueListEqual("Column", [d("6"), d("8")], TBasicUtil.getAllCollapsedDataValid(column.getType(), column.getLength()));
    }, R_TIMEOUT);

    test("testSimple2", async () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        const column = ConvertFromR.convertRToTable(typeManager, await RExecution.runRExpressionNow("seq(1,10,2)"), false)[0]!.getSecond().getColumns()[0]!;
        TBasicUtil.assertValueListEqual("Column", [d("1"), d("3"), d("5"), d("7"), d("9")], TBasicUtil.getAllCollapsedDataValid(column.getType(), column.getLength()));
    }, R_TIMEOUT);

    test("testSimple3", async () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        const column = ConvertFromR.convertRToTable(typeManager, await RExecution.runRExpressionNow("\"Möøõsę!\""), false)[0]!.getSecond().getColumns()[0]!;
        TBasicUtil.assertValueListEqual("Column", ["Möøõsę!"], TBasicUtil.getAllCollapsedDataValid(column.getType(), column.getLength()));
    }, R_TIMEOUT);

    // PORT-NOTE: Java's expression is 4611686018427387904L, too large for an R integer, which R reads as
    // the double 4611686018427387904 (with a warning, "non-integer value ... qualified with L; using
    // numeric value"), so the test checks a large double.  webR (0.6.1, R 4.6.0) has a bug here: it
    // reads any whole number outside the integer range written with L (such as 3000000000L) as the
    // integer 2147483647, with no warning (as.integer is right).  So the literal is written without the
    // L, which gives the double that Java's R gave.
    // PORT-NOTE: Java expected 4611686018427387900, from Double.toString before Java 19
    // ("4.6116860184273879E18"); since Java 19 it is the shortest decimal, "4.611686018427388E18" (Java 21
    // gives 4611686018427388000), which the port follows (JavaDouble.ts).
    test("testSimple4", async () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        const column = ConvertFromR.convertRToTable(typeManager, await RExecution.runRExpressionNow("4611686018427387904"), false)[0]!.getSecond().getColumns()[0]!;
        TBasicUtil.assertValueListEqual("Column", [d("4611686018427388000")], TBasicUtil.getAllCollapsedDataValid(column.getType(), column.getLength()));
    }, R_TIMEOUT);

    test("testRecord", async () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        const column = ConvertFromR.convertRToTable(typeManager, await RExecution.runRExpressionNow("list(x=5, y= 7)"), false)[0]!.getSecond().getColumns()[0]!;
        TBasicUtil.assertValueListEqual("Column", [record({ x: d("5"), y: d("7") })], TBasicUtil.getAllCollapsedDataValid(column.getType(), column.getLength()));
    }, R_TIMEOUT);

    test("testRecord2", async () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        const expected = [record({ x: d("5"), y: d("7") }), record({ x: d("1.2"), y: d("-3") })];
        const column = ConvertFromR.convertRToTable(typeManager, await RExecution.runRExpressionNow("list(list(x=5, y= 7), list(x=1.2, y= -3))"), false)[0]!.getSecond().getColumns()[0]!;
        TBasicUtil.assertValueListEqual("Column", expected, TBasicUtil.getAllCollapsedDataValid(column.getType(), column.getLength()));
    }, R_TIMEOUT);

    test("testRecord3", async () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        const expected = [record({ x: d("5"), y: typeManager.maybePresent(d("7")), z: typeManager.maybeMissing() }), record({ x: d("1.2"), y: typeManager.maybeMissing(), z: typeManager.maybePresent(d("-3")) })];
        const column = ConvertFromR.convertRToTable(typeManager, await RExecution.runRExpressionNow("list(list(x=5, y= 7), list(x=1.2, z = -3))"), false)[0]!.getSecond().getColumns()[0]!;
        TBasicUtil.assertValueListEqual("Column", expected, TBasicUtil.getAllCollapsedDataValid(column.getType(), column.getLength()));
    }, R_TIMEOUT);

    test("testAIC", async () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        const recordSet = ConvertFromR.convertRToTable(typeManager, await RExecution.runRExpressionNow(
            // From docs
            "lm1 <- lm(Fertility ~ . , data = swiss)\n" +
            "AIC(lm1)\n" +
            "stopifnot(all.equal(AIC(lm1),\n" +
            "                    AIC(logLik(lm1))))\n" +
            "BIC(lm1)\n" +
            "\n" +
            "lm2 <- update(lm1, . ~ . -Examination)\n" +
            "AIC(lm1, lm2)",
            ["stats"], new Map()), false)[0]!.getSecond();
        assertEquals([new ColumnId("df"), new ColumnId("AIC")], recordSet.getColumnIds());
        // I see a different result on Linux and on Windows in the last digit, we'll allow both:
        const aic = TBasicUtil.getAllCollapsedDataValid(recordSet.getColumn(new ColumnId("AIC")).getType(), recordSet.getLength());
        assertTrue("AIC " + aic.map(String).join(", "), [
            [d("326.0715684405487"), d("325.24084406398185")],
            [d("326.0715684405487"), d("325.2408440639819")],
        ].some(option => option.length === aic.length && option.every((v, i) => javaEquals(v, aic[i]))));
    }, R_TIMEOUT);

    test("testTable", async () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        const recordSet = ConvertFromR.convertRToTable(typeManager, await RExecution.runRExpressionNow("foo$bar[2:3]", [], new Map([["foo", table(
            rs => new MemoryNumericColumn(rs, new ColumnId("bar"), NumberInfo.DEFAULT, numbers("3", "4", "5"), d("0")))]])), false)[0]!.getSecond();
        TBasicUtil.assertValueListEqual("Column", [d("4"), d("5")], TBasicUtil.getAllCollapsedDataValid(recordSet.getColumns()[0]!.getType(), recordSet.getLength()));
    }, R_TIMEOUT);

    test("testTable2", async () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        const recordSet = ConvertFromR.convertRToTable(typeManager, await RExecution.runRExpressionNow("foo$baz[2:3]", [], new Map([["foo", table(
            rs => new MemoryNumericColumn(rs, new ColumnId("bar"), NumberInfo.DEFAULT, numbers("3", "4", "5"), d("0")),
            rs => new MemoryStringColumn(rs, new ColumnId("baz"), [Either.right("A"), Either.right("B"), Either.right("C")], "Z"))]])), false)[0]!.getSecond();
        TBasicUtil.assertValueListEqual("Column", ["B", "C"], TBasicUtil.getAllCollapsedDataValid(recordSet.getColumns()[0]!.getType(), recordSet.getLength()));
    }, R_TIMEOUT);

    test("testTable2b", async () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        const recordSet = ConvertFromR.convertRToTable(typeManager, await RExecution.runRExpressionNow("data.frame(foo)$baz[2:3]", [], new Map([["foo", table(
            rs => new MemoryNumericColumn(rs, new ColumnId("bar"), NumberInfo.DEFAULT, numbers("3", "4", "5"), d("0")),
            rs => new MemoryStringColumn(rs, new ColumnId("baz"), [Either.right("A"), Either.right("B"), Either.right("C")], "Z"))]])), false)[0]!.getSecond();
        TBasicUtil.assertValueListEqual("Column", ["B", "C"], TBasicUtil.getAllCollapsedDataValid(recordSet.getColumns()[0]!.getType(), recordSet.getLength()));
    }, R_TIMEOUT);

    // Test tibble features: spaces in column names, lists in cells
    test("testTable3", async () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        const recordSet = ConvertFromR.convertRToTable(typeManager, await RExecution.runRExpressionNow("foo$\"bar bar black sheep\"[2:3]", [], new Map([["foo", table(
            rs => new MemoryArrayColumn(rs, new ColumnId("bar bar black sheep"), DataType.NUMBER, [numberList("3"), numberList("4", "4.1"), numberList("5", "5.2", "5.21")], DataTypeUtility.value([])),
            rs => new MemoryStringColumn(rs, new ColumnId("baz"), [Either.right("A"), Either.right("B"), Either.right("C")], "Z"))]])), false)[0]!.getSecond();
        TBasicUtil.assertValueListEqual("Column", [DataTypeUtility.value([d("4"), d("4.1")]), DataTypeUtility.value([d("5.0"), d("5.2"), d("5.21")])], TBasicUtil.getAllCollapsedDataValid(recordSet.getColumns()[0]!.getType(), recordSet.getLength()));
    }, R_TIMEOUT);

    test("testAOV", async () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        const recordSet = ConvertFromR.convertRToTable(typeManager, await RExecution.runRExpressionNow(
            // From docs
            "aov(Petal.Width~Species, data = iris)",
            [], new Map()), false)[0]!.getSecond();

        assertEquals([new ColumnId("Object")], recordSet.getColumnIds());
        const expected = new Set<string>(["assign", "call", "coefficients", "contrasts", "df residual", "effects", "fitted values", "model", "qr", "rank", "residuals", "terms", "xlevels"]);
        const fields = recordSet.getColumns()[0]!.getType().getType().apply(new class extends SpecificDataTypeVisitor<ReadonlySet<string>>
        {
            public override record(fields: ReadonlyMap<ExpressionIdentifier, DataType>): ReadonlySet<string>
            {
                return new Set(fields.keys());
            }
        }());
        assertEquals([...expected].sort(), [...fields].sort());
        // Scalars and small lists, compared exactly or to within floating-point error (the big
        // vectors, effects and fitted values and so on, are covered by the field names above):
        const record = TBasicUtil.getAllCollapsedDataValid(recordSet.getColumns()[0]!.getType(), recordSet.getLength())[0] as RecordMap;
        const field = (name: string): string => DataTypeUtility._test_valueToString(record.getField(name as ExpressionIdentifier));
        assertEquals("[0, 1, 1]", field("assign"));
        assertEquals("3", field("rank"));
        assertEquals("147", field("df residual"));
        assertEquals("RecordMap{values={Species=contr.treatment}}", field("contrasts"));
        assertNumbersClose([0.246, 1.08, 1.78], field("coefficients").slice(1, -1).split(", ").map(parseFloat));
    }, R_TIMEOUT);

    test("testAOVSummary", async () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        const recordSet = ConvertFromR.convertRToTable(typeManager, await RExecution.runRExpressionNow(
            // From docs
            "summary(aov(Petal.Width~Species, data = iris))",
            [], new Map()), false)[0]!.getSecond();
        assertEquals([new ColumnId("Df"), new ColumnId("F value"), new ColumnId("Mean Sq"), new ColumnId("Pr F"), new ColumnId("Sum Sq")], recordSet.getColumnIds());
        assertEquals(2, recordSet.getLength());
        // Values from R's documentation example (the `iris` data), with the last row's F and p-value missing:
        const column = (name: string) => TBasicUtil.getAllCollapsedDataValid(recordSet.getColumn(new ColumnId(name)).getType(), recordSet.getLength()).map(v => DataTypeUtility._test_valueToString(v));
        const optionalNumber = (text: string): number | null => text === "TaggedValue{0: null}" ? null : parseFloat(/^TaggedValue\{1: (.*)\}$/.exec(text)![1]!);
        assertEquals(["2", "147"], column("Df"));
        assertNumbersClose([80.41333333333331, 6.1566], column("Sum Sq").map(parseFloat));
        assertNumbersClose([40.206666666666656, 0.041881632653061225], column("Mean Sq").map(parseFloat));
        assertNumbersClose([960.0071468018059], [optionalNumber(column("F value")[0]!)!]);
        assertEquals(null, optionalNumber(column("F value")[1]!));
        assertNumbersClose([4.169445839444119e-85], [optionalNumber(column("Pr F")[0]!)!]);
        assertEquals(null, optionalNumber(column("Pr F")[1]!));
    }, R_TIMEOUT);

    test("testCO2", async () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        const rValue = await RExecution.runRExpressionNow("data.frame(CO2)");
        console.log(RPrettyPrint.prettyPrint(rValue));
        const recordSet = ConvertFromR.convertRToTable(typeManager, rValue, false)[0]!.getSecond();
        const taggedValue = recordSet.getColumn(new ColumnId("Plant")).getType().getCollapsed(0);
        if (!(taggedValue instanceof TaggedValue))
            fail("Not a tagged value: " + String(taggedValue));
        assertEquals("Qn1", taggedValue.getTagName());
    }, R_TIMEOUT);

    // Java's timeout is 300 seconds, so this takes five minutes, as in Java:
    test("testTimeout", async () =>
    {
        const start = Date.now();
        try
        {
            await RExecution.runRExpressionNow("Sys.sleep(330)");
            fail("Should have thrown timeout exception");
        }
        catch (e)
        {
            if (!(e instanceof UserException))
                throw e;
            // This is the expected outcome.  Check it did actually cut off, and give the right reason:
            assertTrue("cut off before 320 s", Date.now() < start + 320 * 1000);
            assertTrue("message: " + e.getLocalizedMessage(), e.getLocalizedMessage().includes("too long"));
        }
    }, 330_000);

    // Not in Java: runs after the timeout, so R has to start again.
    test("R starts again after a timeout", async () =>
    {
        assertEquals(WebRSession.timeoutMillis, 300_000);
        const column = ConvertFromR.convertRToTable(new TypeManager(new UnitManager()), await RExecution.runRExpressionNow("c(6, 8)"), false)[0]!.getSecond().getColumns()[0]!;
        TBasicUtil.assertValueListEqual("Column", [d("6"), d("8")], TBasicUtil.getAllCollapsedDataValid(column.getType(), column.getLength()));
    }, R_TIMEOUT);
});

function d(s: string): Decimal
{
    return parseBigDecimal(s, true);
}

function numbers(...values: string[]): Either<string, Decimal>[]
{
    return values.map(v => Either.right<string, Decimal>(d(v)));
}

function numberList(...values: string[]): Either<string, ListEx>
{
    return Either.right(DataTypeUtility.value(values.map(d)));
}

function record(fields: { [name: string]: Value }): RecordMap
{
    return new RecordMap(new Map(Object.entries(fields)) as Map<ExpressionIdentifier, Value>);
}

function table(...columns: ((rs: RecordSet) => EditableColumn)[]): RecordSet
{
    return new KnownLengthRecordSet(columns, 3);
}
