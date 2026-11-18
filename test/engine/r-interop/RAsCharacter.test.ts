// Checks RRead.realToString (R's as.character of a double, which reading an R "deferred string" needs)
// against webR's R: scripts/golden/r-as-character.mjs writes golden/r-as-character.txt, each line the
// double's bits (hex, big-endian)|scipen|R's as.character.
import { describe, expect, test } from "vitest";
import golden from "./golden/r-as-character.txt?raw";
import { RRead } from "../../../src/engine/r-interop/rinterop/RRead.js";

const cases = golden.split(/\r?\n/).filter(l => l.length > 0).map(line =>
{
    const [hex, scipen, expected] = line.split("|") as [string, string, string];
    const view = new DataView(new ArrayBuffer(8));
    view.setBigUint64(0, BigInt("0x" + hex));
    return { hex, x: view.getFloat64(0), scipen: Number(scipen), expected };
});

// Below about 1e-290, R scales the number up in double precision before rounding it to 15 digits
// (format.c's R_dec_min_exponent case), and webR's then loses digits (a subnormal such as
// 9.18284973129633e-310 is "9e-310"), which isn't worth copying: these show all 15 digits.
const tiny = (x: number): boolean => x !== 0 && Math.abs(x) < 1e-290;

describe("R's as.character of a double", () =>
{
    test("matches R", () =>
    {
        expect(cases.length).toBeGreaterThan(3000);
        const wrong = cases.filter(c => !Number.isNaN(c.x) && !tiny(c.x) && RRead.realToString(c.x, c.scipen) !== c.expected)
            .map(c => `${c.hex} (${c.x}) scipen ${c.scipen}: R ${c.expected}, port ${RRead.realToString(c.x, c.scipen)}`);
        expect(wrong).toEqual([]);
    });

    test("tiny numbers show 15 significant digits, where R may show fewer", () =>
    {
        const tinyCases = cases.filter(c => tiny(c.x));
        expect(tinyCases.length).toBeGreaterThan(20);
        for (const c of tinyCases)
        {
            // The port's 15 digits read back as the number, to within the 15th digit; R's are near it:
            const port = RRead.realToString(c.x, c.scipen)!;
            expect(Math.abs(Number(port) - c.x)).toBeLessThanOrEqual(Math.abs(c.x) * 1e-14);
            expect(Math.abs(Number(c.expected) / c.x - 1)).toBeLessThan(0.5);
        }
    });

    // R gives "NaN", but RRead can't tell NaN from NA once it has read the number (see realToString):
    test("NaN is NA", () =>
    {
        expect(cases.filter(c => Number.isNaN(c.x)).every(c => c.expected === "NaN")).toBe(true);
        expect(RRead.realToString(NaN, 0)).toBeNull();
    });
});
