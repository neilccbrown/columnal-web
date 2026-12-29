// Port of xyz.columnal.transformations.function.core.TypeOf (functions module).
import { ValueFunction } from "../../../../expressions/transformations/expression/function/ValueFunction.js";
import type { DataType } from "../../../../types/data/datatype/DataType.js";
import type { TypeManager } from "../../../../types/data/datatype/TypeManager.js";
import { TypeValue } from "../../../../types/data/datatype/TypeValue.js";
import type { Unit } from "../../../../types/data/unit/Unit.js";
import { Either } from "../../../../utility-adt/utility/adt/Either.js";
import type { Value } from "../../../../utility/utility/Value.js";
import { FunctionDefinition } from "../FunctionDefinition.js";

export class TypeOf extends FunctionDefinition
{
    public constructor()
    {
        super("core:type of");
    }

    public override getInstance(_typeManager: TypeManager, paramTypes: (s: string) => Either<Unit, DataType>): ValueFunction
    {
        const type = paramTypes("t").getRight("Variable t should be type but was unit");
        return new TypeOf.Instance(new TypeValue(Either.right(type)));
    }
}

export namespace TypeOf
{
    export class Instance extends ValueFunction
    {
        private readonly typeValue: TypeValue;

        public constructor(typeValue: TypeValue)
        {
            super();
            this.typeValue = typeValue;
        }

        public override _call(): Value
        {
            return this.typeValue;
        }
    }
}
