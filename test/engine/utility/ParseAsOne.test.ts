// Utility.parseAsOne's retry with a prediction cache of its own (a PORT-NOTE there): antlr4ng's shared
// cache can go wrong after many parses, which can't be brought about on demand, so a first attempt
// that fails as a wrong prediction would is simulated.
import { type CharStream, ParseCancellationException, type TokenStream } from "antlr4ng";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ParseException } from "../../../src/engine/utility/error/parse/ParseException.js";
import { Utility } from "../../../src/engine/utility/utility/Utility.js";
import { ExpressionLexer2 } from "../../../src/engine/parsers/generated/ExpressionLexer2.js";
import { ExpressionParser2 } from "../../../src/engine/parsers/generated/ExpressionParser2.js";

const lexer = (s: CharStream): ExpressionLexer2 => new ExpressionLexer2(s);
const parser = (t: TokenStream): ExpressionParser2 => new ExpressionParser2(t);

afterEach(() => { vi.restoreAllMocks(); });

describe("parseAsOne", () =>
{
    test("a parse that fails with the shared cache but not with its own is given, and the shared cache cleared", () =>
    {
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        let attempts = 0;
        const text = Utility.parseAsOne("@call function\\\\core\\as type(type{Number}, 1)", lexer, parser, p =>
        {
            attempts += 1;
            if (attempts === 1)
                throw new ParseCancellationException(new Error("a wrong prediction"));
            return p.completeExpression().getText();
        });
        expect(attempts).toBe(2);
        expect(text).toContain("as type");
        expect(error.mock.calls.some(c => c.some(a => String(a).includes("clearing the cache")))).toBe(true);
    });

    test("a genuine syntax error fails both times, giving the first attempt's error", () =>
    {
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        let attempts = 0;
        expect(() => Utility.parseAsOne("1 + + )", lexer, parser, p =>
        {
            attempts += 1;
            return p.completeExpression();
        })).toThrow(ParseException);
        expect(attempts).toBe(2);
        expect(error).not.toHaveBeenCalled();
    });
});
