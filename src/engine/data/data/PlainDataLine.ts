// Not a port: a faster way to load the commonest data lines (Phase 13 step 4).
import type { Decimal } from "../../java/JavaBigDecimal.js";
import type { TemporalAccessor } from "../../java/time/TemporalAccessor.js";
import { GrammarUtility } from "../../parsers/grammar/GrammarUtility.js";
import { DataTypeUtility } from "../../types/data/datatype/DataTypeUtility.js";
import { DateTimeInfo } from "../../types/data/datatype/DateTimeInfo.js";
import { Utility } from "../../utility/utility/Utility.js";

/** A tag, for PlainDataLine.tagged: its name, and for one with an inner value, how to read that. */
export interface PlainTag
{
    readonly name: string;
    // Null if no inner value; a reader giving null if it can't read the inner type
    readonly inner: ((line: PlainDataLine) => unknown) | null;
}

/**
 * A data line (as Utility.getDetailLines gives it: trimmed, then a newline) read without ANTLR, for the
 * plain values of the commonest columns: numbers, text, booleans, dates and times without a zone, and
 * tagged values (such as Optional's) of those.
 * Each read gives the value that DataParser2's rule (DataType.loadNumber, loadString, loadBool,
 * DateTimeInfo.parse) gives for the same text, or null where the text is anything else: an @INVALID
 * item, any form the reads here do not take, or any character they do not expect.  The caller then
 * loads the whole line with ANTLR, which gives its values or its error.
 *
 * (ANTLR re-runs its lexer's ATN at each line for some characters, such as a decimal's "." and the letters
 * of true and false, which can start an UNQUOTED_IDENT, whose predicate stops the lexer caching them.)
 *
 * The reads keep to the tokens of DataLexer2: digits are ASCII and a run of them is read whole (as the
 * lexer's POSITIVE_INTEGER), white space is spaces and tabs, and each item may be followed by white space
 * (each rule's WS?), as may each comma.
 */
export class PlainDataLine
{
    private readonly line: string;
    private pos = 0;

    public constructor(line: string)
    {
        this.line = line;
    }

    // White space (the lexer's WS, as startRow's and each rule's WS?)
    public skipSpaces(): void
    {
        let c = this.line.charCodeAt(this.pos);
        while (c === 0x20 || c === 0x09)
            c = this.line.charCodeAt(++this.pos);
    }

    // The comma between items, with the white space after it (the comma rule)
    public comma(): boolean
    {
        if (this.line.charCodeAt(this.pos) !== 0x2c /* , */)
            return false;
        this.pos += 1;
        this.skipSpaces();
        return true;
    }

    // The end of the line: its newline, and nothing after (the endRow rule)
    public end(): boolean
    {
        return this.pos === this.line.length - 1 && this.line.charCodeAt(this.pos) === 0x0a;
    }

    // An item ends at white space, a comma, a closing bracket (of a tagged value) or the newline: any other
    // character might join it into another token, so the line is left to ANTLR
    private itemEnded(): boolean
    {
        const c = this.line.charCodeAt(this.pos);
        if (c !== 0x20 && c !== 0x09 && c !== 0x2c && c !== 0x29 /* ) */ && c !== 0x0a)
            return false;
        this.skipSpaces();
        return true;
    }

    /**
     * As the tag rule, with the name unquoted, then for a tag with an inner value the value in round
     * brackets.  Gives the tag's index and inner value.
     */
    public tagged(tags: readonly PlainTag[]): { readonly index: number, readonly inner: unknown } | null
    {
        // The longest tag name which is here:
        let index = -1;
        for (let i = 0; i < tags.length; i++)
        {
            const name = tags[i]!.name;
            if (this.line.startsWith(name, this.pos) && (index === -1 || name.length > tags[index]!.name.length))
                index = i;
        }
        if (index === -1)
            return null;
        const tag = tags[index]!;
        // (The lexer reads these as TRUE and FALSE, not as a tag's name)
        if (tag.name === "true" || tag.name === "false")
            return null;
        this.pos += tag.name.length;
        // The name must end here.  (A space and more letters would be part of the name, but then what is
        // expected next, a bracket, comma or newline, is not found.)
        const next = this.line.charCodeAt(this.pos);
        if (next !== 0x28 /* ( */ && !this.itemEnded())
            return null;
        if (tag.inner === null)
            return { index, inner: null };
        if (!this.isAt(0x28))
            return null;
        this.skipSpaces();
        const inner = tag.inner(this);
        if (inner === null || !this.isAt(0x29 /* ) */))
            return null;
        this.skipSpaces();
        return { index, inner };
    }

