// Port of xyz.columnal.rinterop.RRead (r-interop module).
import { gunzipSync } from "fflate";
import { DataInputStream } from "../../java/DataStreams.js";
import { Decimal, decimalFromDoubleExact } from "../../java/JavaBigDecimal.js";
import { javaDoubleToInt } from "../../java/JavaDouble.js";
import type { JavaFile } from "../../java/JavaFile.js";
import { UserException } from "../../utility-error/error/UserException.js";
import { Utility } from "../../utility/utility/Utility.js";
import { DefaultRVisitor } from "./DefaultRVisitor.js";
import { RUtility } from "./RUtility.js";
import type { RValue } from "./RValue.js";
import { RVisitor } from "./RVisitor.js";
import { SpecificRVisitor } from "./SpecificRVisitor.js";
import { TypeHeader } from "./TypeHeader.js";
import { V2Header } from "./V2Header.js";

import PairListEntry = RVisitor.PairListEntry;

type RClassLoad = (state: RValue, attr: RValue) => RValue;

export class RRead
{
    private static addAtom(atoms: Map<number, string>, atom: string): number
    {
        const newKey = atoms.size + 1;
        atoms.set(newKey, atom);
        return newKey;
    }

    private static getAtom(atoms: Map<number, string>, key: number): string
    {
        const atom = atoms.get(key);
        if (atom !== undefined)
            return atom;
        throw new UserException("Could not find atom: " + key + " in atoms sized: " + atoms.size);
    }

    public static readRData(rFilePath: JavaFile): RValue
    {
        const d = new DataInputStream(RRead.openInputStream(rFilePath));
        const header = new Uint8Array(5);
        d.mark(10);
        d.readFully(header);
        if (header[0] === 0x52 /* R */ && header[1] === 0x44 /* D */ && header[2] === 0x58 /* X */ && header[4] === 0x0A /* \n */)
        {
            // An .RData file
        }
        else
        {
            d.reset();
        }

        const v2Header = new V2Header(d);

        if (v2Header.formatVersion === 3)
        {
            RRead.readLenString(d); // The encoding
        }

        const result = RRead.readItem(d, new Map());
        const after = d.read();
        if (after !== -1)
            throw new UserException("Unexpected data at end of file: " + after);
        return result;
    }

