// Port of xyz.columnal.transformations.function.StringWithin (functions module).
// PORT-NOTE: in Java this no longer extended FunctionDefinition, so was not offered; here it is again.
import { ValueFunction } from "../../../expressions/transformations/expression/function/ValueFunction.js";
import { ValueClass, type DataType } from "../../../types/data/datatype/DataType.js";
import { DataTypeUtility } from "../../../types/data/datatype/DataTypeUtility.js";
import type { Value } from "../../../utility/utility/Value.js";
import type { TypeManager } from "../../../types/data/datatype/TypeManager.js";
import type { Unit } from "../../../types/data/unit/Unit.js";
import type { Either } from "../../../utility-adt/utility/adt/Either.js";
import { FunctionDefinition } from "./FunctionDefinition.js";

export class StringWithin extends FunctionDefinition
{
    public constructor()
    {
        super("text:within");
    }

    public override getInstance(_typeManager: TypeManager, _paramTypes: (s: string) => Either<Unit, DataType>): ValueFunction
    {
        return new StringWithin.Instance();
    }
}

export namespace StringWithin
{
    export class Instance extends ValueFunction
    {
        public override _call(): Value
        {
            return DataTypeUtility.value(this.arg(1, ValueClass.STRING).includes(this.arg(0, ValueClass.STRING)));
        }
    }
}
