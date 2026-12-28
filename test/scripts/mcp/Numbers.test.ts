// The MCP view's number layout (scripts/mcp/view/numbers.ts) against the app's.
import { expect, test } from "vitest";
import { layoutNumbers } from "../../../scripts/mcp/view/numbers.js";
import { columnDisplays } from "../../../src/gui/grid/cellDisplay.js";
import { NumberColumnFormatter } from "../../../src/gui-logic/stf/gui/dtf/NumberColumnFormatter.js";

const SIZES = { left: 10, right: 8, dot: 4 };

const COLUMNS: readonly (readonly string[])[] = [
    ["2.5", "7", "7.25", "120"],
    ["1", "2", "3"],
    ["-0.5", "-12.125", "1000000"],
    ["3.14159265358979", "2.5", "-1"],
    ["123456789012345", "0.000001", "-987654321098765"],
    ["0"],
];

test("Lays numbers out as the app does, at various widths", () =>
{
    // (Set after importing cellDisplay, which sets one that measures the page's)
    NumberColumnFormatter.measureDigitSizes = () => new NumberColumnFormatter.DigitSizes(SIZES.left, SIZES.right, SIZES.dot);
    for (const width of [20, 40, 60, 100, 300])
    {
        for (const column of COLUMNS)
        {
            const app = columnDisplays(column.map(text => ({ kind: "value", text })), true, true, width);
            const view = layoutNumbers(column, width, SIZES);
            expect(view.map((p, i) => p === null ? column[i]! : p.integer + p.dot + p.fraction), `${column.join(" ")} at ${width}`)
                .toEqual(app.map(d => d!.spans.map(s => s.text).join("")));
            expect(view.map(p => p?.dot === "." && !p.dotVisible), `dots of ${column.join(" ")} at ${width}`)
                .toEqual(app.map(d => d!.spans.some(s => s.text === "." && s.classes.includes("stf-number-dot-invisible"))));
        }
    }
});
