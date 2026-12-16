// What the expression grammar (ExpressionParser2.g4) accepts, how it groups what it accepts, and what
// it rejects: no Java counterpart.  The load-and-save tests check that what is saved loads again;
// these also check the text no save makes (an operator mixed with another without brackets, say),
// which a hand-edited or damaged file can hold, and every place an operator may stand.
import { CharStream, CommonTokenStream } from "antlr4ng";
import { describe, expect, test } from "vitest";
import { BracketedStatus } from "../../../src/engine/expressions/transformations/expression/BracketedStatus.js";
import { Expression } from "../../../src/engine/expressions/transformations/expression/Expressions.js";
import { FunctionList } from "../../../src/engine/functions/transformations/function/FunctionList.js";
import { TableAndColumnRenames } from "../../../src/engine/identifiers/id/TableAndColumnRenames.js";
import { ExpressionLexer2 } from "../../../src/engine/parsers/generated/ExpressionLexer2.js";
import { ExpressionParser2 } from "../../../src/engine/parsers/generated/ExpressionParser2.js";
import { ParseException } from "../../../src/engine/utility/error/parse/ParseException.js";
import { TFunctionUtil } from "../tests-functions/fixtures/functions/TFunctionUtil.js";
import { assertEquals } from "../../support/junit.js";

const typeManager = TFunctionUtil.managerWithTestTypes().getFirst().getTypeManager();
const functionLookup = FunctionList.getFunctionLookup(typeManager.getUnitManager());

function parse(src: string): Expression
{
    return TFunctionUtil.parseExpression(src, typeManager, functionLookup);
}

function save(expression: Expression): string
{
    return expression.save(Expression.SaveDestination.TO_FILE, BracketedStatus.DONT_NEED_BRACKETS, TableAndColumnRenames.EMPTY);
}

/** Parses src, checks it saves as saved (whose brackets show the grouping), and that the saved text loads as the same expression. */
function accepts(src: string, saved: string): void
{
    const expression = parse(src);
    expect(save(expression)).toBe(saved);
    assertEquals("Reloading " + saved, expression, parse(saved));
}

function rejects(src: string): void
{
    expect(() => parse(src)).toThrow(ParseException);
}

describe("terminals", () =>
{
    test.each([
        ["1", "1"],
        ["-1", "-1"],
        ["+1", "1"],
        ["- 1", "-1"],
        ["1.5", "1.5"],
        ["1{m}", "1{m}"],
        ["true", "true"],
        ["false", "false"],
        ["\"s\"", "\"s\""],
        ["_", "_"],
        ["?", "?"],
        ["@unfinished \"x\"", "@unfinished \"x\""],
        ["date{2020-01-01}", "date{2020-01-01}"],
        ["column\\\\A", "column\\\\A"],
        ["x", "x"],
        // (A name may hold spaces and digits)
        ["a 1", "a 1"],
        ["(the text 0 item)", "the text 0 item"],
    ])("%s", (src, saved) => accepts(src, saved));
});