    public static readItem(d: DataInputStream, atoms: Map<number, string>): RValue
    {
        const objHeader = new TypeHeader(d, atoms);

        switch (objHeader.getType())
        {
            case 242: // Empty environment; not sure how to handle:
            case 253: // GLOBALENV_SXP; not sure how to handle:
            case RUtility.NIL: // Nil
                return {
                    visit<T>(visitor: RVisitor<T>): T
                    {
                        return visitor.visitNil();
                    },
                };
            case 255: // Ref
            {
                const ref = objHeader.getReference(d);
                const atom = RRead.getAtom(atoms, ref);
                return RUtility.string(atom, false);
            }
            case RUtility.SYMBOL: // Symbol
            {
                const symbol = RRead.readItem(d, atoms);
                symbol.visit(new class extends SpecificRVisitor<string | null>
                {
                    public override visitString(s: string | null, _isSymbol: boolean): string | null
                    {
                        if (s !== null)
                            RRead.addAtom(atoms, s);
                        return s;
                    }
                }());
                return RUtility.string(RUtility.getString(symbol), true);
            }
            case 6:
            case RUtility.PAIR_LIST: // Pair list
            {
                const attr = objHeader.readAttributes(d, atoms);
                const tag = objHeader.readTag(d, atoms);
                const head = RRead.readItem(d, atoms);
                const tail = RRead.readItem(d, atoms);
                const items = RRead.flattenPairList(head, tail, attr, tag);
                return {
                    visit<T>(visitor: RVisitor<T>): T
                    {
                        return visitor.visitPairList(items);
                    },
                };
            }
            case RUtility.STRING_SINGLE: // String
            {
                const s = RRead.readLenString(d);
                return RUtility.string(s, false);
            }
            case RUtility.INT_VECTOR: // Integer vector
            {
                const vecLen = d.readInt();
                const values: number[] = new Array<number>(vecLen);
                for (let i = 0; i < vecLen; i++)
                {
                    values[i] = d.readInt();
                }
                const attr = objHeader.readAttributes(d, atoms);
                return RRead.intVector(values, attr);
            }
            case RUtility.LOGICAL_VECTOR:
            {
                const vecLen = d.readInt();
                const values: boolean[] = new Array<boolean>(vecLen);
                let isNA: boolean[] | null = null;
                for (let i = 0; i < vecLen; i++)
                {
                    const n = d.readInt();
                    values[i] = n !== 0;
                    if (n === RUtility.NA_AS_INTEGER)
                    {
                        if (isNA === null)
                            isNA = new Array<boolean>(vecLen).fill(false);
                        isNA[i] = true;
                    }
                }
                const attr = objHeader.readAttributes(d, atoms);
                return RUtility.logicalVector(values, isNA, attr);
            }
            case RUtility.DOUBLE_VECTOR: // Floating point vector
            {
                const vecLen = d.readInt();
                const values: number[] = new Array<number>(vecLen);
                for (let i = 0; i < vecLen; i++)
                {
                    values[i] = d.readDouble();
                }
                const attr = objHeader.readAttributes(d, atoms);
                return RRead.doubleVector(values, attr);
            }
            case RUtility.STRING_VECTOR: // Character vector
            {
                const vecLen = d.readInt();
                const values: (string | null)[] = [];
                for (let i = 0; i < vecLen; i++)
                {
                    values.push(RUtility.getString(RRead.readItem(d, atoms)));
                }
                const attr = objHeader.readAttributes(d, atoms);
                return RUtility.stringVector(values, attr);
            }
            case RUtility.GENERIC_VECTOR: // Generic vector
            {
                const vecLen = d.readInt();
                const values: RValue[] = [];
                for (let i = 0; i < vecLen; i++)
                {
                    values.push(RRead.readItem(d, atoms));
                }
                const attr = objHeader.readAttributes(d, atoms);
                return RUtility.genericVector(values, attr, objHeader.isObject());
            }
            case 238: // ALTREP_SXP
            {
                const info = RRead.readItem(d, atoms);
                const state = RRead.readItem(d, atoms);
                const attr = RRead.readItem(d, atoms);
                // PORT-NOTE: bug fix.  Java ignored the ALTREP object's attributes, so a compact vector lost
                // its class (a Date, a factor), names and so on.
                const value = RRead.lookupClass(RUtility.getStringNN(RUtility.getListItem(info, 0)), RUtility.getStringNN(RUtility.getListItem(info, 1)))(state, attr);
                return RRead.isNil(attr) ? value : RRead.withAttributes(value, attr, objHeader.isObject());
            }
            default:
                throw new UserException("Unsupported R object type (identifier: " + objHeader.getType() + ")");
        }
    }

    // Java: the integer vector case's reading of a factor (its "levels" attribute); also for an ALTREP
    // integer vector's attributes
    private static intVector(values: readonly number[], attr: RValue | null): RValue
    {
        const factorNames: readonly string[] | null = attr === null ? null : attr.visit(new class extends DefaultRVisitor<readonly string[] | null>
        {
            public override visitPairList(items: readonly PairListEntry[]): readonly string[] | null
            {
                if (items.length >= 1 && items[0]!.tag !== null && items[0]!.tag.visit(new class extends DefaultRVisitor<boolean>
                {
                    public override visitString(s: string | null, _isSymbol: boolean): boolean
                    {
                        return "levels" === s;
                    }
                }(false)))
                    return items[0]!.item.visit(new class extends SpecificRVisitor<readonly string[]>
                    {
                        public override visitStringList(values: readonly (string | null)[], _attributes: RValue | null): readonly string[]
                        {
                            return Utility.mapListExI(values, v => {
                                if (v === null)
                                    throw new UserException("Unexpected NA in factors");
                                return v;
                            });
                        }

                        public override visitGenericList(values: readonly RValue[], _attributes: RValue | null, _isObject: boolean): readonly string[]
                        {
                            return Utility.mapListExI(values, v => RUtility.getStringNN(v));
                        }
                    }());
                return null;
            }
        }(null));

        if (factorNames !== null)
        {
            return {
                visit<T>(visitor: RVisitor<T>): T
                {
                    return visitor.visitFactorList(values, factorNames);
                },
            };
        }
        else
            return RUtility.intVector(values, attr);
    }

