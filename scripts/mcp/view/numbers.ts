// How a number column's cells are laid out: aligned on the decimal point, and shortened with an
// ellipsis to fit.  The same as the app's NumberColumnFormatter (src/gui-logic/stf/gui/dtf/), which
// the view doesn't use as it would bring most of the engine into the view's page; a test
// (test/scripts/mcp/Numbers.test.ts) checks that they agree.

export interface DigitSizes
{
    // The widths of a digit before the point, a digit after it, and the point:
    readonly left: number;
    readonly right: number;
    readonly dot: number;
}

export interface NumberParts
{
    readonly integer: string;
    // Empty when no number in the column has a fraction; a point which is there only to take up room
    // isn't visible
    readonly dot: string;
    readonly dotVisible: boolean;
    readonly fraction: string;
}

const ELLIPSIS = "…";
const NUMBER = /^(-?\d+)(?:\.(\d+))?$/;

/** The parts of each cell's text, or null for a cell which isn't a number (or is absent). */
export function layoutNumbers(texts: readonly (string | null)[], width: number, sizes: DigitSizes): (NumberParts | null)[]
{
    const numbers = texts.map(text =>
    {
        const match = text === null ? null : NUMBER.exec(text);
        return match === null ? null : { integer: match[1]!, fraction: (match[2] ?? "").replace(/0+$/, "") };
    });
    const present = numbers.filter(n => n !== null);
    let maxLeft = Math.max(1, ...present.map(n => n.integer.length));
    let maxRight = Math.max(0, ...present.map(n => n.fraction.length));
    // (Allowing some padding)
    const room = (right: number): number => Math.floor((width - 8 - (right === 0 ? 0 : sizes.dot) - right * sizes.right) / sizes.left);
    // Shorten the fractions first, to no less than two places, then the integer parts:
    const minimum = Math.min(2, maxRight);
    while (room(maxRight) < maxLeft && maxRight > minimum && maxRight > 1)
        maxRight -= 1;
    while (room(maxRight) < maxLeft && maxLeft > 1)
        maxLeft -= 1;
    const onlyEllipsis = room(maxRight) < maxLeft;

    return numbers.map(number =>
    {
        // (With no room at all, the app leaves each number's text as it is)
        if (number === null || onlyEllipsis)
            return null;
        let fraction = number.fraction.padEnd(maxRight, " ");
        if (fraction.length > maxRight)
            fraction = fraction.substring(0, Math.max(0, maxRight - 1)) + ELLIPSIS;
        let integer = number.integer;
        if (integer.length > maxLeft)
        {
            integer = integer.startsWith("-")
                ? "-" + ELLIPSIS + integer.substring(integer.length - maxLeft + 2)
                : ELLIPSIS + integer.substring(integer.length - maxLeft + 1);
        }
        return { integer, dot: fraction === "" ? "" : ".", dotVisible: maxRight > 0 && number.fraction !== "", fraction };
    });
}