describe("operators", () =>
{
    test.each([
        ["1 + 2", "1 + 2"],
        ["1 - 2", "1 - 2"],
        ["1 + 2 - 3 + 4", "1 + 2 - 3 + 4"],
        ["1 + -2", "1 + -2"],
        ["1 - -2", "1 - -2"],
        ["1 - - 2", "1 - -2"],
        ["1 + + 2", "1 + 2"],
        ["-1 + 2", "-1 + 2"],
        ["1 -2", "1 - 2"],
        ["1{m} + 2{m}", "1{m} + 2{m}"],
        ["2 * 3", "2 * 3"],
        ["2 * 3 * 4", "2 * 3 * 4"],
        ["6 / 2", "6 / 2"],
        ["2 ^ 3", "2 ^ 3"],
        ["1 = 1", "1 = 1"],
        ["1 = 1 = 1", "1 = 1 = 1"],
        ["1 =~ 1", "1 =~ 1"],
        ["1 <> 2", "1 <> 2"],
        ["1 < 2", "1 < 2"],
        ["1 < 2 <= 3", "1 < 2 <= 3"],
        ["1 <= 2 < 3", "1 <= 2 < 3"],
        ["3 > 2", "3 > 2"],
        ["3 > 2 >= 1", "3 > 2 >= 1"],
        ["true & false", "true & false"],
        ["true & false & true", "true & false & true"],
        ["true | false", "true | false"],
        ["true | false | true", "true | false | true"],
        ["1 ± 0.1", "1 ± 0.1"],
        ["\"a\" ; \"b\"", "\"a\" ; \"b\""],
        ["\"a\" ; \"b\" ; \"c\"", "\"a\" ; \"b\" ; \"c\""],
        ["(a: 1) # a", "(a: 1)#a"],
        ["var\\\\r # a", "var\\\\r#a"],
        ["var\\\\r # (a)", "var\\\\r#a"],
        // (Not a field name: kept as an invalid operator expression, for the editor to show)
        ["var\\\\r # 1", "@invalidops(var\\\\r, @unfinished \"#\", 1)"],
        ["(var\\\\r # a) # b", "(var\\\\r#a)#b"],
        // Operands which are not terminals:
        ["@if true @then 2 @else 3 @endif + 1", "@if true @then 2 @else 3 @endif + 1"],
        ["1 + @if true @then 2 @else 3 @endif", "1 + @if true @then 2 @else 3 @endif"],
        ["@define x = 1 @then x @enddefine + 1", "@define x = 1 @then x @enddefine + 1"],
        ["[1] + [2]", "[1] + [2]"],
        ["@call function\\\\abs(1) + 2", "@call function\\\\abs(1) + 2"],
    ])("%s", (src, saved) => accepts(src, saved));
});

describe("brackets", () =>
{
    test.each([
        ["(1 + 2) * 3", "(1 + 2) * 3"],
        ["1 + (2 * 3)", "1 + (2 * 3)"],
        ["(1 + 2) - (3 + 4)", "(1 + 2) - (3 + 4)"],
        ["(1 < 2) & (2 < 3)", "(1 < 2) & (2 < 3)"],
        ["(1 = 2) = (3 = 4)", "(1 = 2) = (3 = 4)"],
        ["(1 + 2) + 3", "(1 + 2) + 3"],
        ["((1 + 2))", "1 + 2"],
        ["(1)", "1"],
        ["(a)", "a"],
        ["(x =~ 1) | (x =~ 2)", "(x =~ 1) | (x =~ 2)"],
        ["(6 / 2) / 3", "(6 / 2) / 3"],
        ["2 ^ (3 ^ 4)", "2 ^ (3 ^ 4)"],
    ])("%s", (src, saved) => accepts(src, saved));
});

describe("structures", () =>
{
    test.each([
        ["@call function\\\\abs(-3)", "@call function\\\\abs(-3)"],
        ["@call function\\\\abs()", "@call function\\\\abs()"],
        ["@call function\\\\abs(1 + 2)", "@call function\\\\abs(1 + 2)"],
        ["(a: 1)", "(a: 1)"],
        ["(a: 1 + 2, b: true & false)", "(a: (1 + 2), b: (true & false))"],
        ["[]", "[]"],
        ["[1 + 2, 3 * 4]", "[1 + 2, 3 * 4]"],
        ["@invalidops(1, @unfinished \"+\", 2, @unfinished \"*\", 3)", "@invalidops(1, @unfinished \"+\", 2, @unfinished \"*\", 3)"],
        ["@if 1 = 2 @then 1 + 2 @else 3 * 4 @endif", "@if 1 = 2 @then 1 + 2 @else 3 * 4 @endif"],
        ["@match 1 + 2 @case 3 @given true & true @orcase 4 @then 1 @case _ @then 5 * 6 @endmatch", "@match 1 + 2 @case 3 @given true & true @orcase 4 @then 1 @case _ @then 5 * 6 @endmatch"],
        ["@match x @case 1 ± 0.5 @then 1 @case _ @then 2 @endmatch", "@match x @case 1 ± 0.5 @then 1 @case _ @then 2 @endmatch"],
        ["@function(x, y) @then x + y @endfunction", "@function(x, y) @then x + y@endfunction"],
        ["@function(1 + 2) @then 3 @endfunction", "@function(1 + 2) @then 3@endfunction"],
        ["@define x = 1 @then x + 1 @enddefine", "@define x = 1 @then x + 1 @enddefine"],
        ["@define x = (1 + 2) @then x @enddefine", "@define x = (1 + 2) @then x @enddefine"],
        ["@define x :: type{Number}, x = 1 @then x @enddefine", "@define x :: type{Number}, x = 1 @then x @enddefine"],
        ["@define (a: x, b: y) = (a: 1, b: 2) @then x @enddefine", "@define (a: x, b: y) = (a: 1, b: 2) @then x @enddefine"],
        ["@define x = 1, y = 2 @then x * y @enddefine", "@define x = 1, y = 2 @then x * y @enddefine"],
    ])("%s", (src, saved) => accepts(src, saved));
});