    // Java: the double vector case's reading of a Date or POSIXct (its class); also for an ALTREP
    // double vector's attributes
    private static doubleVector(values: readonly number[], attr: RValue | null): RValue
    {
        const attrMap = RUtility.pairListToMap(attr);
        if (RUtility.isClass(attrMap, "Date"))
            return RUtility.dateVector(values, attr);
        else if (RUtility.isClass(attrMap, "POSIXct"))
            return RUtility.dateTimeZonedVector(values, attr);
        else
            return RUtility.doubleVector(values, attr);
    }

    private static isNil(value: RValue): boolean
    {
        return value.visit(new class extends DefaultRVisitor<boolean>
        {
            public override visitNil(): boolean
            {
                return true;
            }
        }(false));
    }

    // Not in Java (see the PORT-NOTE where it is used): the vector an ALTREP class gives, with the ALTREP
    // object's attributes, read as a vector with those attributes is
    private static withAttributes(value: RValue, attr: RValue, isObject: boolean): RValue
    {
        return value.visit(new class extends SpecificRVisitor<RValue>
        {
            public override visitIntList(values: readonly number[], _attributes: RValue | null): RValue
            {
                return RRead.intVector(values, attr);
            }

            public override visitDoubleList(values: readonly number[], _attributes: RValue | null): RValue
            {
                return RRead.doubleVector(values, attr);
            }

            public override visitLogicalList(values: readonly boolean[], isNA: readonly boolean[] | null, _attributes: RValue | null): RValue
            {
                return RUtility.logicalVector(values, isNA, attr);
            }

            public override visitStringList(values: readonly (string | null)[], _attributes: RValue | null): RValue
            {
                return RUtility.stringVector(values, attr);
            }

            public override visitGenericList(values: readonly RValue[], _attributes: RValue | null, _isObject: boolean): RValue
            {
                return RUtility.genericVector(values, attr, isObject);
            }

            // (A wrapped factor, date or time, as iris.rds's Species, has already been read as one)
            public override visitFactorList(_values: readonly number[], _levelNames: readonly string[]): RValue
            {
                return value;
            }

            public override visitTemporalList(): RValue
            {
                return value;
            }
        }());
    }

    private static flattenPairList(head: RValue, tail: RValue, attr: RValue | null, tag: RValue | null): readonly PairListEntry[]
    {
        return [new PairListEntry(attr, tag, head), ...tail.visit(new class extends DefaultRVisitor<readonly PairListEntry[]>
        {
            public override visitNil(): readonly PairListEntry[]
            {
                // No need to add to list
                return [];
            }

            public override visitPairList(items: readonly PairListEntry[]): readonly PairListEntry[]
            {
                return items;
            }
        }([new PairListEntry(null, null, tail)]))];
    }

