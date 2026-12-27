// Port of xyz.columnal.data.unit.UnitDeclaration (types module).
import { javaEquals, javaObjectsHash } from "../../../java/JavaObject.js";
import type { Rational } from "../../../java/Rational.js";
import type { Pair } from "../../../utility-adt/utility/adt/Pair.js";
import type { SingleUnit } from "./SingleUnit.js";
import { Unit } from "./Unit.js";

/**
 * Created by neil on 09/12/2016.
 */
export class UnitDeclaration
{
    private readonly definedUnit: SingleUnit;
    private readonly equivalentTo: Pair<Rational, Unit> | null;
    private readonly cachedSingleUnit: Unit;
    private readonly category: string;
    // PORT-NOTE (not in Java, which kept only the canonical rational, so saved 2.54 as 127/50): the scale as it
    // was written ("2.54", "1/12"), or null if it wasn't written (a declaration made from code)
    private readonly scaleSource: string | null;

    public constructor(definedUnit: SingleUnit, equivalentTo: Pair<Rational, Unit> | null, category: string, scaleSource: string | null = null)
    {
        this.definedUnit = definedUnit;
        this.equivalentTo = equivalentTo;
        this.cachedSingleUnit = new Unit(definedUnit);
        this.category = category;
        this.scaleSource = scaleSource;
    }

    public getDefined(): SingleUnit
    {
        return this.definedUnit;
    }

    public getUnit(): Unit
    {
        return this.cachedSingleUnit;
    }

    public getEquivalentTo(): Pair<Rational, Unit> | null
    {
        return this.equivalentTo;
    }

    /** The scale as it was written, or null if it wasn't (or there is no equivalent unit). */
    public getScaleSource(): string | null
    {
        return this.equivalentTo === null ? null : this.scaleSource;
    }

    /** The scale to show or save: as it was written if it was, else the rational (which loads back the same). */
    public getScaleText(): string | null
    {
        return this.equivalentTo === null ? null : this.scaleSource ?? this.equivalentTo.getFirst().toString();
    }

    // Needed for testing (the source of the scale is not part of what is equal):
    public equals(o: unknown): boolean
    {
        if (this === o) return true;
        if (!(o instanceof UnitDeclaration) || o.constructor !== this.constructor) return false;
        return javaEquals(this.definedUnit, o.definedUnit) &&
                javaEquals(this.equivalentTo, o.equivalentTo);
    }

    public hashCode(): number
    {
        return javaObjectsHash(this.definedUnit, this.equivalentTo);
    }

    public toString(): string
    {
        return "UnitDeclaration{" +
                "definedUnit=" + String(this.definedUnit) +
                ", equivalentTo=" + String(this.equivalentTo) +
                "}";
    }

    public getCategory(): string
    {
        return this.category;
    }
}
