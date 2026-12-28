// TS-only: calls of the list functions which take a function (any, all, none, count where, select, apply
// each, combine) and of get single.  Java's generators made none of these.
import type { ExpressionIdentifier } from "../../../../../../src/engine/anns/Annotations.js";
import { AddSubtractExpression, ArrayExpression, BooleanLiteral, EqualExpression, FieldAccessExpression, IdentExpression, LambdaExpression, RecordExpression, type Expression } from "../../../../../../src/engine/expressions/transformations/expression/Expressions.js";
import { Decimal } from "../../../../../../src/engine/java/JavaBigDecimal.js";
import { DataType, FlatDataTypeVisitor } from "../../../../../../src/engine/types/data/datatype/DataType.js";
import { DataTypeUtility } from "../../../../../../src/engine/types/data/datatype/DataTypeUtility.js";
import { NumberInfo } from "../../../../../../src/engine/types/data/datatype/NumberInfo.js";
import { Pair } from "../../../../../../src/engine/utility-adt/utility/adt/Pair.js";
import { ListEx, Utility } from "../../../../../../src/engine/utility/utility/Utility.js";
import type { Value } from "../../../../../../src/engine/utility/utility/Value.js";
import { BackwardsProvider } from "./BackwardsProvider.js";
import type { ExpressionMaker } from "./ExpressionMaker.js";

export class BackwardsHigherOrder extends BackwardsProvider
{
    public override terminals(_targetType: DataType, _targetValue: Value): ExpressionMaker[]
    {
        return [];
    }

    public override deep(maxLevels: number, targetType: DataType, targetValue: Value): ExpressionMaker[]
    {
        // Below this, the lists of lists get too big:
        if (maxLevels <= 1)
            return [];
        const deep: ExpressionMaker[] = [
            // get single([x])
            () => this.call("get single", new ArrayExpression([this.parent.make(targetType, targetValue, maxLevels - 1)])),
            // apply each(select([(v: wanted, k: true), (v: other, k: false)], ? k), ? v) then get single
            () => this.call("get single", this.selectWanted(maxLevels, targetType, [this.parent.make(targetType, targetValue, maxLevels - 1)])),
        ];
        if (DataTypeUtility.isNumber(targetType))
        {
            const n = (targetValue as Decimal);
            // combine([a, target - a], +)
            deep.push(() =>
            {
                const first = this.parent.genInt();
                const a = this.name();
                const b = this.name();
                return this.call("combine", new ArrayExpression([this.parent.make(targetType, first, maxLevels - 1), this.parent.make(targetType, n.minus(first), maxLevels - 1)]),
                    new LambdaExpression([IdentExpression.load(a), IdentExpression.load(b)], new AddSubtractExpression([IdentExpression.load(a), IdentExpression.load(b)], [AddSubtractExpression.AddSubtractOp.ADD])));
            });
            // count where(...) + (target - count), as the count has no unit:
            if (targetType.equals(DataType.number(NumberInfo.DEFAULT)))
                deep.push(() =>
                {
                    const count = this.r.nextInt(0, 4);
                    return new AddSubtractExpression([
                        this.call("count where", this.booleans(maxLevels, count, this.r.nextInt(0, 3)), this.identity()),
                        this.parent.make(targetType, n.minus(count), maxLevels - 1),
                    ], [AddSubtractExpression.AddSubtractOp.ADD]);
                });
        }
        if (targetType.equals(DataType.BOOLEAN))
        {
            const wanted = targetValue as boolean;
            const some = (): number => this.r.nextInt(1, 3);
            const none = (): number => this.r.nextInt(0, 3);
            deep.push(
                () => this.call("any", this.booleans(maxLevels, wanted ? some() : 0, none()), this.identity()),
                () => this.call("all", this.booleans(maxLevels, none(), wanted ? 0 : some()), this.identity()),
                () => this.call("none", this.booleans(maxLevels, wanted ? 0 : some(), none()), this.identity()));
        }
        // apply each(select(records, ? k), ? v), for a list:
        const inner = targetType.apply(new class extends FlatDataTypeVisitor<DataType | null>
        {
            public override array(member: DataType | null): DataType | null
            {
                return member;
            }
        }(null));
        if (inner !== null)
        {
            deep.push(() =>
            {
                const list = Utility.cast(targetValue, ListEx);
                const wanted: Expression[] = [];
                for (let i = 0; i < list.size(); i++)
                    wanted.push(this.parent.make(inner, list.get(i), maxLevels - 2));
                return this.selectWanted(maxLevels - 1, inner, wanted);
            });
        }
        return deep;
    }

    private name(): ExpressionIdentifier
    {
        return ("ho " + this.r.nextInt(1_000_000)) as ExpressionIdentifier;
    }

    private identity(): Expression
    {
        const x = this.name();
        return new LambdaExpression([IdentExpression.load(x)], IdentExpression.load(x));
    }

    // A list with the given numbers of true and false items, in a random order:
    private booleans(maxLevels: number, trues: number, falses: number): Expression
    {
        const items: boolean[] = [];
        while (trues > 0 || falses > 0)
        {
            const next = falses === 0 || (trues > 0 && this.r.nextBoolean());
            if (next)
                trues--;
            else
                falses--;
            items.push(next);
        }
        // (An empty list of booleans has no other way to be typed)
        if (items.length === 0)
            return this.call("select", new ArrayExpression([new BooleanLiteral(false)]), this.identity());
        return new ArrayExpression(items.map(b => this.parent.make(DataType.BOOLEAN, b, maxLevels - 2)));
    }

    // The wanted items, picked by select and apply each from a list which has others mixed in:
    private selectWanted(maxLevels: number, type: DataType, wanted: readonly Expression[]): Expression
    {
        const V = "v" as ExpressionIdentifier;
        const K = "k" as ExpressionIdentifier;
        const record = (value: Expression, keep: boolean): Expression => new RecordExpression([new Pair(V, value), new Pair(K, new BooleanLiteral(keep))]);
        const items: Expression[] = [];
        const other = (): void =>
        {
            while (this.r.nextInt(0, 3) === 0)
                items.push(record(this.parent.make(type, this.parent.makeValue(type), maxLevels - 2), false));
        };
        for (const w of wanted)
        {
            other();
            items.push(record(w, true));
        }
        other();
        // (With nothing to keep there must still be an item, to give the list its type)
        if (items.length === 0)
            items.push(record(this.parent.make(type, this.parent.makeValue(type), maxLevels - 2), false));
        const x = this.name();
        const y = this.name();
        const keep = new LambdaExpression([IdentExpression.load(x)], new EqualExpression([new FieldAccessExpression(IdentExpression.load(x), K), new BooleanLiteral(true)], false));
        return this.call("apply each", this.call("select", new ArrayExpression(items), keep),
            new LambdaExpression([IdentExpression.load(y)], new FieldAccessExpression(IdentExpression.load(y), V)));
    }
}