    private static lookupClass(c: string, p: string): RClassLoad
    {
        switch (p + "#" + c)
        {
            // PORT-NOTE: bug fix.  Java gave a wrapped integer vector's whole state (a list of the vector
            // and its metadata), and didn't read wrapped logical, string or list vectors.  A wrapper's
            // state is the vector it wraps, then metadata:
            case "base#wrap_integer":
            case "base#wrap_real":
            case "base#wrap_logical":
            case "base#wrap_string":
            case "base#wrap_list":
                return (state, _attr) => RUtility.getListItem(state, 0);
            // PORT-NOTE: bug fix.  Java gave a compact integer sequence (such as 1:4) as doubles, where R's
            // is an integer vector, and didn't read compact double sequences.
            case "base#compact_intseq":
            case "base#compact_realseq":
                return (state, _attr) => {
                    // It's a triple: number of steps, the start value, and the step increment
                    return state.visit(new class extends SpecificRVisitor<RValue>
                    {
                        public override visitDoubleList(values: readonly number[], _attributes: RValue | null): RValue
                        {
                            const expanded: number[] = new Array<number>(javaArrayLength(values[0]!)).fill(0);
                            let x = values[1]!;
                            for (let i = 0; i < expanded.length; i++)
                            {
                                expanded[i] = x;
                                x += values[2]!;
                            }
                            return c === "compact_intseq" ? RUtility.intVector(expanded, null) : RUtility.doubleVector(expanded, null);
                        }
                    }());
                };
            // PORT-NOTE: bug fix.  Java gave the text "Unsupported base#deferred_string".  A deferred
            // string is what as.character of numbers gives: its state is the numbers, and an integer
            // vector whose first item is the scipen option; its strings are R's as.character of them.
            case "base#deferred_string":
                return (state, _attr) => {
                    const numbers = RUtility.getListItem(state, 0);
                    const scipen = RRead.deferredStringScipen(state);
                    return numbers.visit(new class extends SpecificRVisitor<RValue>
                    {
                        public override visitIntList(values: readonly number[], _attributes: RValue | null): RValue
                        {
                            return RUtility.stringVector(values.map(v => v === RUtility.NA_AS_INTEGER ? null : String(v)), null);
                        }

                        public override visitDoubleList(values: readonly number[], _attributes: RValue | null): RValue
                        {
                            return RUtility.stringVector(values.map(v => RRead.realToString(v, scipen)), null);
                        }
                    }());
                };

        }
        throw new UserException("Unsupported R class: " + p + " " + c);
    }

    private static deferredStringScipen(state: RValue): number
    {
        return state.visit(new class extends DefaultRVisitor<number>
        {
            public override visitPairList(items: readonly PairListEntry[]): number
            {
                return items[1]?.item.visit(new class extends DefaultRVisitor<number>
                {
                    public override visitIntList(values: readonly number[], _attributes: RValue | null): number
                    {
                        return values[0] ?? 0;
                    }
                }(0)) ?? 0;
            }
        }(0));
    }

    /**
     * R's as.character of a double (R 4.3 on: each number on its own, formatReal with 15 significant
     * digits, then sprintf), with the scipen option.  As the deferred strings RRead reads are made in
     * webR, this follows webR's R, whose long double is quad precision (worked out exactly here).
     * Checked against webR by test/engine/r-interop/RAsCharacter.test.ts, which lists where it differs
     * (subnormal numbers).  R's NaN is "NaN", but by the time RRead has the number it can't be told
     * apart from NA (which Columnal takes NaN as anyway), so both are NA.
     */
    public static realToString(x: number, scipen: number): string | null
    {
        if (Number.isNaN(x))
            return null;
        if (x === Infinity)
            return "Inf";
        if (x === -Infinity)
            return "-Inf";
        const { neg, kpower, nsig, roundingWidens } = RRead.scientific(x);
        // R's formatReal, for one number:
        let left = kpower + 1;
        if (roundingWidens)
            left--;
        const sleft = neg + (left <= 0 ? 1 : left);
        const rgt = Math.max(nsig - left, 0);
        const fixedWidth = sleft + rgt + (rgt !== 0 ? 1 : 0);
        const e = kpower >= 100 || kpower <= -99 ? 2 : 1;
        const d = nsig - 1;
        const sciWidth = neg + (d > 0 ? 1 : 0) + d + 4 + e;
        const exact = decimalFromDoubleExact(x);
        // StringFromReal: sprintf("%*.*f", w, d, x), padded to the width (1e23 with scipen 20, whose 15
        // digits round up to a power of ten, is " 99999999999999991611392"), or sprintf("%.*e", d, x):
        if (fixedWidth <= sciWidth + scipen)
            return (x === 0 ? "0" : exact.toFixed(rgt, Decimal.ROUND_HALF_EVEN)).padStart(fixedWidth);
        const [mantissa, exponent] = (x === 0 ? "0e+0" : exact.toExponential(d, Decimal.ROUND_HALF_EVEN)).split("e") as [string, string];
        const power = Number(exponent);
        return mantissa + "e" + (power < 0 ? "-" : "+") + String(Math.abs(power)).padStart(2, "0");
    }

