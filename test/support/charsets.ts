// Encoding text as Java does, for tests that write files in a charset (the engine only decodes).  Without
// Node's libraries, as the browser tests use it too.
import type { Charset } from "../../src/engine/java/JavaCharset.js";

/**
 * Java's String.getBytes(charset) (as FileUtils.writeStringToFile uses): UTF-16 is big-endian
 * with a byte order mark.  Characters the charset can't encode become "?".  Only for the charsets the
 * tests use.
 */
export function javaEncode(s: string, charset: Charset): Uint8Array
{
    switch (charset.name())
    {
        case "UTF-8":
            return new TextEncoder().encode(s);
        case "UTF-16":
        {
            const bytes = new Uint8Array(2 + 2 * s.length);
            const view = new DataView(bytes.buffer);
            view.setUint16(0, 0xFEFF);
            for (let i = 0; i < s.length; i++)
                view.setUint16(2 + 2 * i, s.charCodeAt(i));
            return bytes;
        }
        case "ISO-8859-1":
        case "US-ASCII":
        {
            const max = charset.name() === "US-ASCII" ? 0x7F : 0xFF;
            // (By code point, so a surrogate pair is one "?")
            return Uint8Array.from(Array.from(s, c => c.codePointAt(0)! <= max ? c.codePointAt(0)! : 0x3F));
        }
        default:
            throw new Error("javaEncode: no encoder for " + charset.name());
    }
}

/**
 * Java's charset.newEncoder().canEncode(s).  Only for the charsets the tests use (ISO-8859-1,
 * US-ASCII and the Unicode charsets), where it is exact.
 */
export function canEncode(charset: Charset, s: string): boolean
{
    for (let i = 0; i < s.length; i++)
    {
        const c = s.charCodeAt(i);
        // An unpaired surrogate can't be encoded in any charset:
        if (c >= 0xD800 && c <= 0xDBFF)
        {
            const next = s.charCodeAt(i + 1);
            if (!(next >= 0xDC00 && next <= 0xDFFF))
                return false;
            i++;
            if (!charset.name().startsWith("UTF"))
                return false;
            continue;
        }
        if (c >= 0xDC00 && c <= 0xDFFF)
            return false;
        if (charset.name() === "ISO-8859-1" && c > 0xFF)
            return false;
        if (charset.name() === "US-ASCII" && c > 0x7F)
            return false;
    }
    return true;
}
