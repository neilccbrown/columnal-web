// PORT-NOTE: Java's type{..} and unit{..} literals (and "type of") give a placeholder tag, so their
// values can't be told apart.  Here the value keeps the type or unit, so that it can be shown.
import { javaEquals, javaHashCode } from "../../../java/JavaObject.js";
import type { Either } from "../../../utility-adt/utility/adt/Either.js";
import { TaggedValue } from "../../../utility/utility/TaggedValue.js";
import type { Unit } from "../unit/Unit.js";
import type { DataType } from "./DataType.js";

/**
 * The value of the built-in types Type t and Unit u: the only tag, plus the type or unit itself.
 * The type system knows t or u statically, so column storage need only keep the tag, and can rebuild
 * the value from the column's type.
 */
export class TypeValue extends TaggedValue
{
    private readonly content: Either<Unit, DataType>;

    public constructor(content: Either<Unit, DataType>)
    {
        const tagName = content.either(_ => "Unit", _ => "Type");
        super(0, null, { getTagName: () => tagName });
        this.content = content;
    }

    public getContent(): Either<Unit, DataType>
    {
        return this.content;
    }

    // The literal which gives this value
    public asLiteral(): string
    {
        return this.content.either(unit => "unit{" + (unit.forDisplay() || "1") + "}", type => "type{" + type.toDisplay(false) + "}");
    }

    public override equals(o: unknown): boolean
    {
        if (this === o) return true;
        if (!(o instanceof TypeValue)) return false;
        return this.content.either(u => o.content.either(u2 => javaEquals(u, u2), _ => false),
            t => o.content.either(_ => false, t2 => javaEquals(t, t2)));
    }

    public override hashCode(): number
    {
        return this.content.either(u => javaHashCode(u), t => javaHashCode(t));
    }

    public override toString(): string
    {
        return this.asLiteral();
    }
}
