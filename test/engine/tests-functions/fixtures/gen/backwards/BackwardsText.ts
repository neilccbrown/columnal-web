// Port of test.gen.backwards.BackwardsText (tests-functions testFixtures).
import { ArrayExpression, CallExpression, NumericLiteral, RecordExpression, StringConcatExpression, type Expression } from "../../../../../../src/engine/expressions/transformations/expression/Expressions.js";
import type { ExpressionIdentifier } from "../../../../../../src/engine/anns/Annotations.js";
import { FunctionList } from "../../../../../../src/engine/functions/transformations/function/FunctionList.js";
import { Decimal } from "../../../../../../src/engine/java/JavaBigDecimal.js";
import { Pair } from "../../../../../../src/engine/utility-adt/utility/adt/Pair.js";
import { codePoints, stringFromCodePoints } from "../../../../../../src/engine/java/JavaCharacter.js";
import { DataType } from "../../../../../../src/engine/types/data/datatype/DataType.js";
import type { Value } from "../../../../../../src/engine/utility/utility/Value.js";
import { BackwardsProvider } from "./BackwardsProvider.js";
import type { ExpressionMaker } from "./ExpressionMaker.js";

export class BackwardsText extends BackwardsProvider
{
    public override terminals(_targetType: DataType, _targetValue: Value): ExpressionMaker[]
    {
        return [];
    }

    public override deep(maxLevels: number, targetType: DataType, targetValue: Value): ExpressionMaker[]
    {
        if (!targetType.equals(DataType.TEXT))
            return [];

        return [...this.textFunctions(maxLevels, targetValue as string), () => {
            const numOperands = this.r.nextInt(2, 5);
            const breakpoints: number[] = [];
            const codepoints = codePoints(targetValue as string);
            for (let i = 0; i < numOperands - 1; i++)
            {
                breakpoints.push(this.r.nextInt(0, codepoints.length));
            }
            breakpoints.sort((a, b) => a - b);
            //Simplify following code by adding start and end index to list:
            breakpoints.unshift(0);
            breakpoints.push(codepoints.length);
            const operands: Expression[] = [];
            for (let i = 0; i < numOperands; i++)
            {
                const e = this.parent.make(DataType.TEXT, stringFromCodePoints(codepoints, breakpoints[i]!, breakpoints[i + 1]! - breakpoints[i]!), maxLevels - 1);
                operands.push(e);
            }
            return new StringConcatExpression(operands);
        }];
    }

    // Port-only (Java had only concatenation here): calls of the text functions which give the target
    private textFunctions(maxLevels: number, target: string): ExpressionMaker[]
    {
        const lookup = FunctionList.getFunctionLookup(this.parent.getTypeManager().getUnitManager());
        const call = (name: string, ...args: Expression[]): Expression => new CallExpression(lookup, name, ...args);
        const text = (value: string): Expression => this.parent.make(DataType.TEXT, value, maxLevels - 1);
        const num = (n: number): Expression => new NumericLiteral(new Decimal(n), null);
        const junk = (): string => this.parent.makeValue(DataType.TEXT) as string;
        const length = (s: string): number => Array.from(s).length;

        // A piece of the target, and a mark which isn't in it, to stand for that piece:
        const pieces = (): { readonly find: string, readonly replace: string, readonly source: string } =>
        {
            let mark = "#";
            while (target.includes(mark[0]!))
                mark = String.fromCharCode(mark.charCodeAt(0) + 1);
            if (target === "")
                return { find: mark, replace: "", source: mark };
            const codepoints = Array.from(target);
            const start = this.r.nextInt(0, codepoints.length - 1);
            const replace = codepoints.slice(start, this.r.nextInt(start + 1, codepoints.length)).join("");
            return { find: mark, replace, source: target.split(replace).join(mark) };
        };

        const makers: ExpressionMaker[] = [
            () => { const p = pieces(); return call("replace", text(p.find), text(p.replace), text(p.source)); },
            () =>
            {
                const p = pieces();
                return call("replace many", new ArrayExpression([new RecordExpression([
                    new Pair("find" as ExpressionIdentifier, text(p.find)),
                    new Pair("replace" as ExpressionIdentifier, text(p.replace))])]), text(p.source));
            },
            () => call("left", text(target + junk()), num(length(target))),
            () => call("right", text(junk() + target), num(length(target))),
            () => { const before = junk(); return call("middle", text(before + target + junk()), num(length(before) + 1), num(length(target))); },
            () =>
            {
                const p = pieces();
                return call("join text with", call("split text", text(p.source), text(p.find)), text(p.replace));
            },
            () =>
            {
                const codepoints = Array.from(target);
                const at = this.r.nextInt(0, codepoints.length);
                return call("join text", new ArrayExpression([text(codepoints.slice(0, at).join("")), text(codepoints.slice(at).join(""))]));
            },
        ];
        // Trimming only gives text which has no space at either end:
        if (!/^\p{White_Space}|\p{White_Space}$/u.test(target))
            makers.push(() => call("trim", text("  " + target + " ")));
        return makers;
    }
}