    // R's format.c: KP_MAX, R_dec_min_exponent, and the digits as.character uses
    private static readonly KP_MAX = 22;
    private static readonly R_DEC_MIN_EXPONENT = -308;
    private static readonly DIGITS = 15;

    /**
     * R's format.c scientific(): whether x is negative, its power of ten, its number of significant
     * digits (at most 15), and whether rounding it makes it wider (9996 with 3 digits is 1e+04).
     */
    private static scientific(x: number): { neg: number, kpower: number, nsig: number, roundingWidens: boolean }
    {
        const R = RRead.DIGITS;
        if (x === 0)
            return { neg: 0, kpower: 0, nsig: 1, roundingWidens: false };
        const neg = x < 0 ? 1 : 0;
        const r = Math.abs(x);
        let kp = Math.floor(Math.log10(r)) - R + 1;
        // (r_prec, worked out in long double; tiny numbers are first scaled up in double precision)
        let rPrec: Decimal = kp <= RRead.R_DEC_MIN_EXPONENT
            ? decimalFromDoubleExact(r * 1e303).div(new Decimal(10).pow(kp + 303))
            : decimalFromDoubleExact(r).div(new Decimal(10).pow(kp));
        if (rPrec.lt(new Decimal(10).pow(R - 1)))
        {
            rPrec = rPrec.times(10);
            kp--;
        }
        // nearbyintl: to the nearest whole number, ties to even
        let alpha = rPrec.toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN);
        let nsig = R;
        for (let j = 1; j <= R; j++)
        {
            alpha = alpha.div(10);
            if (alpha.isInteger())
                nsig--;
            else
                break;
        }
        if (nsig === 0)
        {
            nsig = 1;
            kp += 1;
        }
        const kpower = kp + R - 1;
        const rgt = Math.min(Math.max(R - kpower, 0), RRead.KP_MAX);
        const fuzz = 0.5 / 10 ** rgt;
        const roundingWidens = kpower > 0 && kpower <= RRead.KP_MAX && r < 10 ** kpower - fuzz;
        return { neg, kpower, nsig, roundingWidens };
    }

    private static readLenString(d: DataInputStream): string | null
    {
        const len = d.readInt();
        if (len < 0)
            return null;
        const chars = new Uint8Array(len);
        d.readFully(chars);
        return new TextDecoder("utf-8").decode(chars);
    }

    // PORT-NOTE: Java reads the file through a (possibly gzip) stream; here the whole file is
    // decompressed into memory.
    private static openInputStream(rFilePath: JavaFile): Uint8Array
    {
        const bytes = rFilePath.readAllBytes();
        const firstBytes = new DataInputStream(bytes);
        firstBytes.readFully(new Uint8Array(10));
        if (bytes[0] === 0x1F && bytes[1] === 0x8B)
        {
            return gunzipSync(bytes);
        }
        //throw new UserException("Unrecognised file format");
        return bytes;
    }
}

// Java: new double[(int)d], which throws NegativeArraySizeException for a negative size
function javaArrayLength(d: number): number
{
    const n = javaDoubleToInt(d);
    if (n < 0)
        throw new RangeError("NegativeArraySizeException: " + n);
    return n;
}
