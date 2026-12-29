// Tests for type system bugs, most inherited from Java (each marked with a PORT-NOTE in the source).
import { describe, expect, test } from "vitest";
import type { ExpressionIdentifier } from "../../../src/engine/anns/Annotations.js";
import { ErrorAndTypeRecorderStorer } from "../../../src/engine/expressions/transformations/expression/ErrorAndTypeRecorderStorer.js";
import { FunctionList } from "../../../src/engine/functions/transformations/function/FunctionList.js";
import { TagType } from "../../../src/engine/types/data/datatype/DataType.js";
import { TaggedTypeDefinition } from "../../../src/engine/types/data/datatype/TaggedTypeDefinition.js";
import { JellyType } from "../../../src/engine/types/jellytype/JellyTypes.js";
import { JellyUnit } from "../../../src/engine/types/jellytype/JellyUnit.js";
import { MutUnitVar } from "../../../src/engine/types/typeExp/units/MutUnitVar.js";
import { UnitExp } from "../../../src/engine/types/typeExp/units/UnitExp.js";
import { Either } from "../../../src/engine/utility-adt/utility/adt/Either.js";
import { Pair } from "../../../src/engine/utility-adt/utility/adt/Pair.js";
import { TFunctionUtil } from "../tests-functions/fixtures/functions/TFunctionUtil.js";

const mgr = TFunctionUtil.managerWithTestTypes().getFirst();
const typeManager = mgr.getTypeManager();
const unitManager = mgr.getUnitManager();
const squareType = typeManager.registerTaggedType("Square" as ExpressionIdentifier,
    [new Pair(TaggedTypeDefinition.TypeVariableKind.UNIT, "u" as ExpressionIdentifier)],
    [new TagType<JellyType>("Area" as ExpressionIdentifier, JellyType.number(JellyUnit.unitVariable("u").raiseBy(2)))])!;

// The type errors from checking the expression
function errors(src: string): string
{
    const expression = TFunctionUtil.parseExpression(src, typeManager, FunctionList.getFunctionLookup(unitManager));
    const storer = new ErrorAndTypeRecorderStorer();
    const type = expression.checkExpression(TFunctionUtil.dummyColumnLookup(), TFunctionUtil.createTypeState(typeManager), storer);
    const all = storer.getAllErrors().map(e => e.toPlain()).join("\n");
    expect(type === null).toBe(all !== "");
    return all;
}

describe("records with unknown fields", () =>
{
    const useBoth = (use: string, arg: string): string => `@define f = @function(x) @then ${use} @endfunction @then @call f(${arg}) @enddefine`;

    test.each(["(x#a) + (x#b)", "[x#a, x#b]"])("all fields used by %s are needed", use =>
    {
        expect(errors(useBoth(use, "(a: 1)"))).toContain("\"b\"");
        expect(errors(useBoth(use, "(a: 1, b: 2)"))).toBe("");
        expect(TFunctionUtil.runExpression(useBoth(use, "(a: 1, b: 2)"))).toBeDefined();
    });

    test("a record can't contain itself", () =>
    {
        expect(errors("@function(x) @then [x#a, x] @endfunction")).toContain("Cyclic");
    });
});

describe("cyclic types", () =>
{
    test.each([
        "@function(a, b) @then [[a, [b]], [b, [a]]] @endfunction",
        "@function(a, b) @then (a = [b]) & (b = [a]) @endfunction",
        "@function(a, b) @then (a = (f: b)) & (b = (g: a)) @endfunction",
    ])("%s", src =>
    {
        expect(errors(src)).toContain("Cyclic");
    });
});

describe("equality", () =>
{
    test.each([
        "(? + 1) = (? + 2)",
        "(? + 1) <> (? + 2)",
        "[(? + 1)] = []",
        "(a: (? + 1)) = (a: (? + 2))",
        "@define f = @function(x) @then x @endfunction @then f =~ f @enddefine",
        "@define f = @function(x) @then x @endfunction, g = @function(x) @then x @endfunction @then @match f @case g @then 1 @endmatch @enddefine",
        "@function(x, y) @then (x = y) & (x = (? + 1)) @endfunction",
    ])("functions can't be compared: %s", src =>
    {
        expect(errors(src)).toContain("is not Equatable");
    });

    test("types can be compared, whichever types they are", () =>
    {
        expect(errors("type{[Number]} = type{[Number]}")).toBe("");
        expect(errors("@call function\\\\type of([1]) = type{[Number]}")).toBe("");
    });

    test.each([
        "@match (? + 1) @case y @then 1 @endmatch",
        "(? + 1) =~ y",
        "(a: (? + 1), b: 2) =~ (a: _, b: 2)",
        "@match [(? + 1)] @case [f] @then 1 @case _ @then 2 @endmatch",
    ])("functions can be matched without comparing: %s", src =>
    {
        expect(errors(src)).toBe("");
        expect(TFunctionUtil.runExpression(src)).toBeDefined();
    });
});

describe("units", () =>
{
    test("powers of unit variables in tagged types", () =>
    {
        expect(errors("@call tag\\\\Square\\Area(4{m^2})")).toBe("");
        expect(errors("@call tag\\\\Square\\Area(4{m})")).not.toBe("");
        const metres = Either.left<ReturnType<typeof unitManager.loadUse>, never>(unitManager.loadUse("m"));
        expect(squareType.instantiate([metres], typeManager).toString()).toContain("m^2");
    });

    test("solutions found by unification balance", () =>
    {
        const bases = ["m", "s"].map(u => UnitExp.fromConcrete(unitManager.loadUse(u)));
        let seed = 1;
        const random = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
        let solved = 0;
        for (let i = 0; i < 5000; i++)
        {
            const items = [new UnitExp(new MutUnitVar()), new UnitExp(new MutUnitVar()), new UnitExp(new MutUnitVar()), ...bases];
            const side = (): UnitExp => items.reduce((a, b) => random(2) === 0 ? a.times(b.raisedTo(random(9) - 4)) : a, UnitExp.SCALAR);
            const lhs = side(), rhs = side();
            const difference = lhs.divideBy(rhs);
            if (lhs.unifyWith(rhs) !== null)
            {
                solved++;
                // toConcreteUnit substitutes the solved variables; unifying with scalar must then be trivial
                difference.toConcreteUnit();
                expect(difference.toString()).toBe("1");
            }
        }
        expect(solved).toBeGreaterThan(1000);
    });
});
