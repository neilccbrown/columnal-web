// Port of xyz.columnal.transformations.function.StringWithinIndex (functions module).
// PORT-NOTE: in Java this no longer extended FunctionDefinition, so was not offered; here it is again.
import { ValueFunction } from "../../../expressions/transformations/expression/function/ValueFunction.js";
import { ValueClass, type DataType } from "../../../types/data/datatype/DataType.js";
import { DataTypeUtility } from "../../../types/data/datatype/DataTypeUtility.js";
import type { Value } from "../../../utility/utility/Value.js";
import type { TypeManager } from "../../../types/data/datatype/TypeManager.js";
import type { Unit } from "../../../types/data/unit/Unit.js";
import type { Either } from "../../../utility-adt/utility/adt/Either.js";
import { FunctionDefinition } from "./FunctionDefinition.js";
import { Decimal } from "../../../java/JavaBigDecimal.js";
import { javaListGet } from "../../../java/JavaCollections.js";
import { javaCodePointCount } from "../../../java/JavaString.js";
import { ListEx } from "../../../utility/utility/Utility.js";

export class StringWithinIndex extends FunctionDefinition
{
    public constructor()
    {
        super("text:positions within");
    }

    public override getInstance(_typeManager: TypeManager, _paramTypes: (s: string) => Either<Unit, DataType>): ValueFunction
    {
        return new StringWithinIndex.Instance();
    }
}

export namespace StringWithinIndex
{
    export class Instance extends ValueFunction
    {

        public override _call(): Value
        {
            const big = this.arg(1, ValueClass.STRING);
            const small = this.arg(0, ValueClass.STRING);
            return DataTypeUtility.value(new class extends ListEx
            {
                private readonly charIndexes: number[] = [];
                private readonly codepointIndexes: number[] = [];

                public override size(): number
                {
                    while (this.calcNext())
                    {
                        // Processing is done in calcNext()
                    }
                    return this.charIndexes.length;
                }

                private calcNext(): boolean
                {
                    // An empty text is nowhere (indexOf would find it for ever):
                    if (small === "")
                        return false;
                    const nextChar = big.indexOf(small, this.charIndexes.length === 0 ? 0 : this.charIndexes[this.charIndexes.length - 1]! + 1);
                    if (nextChar === -1)
                        return false;

                    if (this.codepointIndexes.length === 0)
                        this.codepointIndexes.push(1 + javaCodePointCount(big, 0, nextChar));
                    else
                        this.codepointIndexes.push(this.codepointIndexes[this.codepointIndexes.length - 1]! + javaCodePointCount(big, this.charIndexes[this.charIndexes.length - 1]!, nextChar));
                    this.charIndexes.push(nextChar);
                    return true;
                }

                public override get(index: number): Value
                {
                    // PORT-NOTE: positions count from 1 (from 0 in Java), as elsewhere.  Also a bug fix.  Java's condition was index < codepointIndexes.size(),
                    // so it never calculated the item asked for.
                    while (index >= this.codepointIndexes.length && this.calcNext())
                    {
                        // Processing is done in calcNext()
                    }
                    return DataTypeUtility.value(new Decimal(javaListGet(this.codepointIndexes, index)));
                }
            }());
        }
    }
}