describe("malformed", () =>
{
    test.each([
        "", "1 +", "+", "* 1", "1 *", "=~ x", "x =~", "1 2", "1 + 2 3", "1 + 2 )", "(1 + 2", "()", "(1 + 2, 3)", "-x", "- (1)",
        "[1 + 2", "[1,]", "(a: 1,)", "(a: 1 2)", "(a \"s\")", "@call function\\\\abs(1,)", "@call function\\\\abs 1",
        "@if true @then 1 @endif", "@if true @then 1 @else 2", "@match 1 @endmatch", "@match 1 @case 1 @endmatch",
        "@function() @then 1 @endfunction", "@define @then 1 @enddefine", "@define x = 1 @enddefine",
    ])("%j", src => rejects(src));
});

// Each operator, written as its symbols; those in a group can be mixed without brackets:
const OPERATOR_GROUPS: readonly (readonly string[])[] = [["+", "-"], ["*"], ["/"], ["^"], ["="], ["=~"], ["<>"], ["<", "<="], [">", ">="], ["&"], ["|"], ["±"], [";"], ["#"]];
// Those which may have more than two operands:
const CHAINS = new Set(["+", "*", "=", "<", ">", "&", "|", ";"]);

describe("two operators without brackets", () =>
{
    const cases = OPERATOR_GROUPS.flat().flatMap(a => OPERATOR_GROUPS.flat().map(b =>
    {
        const groupA = OPERATOR_GROUPS.find(g => g.includes(a))!;
        return { src: `x ${a} y ${b} z`, ok: groupA.includes(b) && CHAINS.has(groupA[0]!) };
    }));
    test("each pair is a case", () => expect(cases.length).toBe(17 * 17));
    test.each(cases.filter(c => c.ok).map(c => c.src))("%s is one expression", src => accepts(src, src));
    test.each(cases.filter(c => !c.ok).map(c => c.src))("%s is rejected", src => rejects(src));
});

// One expression of each operator (and, for comparison, two which are not operators):
const OPERATOR_EXAMPLES = ["1 + 2", "1 - 2 + 3", "2 * 3", "6 / 2", "2 ^ 3", "1 = 1", "x =~ 1", "1 <> 2", "1 < 2 <= 3", "3 > 2 >= 1", "true & false", "true | false", "1 ± 0.5", "\"a\" ; \"b\"", "x # a", "7", "[1]"];

/** Checks that the place, with the example in it, loads as the same expression as with the example in brackets, and that the example is kept whole. */
function fillsPlace(place: string, example: string): void
{
    const src = place.replace("%", example);
    const expression = parse(src);
    assertEquals(src, parse(place.replace("%", "(" + example + ")")), expression);
    assertEquals("Reloading " + save(expression), expression, parse(save(expression)));
    expect(save(expression)).toContain(save(parse(example)));
}