    // A run of ASCII digits, read whole; false if none
    private digits(): boolean
    {
        const start = this.pos;
        let c = this.line.charCodeAt(this.pos);
        while (c >= 0x30 && c <= 0x39)
            c = this.line.charCodeAt(++this.pos);
        return this.pos > start;
    }

    private isAt(c: number): boolean
    {
        if (this.line.charCodeAt(this.pos) !== c)
            return false;
        this.pos += 1;
        return true;
    }

    // As the number rule: a sign, digits, and a dot and digits (here only with digits after the dot)
    public number(): Decimal | null
    {
        const start = this.pos;
        const c = this.line.charCodeAt(this.pos);
        if (c === 0x2b /* + */ || c === 0x2d /* - */)
            this.pos += 1;
        if (!this.digits())
            return null;
        if (this.isAt(0x2e /* . */) && !this.digits())
            return null;
        const text = this.line.substring(start, this.pos);
        if (!this.itemEnded())
            return null;
        // (May throw UserException, which the caller takes as a line for ANTLR)
        return Utility.parseNumber(text);
    }

    // As the string rule: the lexer's STRING, with its escapes
    public string(): string | null
    {
        const start = this.pos;
        if (!this.isAt(0x22 /* " */))
            return null;
        for (;;)
        {
            const c = this.line.charCodeAt(this.pos);
            if (Number.isNaN(c) || c === 0x0a || c === 0x0d)
                return null;
            this.pos += 1;
            if (c === 0x22)
                break;
            if (c === 0x5e /* ^ */)
            {
                if (this.pos >= this.line.length || !"tqrnac".includes(this.line.charAt(this.pos)))
                    return null;
                this.pos += 1;
            }
        }
        const text = this.line.substring(start, this.pos);
        if (!this.itemEnded())
            return null;
        return DataTypeUtility.value(GrammarUtility.processEscapes(text));
    }

    // As the bool rule: the lexer's TRUE or FALSE
    public bool(): boolean | null
    {
        let value: boolean;
        if (this.line.startsWith("true", this.pos))
        {
            value = true;
            this.pos += 4;
        }
        else if (this.line.startsWith("false", this.pos))
        {
            value = false;
            this.pos += 5;
        }
        else
            return null;
        if (!this.itemEnded())
            return null;
        return DataTypeUtility.value(value);
    }

    // As DateTimeInfo.parse, for the types without a zone: the tokens of ymd, ym, localTime or
    // localDateTime, then the same conversion of their text
    public temporal(dateTimeInfo: DateTimeInfo): TemporalAccessor | null
    {
        const start = this.pos;
        let ok: boolean;
        switch (dateTimeInfo.getType())
        {
            case DateTimeInfo.DateTimeType.YEARMONTHDAY:
                ok = this.ymd();
                break;
            case DateTimeInfo.DateTimeType.YEARMONTH:
                ok = this.digits() && this.isAt(0x2d /* - */) && this.digits();
                break;
            case DateTimeInfo.DateTimeType.TIMEOFDAY:
                ok = this.time();
                break;
            case DateTimeInfo.DateTimeType.DATETIME:
                if (!this.ymd())
                    return null;
                this.skipSpaces();
                ok = this.time();
                break;
            default:
                return null;
        }
        if (!ok)
            return null;
        const text = this.line.substring(start, this.pos);
        if (!this.itemEnded())
            return null;
        // (May throw UserException, which the caller takes as a line for ANTLR)
        return dateTimeInfo.parseText(text);
    }

    private ymd(): boolean
    {
        return this.digits() && this.isAt(0x2d /* - */) && this.digits() && this.isAt(0x2d) && this.digits();
    }

    private time(): boolean
    {
        if (!(this.digits() && this.isAt(0x3a /* : */) && this.digits() && this.isAt(0x3a) && this.digits()))
            return false;
        return !this.isAt(0x2e /* . */) || this.digits();
    }
}
