// Tests for Java bugs that the port fixes (each marked with a PORT-NOTE in the source).
import { beforeAll, describe, expect, test } from "vitest";
import type { ExpressionIdentifier } from "../../../src/engine/anns/Annotations.js";
import { DefaultRVisitor } from "../../../src/engine/r-interop/rinterop/DefaultRVisitor.js";
import { ConvertFromR } from "../../../src/engine/r-interop/rinterop/ConvertFromR.js";
import { RExecution } from "../../../src/engine/r-interop/rinterop/RExecution.js";
import { RUtility } from "../../../src/engine/r-interop/rinterop/RUtility.js";
import type { RValue } from "../../../src/engine/r-interop/rinterop/RValue.js";
import type { RVisitor } from "../../../src/engine/r-interop/rinterop/RVisitor.js";
import type { JellyType } from "../../../src/engine/types/jellytype/JellyTypes.js";
import { TagType } from "../../../src/engine/types/data/datatype/DataType.js";
import { TypeManager } from "../../../src/engine/types/data/datatype/TypeManager.js";
import { UnitManager } from "../../../src/engine/types/data/unit/UnitManager.js";
import { TaggedValue } from "../../../src/engine/utility/utility/TaggedValue.js";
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
});
