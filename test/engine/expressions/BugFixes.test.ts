// Tests for Java bugs that the port fixes (each marked with a PORT-NOTE in the source).
import { describe, expect, test } from "vitest";
import type { ExpressionIdentifier } from "../../../src/engine/anns/Annotations.js";
import { ErrorAndTypeRecorderStorer } from "../../../src/engine/expressions/transformations/expression/ErrorAndTypeRecorderStorer.js";
import { AddSubtractExpression, BooleanLiteral, CallExpression, IdentExpression, LambdaExpression, NumericLiteral, RaiseExpression, type Expression } from "../../../src/engine/expressions/transformations/expression/Expressions.js";
import { FunctionList } from "../../../src/engine/functions/transformations/function/FunctionList.js";
import { StringWithinIndex } from "../../../src/engine/functions/transformations/function/StringWithinIndex.js";
import { Decimal } from "../../../src/engine/java/JavaBigDecimal.js";
import { Rational } from "../../../src/engine/java/Rational.js";
import { TypeManager } from "../../../src/engine/types/data/datatype/TypeManager.js";
import { UnitManager } from "../../../src/engine/types/data/unit/UnitManager.js";
import { ListEx } from "../../../src/engine/utility/utility/Utility.js";
import { UserException } from "../../../src/engine/utility-error/error/UserException.js";
import { assertThrows } from "../../support/junit.js";
import { TFunctionUtil } from "../tests-functions/fixtures/functions/TFunctionUtil.js";

const ADD = AddSubtractExpression.AddSubtractOp.ADD;
const SUBTRACT = AddSubtractExpression.AddSubtractOp.SUBTRACT;
const num = (n: number): Expression => new NumericLiteral(new Decimal(n), null);

