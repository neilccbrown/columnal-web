// Port-only (Java had a TODO to do this): the style of a shortened value in an explanation, which holds
// the value in full, for the display to show on request.
import { StyledString, type StyleTarget } from "../../../../utility-error/styled/StyledString.js";

export class TruncatedValue extends StyledString.Style<TruncatedValue>
{
    public constructor(public readonly full: string)
    {
        super(TruncatedValue);
    }

    public override applyTo(target: StyleTarget): void
    {
        target.classes.add("truncated-value");
    }

    public override combine(_withStyle: TruncatedValue): TruncatedValue
    {
        // (Never nested)
        return this;
    }

    protected override equalsStyle(item: TruncatedValue): boolean
    {
        return this.full === item.full;
    }
}