describe("where an operator may stand without brackets", () =>
{
    const places = [
        "%",
        "(%)",
        "((%))",
        "@if % @then 0 @else 0 @endif",
        "@if true @then % @else 0 @endif",
        "@if true @then 0 @else % @endif",
        "@call function\\\\abs(%)",
        "@call function\\\\abs(0, %)",
        "@call function\\\\abs(%, 0)",
        "[%]",
        "[0, %]",
        "[%, 0]",
        "(a: %)",
        "(a: 0, b: %)",
        "(a: %, b: 0)",
        "@match % @case 0 @then 0 @endmatch",
        "@match 0 @case % @then 0 @endmatch",
        "@match 0 @case 0 @orcase % @then 0 @endmatch",
        "@match 0 @case 0 @given % @then 0 @endmatch",
        "@match 0 @case 0 @given true @orcase % @given true @then 0 @endmatch",
        "@match 0 @case 0 @then % @endmatch",
        "@match 0 @case 0 @then 0 @case 1 @then % @endmatch",
        "@function(%) @then 0 @endfunction",
        "@function(x, %) @then 0 @endfunction",
        "@function(x) @then % @endfunction",
        "@define x = 0 @then % @enddefine",
        "[(a: [@if true @then (%) @else 0 @endif])]",
    ];
    const cases = places.flatMap(place => OPERATOR_EXAMPLES.map(example => [place, example] as const));
    test.each(cases)("%s, with %s", (place, example) => fillsPlace(place, example));
    test.each(places)("%s, with two operators mixed, is rejected", place => rejects(place.replace("%", "1 + 2 * 3")));
});

describe("where an operator needs brackets", () =>
{
    const places = [
        // (Operators which do not chain, so that neither joins the example's)
        "% ^ 0",
        "0 / %",
        "@define x = % @then x @enddefine",
        "@define x = 0, y = % @then x @enddefine",
        "@invalidops(%, @unfinished \"+\", 0)",
        "@invalidops(0, @unfinished \"+\", %)",
    ];
    const operators = OPERATOR_EXAMPLES.filter(e => !["7", "[1]"].includes(e));
    const cases = places.flatMap(place => operators.map(example => [place, example] as const));
    test.each(cases)("%s, with %s, is rejected", (place, example) => rejects(place.replace("%", example)));
    test.each(cases)("%s, with (%s)", (place, example) => fillsPlace(place, "(" + example + ")"));
});

describe("deep nesting", () =>
{
    // Each level puts the one before inside an operator, in a call, in a list, in a record, in a condition
    function fortyLevels(): string
    {
        let src = "0 - 1";
        for (let level = 1; level <= 40; level++)
            src = `@if ${level} < 2 @then [(a: @call function\\\\abs((${src}) + ${level}))] @else [] @endif = []`;
        return src;
    }

    test("forty levels", () =>
    {
        const src = fortyLevels();
        const expression = parse(src);
        assertEquals(expression, parse(save(expression)));
        expect(save(expression)).toBe(src);
    });

    test("a long chain of each operator that chains", () =>
    {
        for (const op of CHAINS)
        {
            const src = Array.from({ length: 200 }, (_, i) => "x" + i).join(` ${op} `);
            accepts(src, src);
        }
    });

    // Each choice the parser makes needs to look only a few tokens ahead, however deep the nesting.
    // Java's grammar chose an operator by looking past the whole of its first operand, which with
    // operands in operands took time, and memory in the parser's shared cache, growing with length
    // times depth (a 43,000 character expression took 4 seconds, and kept 90 MB)
    test("each choice looks a few tokens ahead", () =>
    {
        const src = fortyLevels();
        const parser = new ExpressionParser2(new CommonTokenStream(new ExpressionLexer2(CharStream.fromString(src))));
        // (Without what earlier parses left in the cache, whose lookahead is not counted again)
        parser.interpreter.clearDFA();
        parser.setProfile(true);
        parser.completeExpression();
        const decisions = parser.getParseInfo()!.getDecisionInfo().filter(d => d.invocations > 0);
        expect(decisions.length).toBeGreaterThan(0);
        const furthest = Math.max(...decisions.map(d => Math.max(d.sllMaxLook, d.llMaxLook)));
        expect(furthest).toBeLessThanOrEqual(3);
        expect(src.length).toBeGreaterThan(2000);
    });
});
