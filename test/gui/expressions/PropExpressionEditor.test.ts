// The port of PropExpressionEditor (tests-gui-expression-editor-further): generated expressions typed
// into a new Calculate column (BaseTestExpressionEditorEntry's testEntry_Impl).  Java ignored it.
import { afterEach, test } from "vitest";
import type { JavaRandom } from "../../../src/engine/java/JavaRandom.js";
import { GenRandom } from "../../engine/tests-basic/fixtures/gen/GenRandom.js";
import type { ExpressionValue } from "../../engine/tests-functions/fixtures/gen/ExpressionValue.js";
import { GenExpressionValueBackwards } from "../../engine/tests-functions/fixtures/gen/GenExpressionValueBackwards.js";
import { GenExpressionValueForwards } from "../../engine/tests-functions/fixtures/gen/GenExpressionValueForwards.js";
import { assumeTrue } from "../../support/junit.js";
import { checkProperty, CompositeGenerator } from "../../support/quickcheck.js";
import { testEntryImpl } from "../base/expressionEditorEntry.js";
import { closeApp, type RenderedApp } from "../fixtures/app.js";

let app: RenderedApp | null = null;
const close = async (): Promise<void> =>
{
    if (app !== null)
        await closeApp(app);
    app = null;
};
afterEach(close);

test("testEntry", () => checkProperty([new CompositeGenerator<ExpressionValue>([new GenExpressionValueForwards(), new GenExpressionValueBackwards()]), new GenRandom()], async (expressionValue: ExpressionValue, r: JavaRandom) =>
{
    assumeTrue(expressionValue.expression.toString().length < 500);
    await close();
    await testEntryImpl(expressionValue, r, a => { app = a; });
// (Not shrunk: each try takes long enough that shrinking would run out of time, hiding the failure)
}, { trials: 10, shrink: false }), 600_000);