describe("Java bug fixes", () =>
{
    // Java's AddSubtractExpression.constantFold used the operator after each operand, so it
    // threw IndexOutOfBoundsException (for example, when type checking 3{m} ^ (1 + 2)).
    test("AddSubtractExpression.constantFold", () =>
    {
        expect(new AddSubtractExpression([num(1), num(2)], [ADD]).constantFold()).toEqual(Rational.of(3));
        expect(new AddSubtractExpression([num(5), num(2), num(1)], [SUBTRACT, ADD]).constantFold()).toEqual(Rational.of(4));
        expect(new AddSubtractExpression([num(5), num(2), num(1)], [ADD, SUBTRACT]).constantFold()).toEqual(Rational.of(6));
        expect(new AddSubtractExpression([num(5), IdentExpression.load("x" as ExpressionIdentifier)], [ADD]).constantFold()).toBeNull();
    });

    // Java's CallExpression.check cast the call target to IdentExpression for each argument,
    // throwing ClassCastException if it was something else that type checked as a function.
    test("CallExpression with a call target that isn't an identifier", () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        const x = IdentExpression.load("x" as ExpressionIdentifier);
        const call = new CallExpression(new LambdaExpression([x], x), [num(3)]);
        const errors = new ErrorAndTypeRecorderStorer();
        call.checkExpression(TFunctionUtil.dummyColumnLookup(), TFunctionUtil.createTypeState(typeManager), errors);
        expect(errors.getAllErrors().map(e => e.toPlain())).toContain("Invalid call target: @function(x) @then x @endfunction");
    });

    // Java's RaiseExpression.checkBinaryOp, for a power of 1, left the left-hand type as it was without
    // checking it was a number, so a boolean or a tag raised to 1 type checked.
    test("RaiseExpression to the power 1 needs a number", () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        const check = (e: Expression): string[] =>
        {
            const errors = new ErrorAndTypeRecorderStorer();
            e.checkExpression(TFunctionUtil.dummyColumnLookup(), TFunctionUtil.createTypeState(typeManager), errors);
            return errors.getAllErrors().map(x => x.toPlain());
        };
        expect(check(new RaiseExpression(num(3), num(1)))).toEqual([]);
        expect(check(new RaiseExpression(new BooleanLiteral(true), num(1))).length).toBeGreaterThan(0);
    });

    // Java's StringWithinIndex (not offered there) never calculated the item asked for, counted from 0,
    // and would go on for ever looking for an empty text.
    test("StringWithinIndex", () =>
    {
        const f = new StringWithinIndex().getInstance(new TypeManager(new UnitManager()), () => { throw new Error("Unused"); });
        const result = f.call(["a", "banana"]) as ListEx;
        expect(result.get(1)).toEqual(new Decimal(4));
        expect(result.size()).toBe(3);
        expect((f.call(["", "banana"]) as ListEx).size()).toBe(0);
    });

    // Java let a DateTimeException through from these functions: a crash, rather than an error
    // for the user.
    test.each([
        "@call function\\\\years between(date{2020-02-29}, date{2023-05-01})",
        "@call function\\\\time from hms(25{hour}, 0{minute}, 0{s})",
        "@call function\\\\dateym from ym(2020{year}, 13{month})",
        "@call function\\\\datetimezoned from dtz(date{2020-01-01}, time{10:00}, \"Not/AZone\")",
    ])("user error from %s", src =>
    {
        assertThrows(UserException, () => TFunctionUtil.runExpression(src));
    });

    // Java ignored the type requirements in the function documentation (Comparable, Equatable,
    // Showable, Readable), so these type checked and then failed at run time with internal errors.
    test.each([
        ["@call function\\\\maximum([(? + 1), (? * 2)])", "is not Comparable"],
        ["@call function\\\\list contains([(? + 1)], (? * 2))", "is not Equatable"],
        ["@call function\\\\to text((? + 1))", "is not Showable"],
    ])("type error from %s", (src, error) =>
    {
        const mgr = TFunctionUtil.managerWithTestTypes().getFirst();
        const expression = TFunctionUtil.parseExpression(src, mgr.getTypeManager(), FunctionList.getFunctionLookup(mgr.getUnitManager()));
        const errors = new ErrorAndTypeRecorderStorer();
        expect(expression.checkExpression(TFunctionUtil.dummyColumnLookup(), TFunctionUtil.createTypeState(mgr.getTypeManager()), errors)).toBeNull();
        expect(errors.getAllErrors().map(e => e.toPlain()).join(" / ")).toContain(error);
    });

    // Java's round decimal returned a whole number held as a Long unchanged, without looking at
    // the number of places.
    test.each([
        ["@call function\\\\round decimal(15, -1)", "20"],
        ["@call function\\\\round decimal(1.5 * 10, -1)", "20"],
        ["@call function\\\\round decimal(1234, -2)", "1200"],
        ["@call function\\\\round decimal(1234.5, -2)", "1200"],
        ["@call function\\\\round decimal(7, 2)", "7"],
    ])("%s is %s", (src, expected) =>
    {
        expect((TFunctionUtil.runExpression(src) as Decimal).eq(new Decimal(expected))).toBe(true);
    });

    test("round decimal with places that aren't a whole number", () =>
    {
        assertThrows(UserException, () => TFunctionUtil.runExpression("@call function\\\\round decimal(15, 0.5)"));
    });

    // Java left these as TODOs: an unknown namespace was only an "Unknown name", and a unit variable in a
    // type outside a declaration was read as Boolean.
    test("an unknown namespace is named", () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        const errors = new ErrorAndTypeRecorderStorer();
        IdentExpression.load("colum" as ExpressionIdentifier, ["x" as ExpressionIdentifier]).checkExpression(TFunctionUtil.dummyColumnLookup(), TFunctionUtil.createTypeState(typeManager), errors);
        expect(errors.getAllErrors().map(e => e.toPlain())).toEqual(["Unknown namespace \"colum\".  Known namespaces: column, table, tag, function, var."]);
    });

    test("a unit variable outside a type declaration is an error", () =>
    {
        const typeManager = new TypeManager(new UnitManager());
        assertThrows(UserException, () => typeManager.loadTypeUse("Optional {(@unitvar u)}"));
    });
});
