// Quick fixes not in Java (which had TODOs for them), checked against the expression editor's content (see
// testFix): a pattern in <>, and an operand of ; that isn't text.  (Also ported headless, in test/gui-logic/tests-gui-expression-editor-further.)
import { afterEach, describe, test } from "vitest";
import { closeQuickFixTestApp, testFix } from "../base/quickFix.js";

afterEach(closeQuickFixTestApp);

describe("ExpressionQuickFixAdded", () =>
{
    // Patterns can't be used with <>: offer not(... =~ ...)
    test("testNotEqualPatternFix1", () => testFix("ACC1<>_", "ACC1", "", "@call function\\\\boolean\\not(column\\\\ACC1 =~ _)"));
    // (The pattern is still the right-hand side of =~ if it was on the left of <>)
    test("testNotEqualPatternFix2", () => testFix("_<>ACC1", "ACC1", "", "@call function\\\\boolean\\not(column\\\\ACC1 =~ _)"));
    // An operand of ; that isn't text: offer to convert it
    test("testStringConcatFix1", () => testFix("\"A\";ACC1", "ACC1", "", "\"A\" ; @call function\\\\conversion\\to text(column\\\\ACC1)"));
    test("testStringConcatFix2", () => testFix("1;\"B\"", "1", "", "@call function\\\\conversion\\to text(1) ; \"B\""));
});
