// The grid's scroll to the selection (Java: VirtualGrid.smoothScrollToEnsureVisible) judges what's in view
// from where a smooth scroll under way is going, as Java's did (its scroll position moved to the
// destination at once, the animation a translation over it).
import { afterEach, expect, test } from "vitest";
import { CellPosition } from "../../../src/engine/data/data/CellPosition.js";
import { Sort } from "../../../src/engine/transformations/transformations/Sort.js";
import { Either } from "../../../src/engine/utility-adt/utility/adt/Either.js";
import { Pair } from "../../../src/engine/utility-adt/utility/adt/Pair.js";
import { waitForScrollToStop } from "../base/scrollTo.js";
import { at, closeStarted, columnId, start, tableId } from "../transformations/fixtures.js";

afterEach(closeStarted);

test("a cell selected during a smooth scroll is in view where the scroll stops", async () =>
{
    // (A table at column 40, so the grid is wide)
    const a = await start(mgr => mgr.record(new Sort(mgr, at("S", 1, 40), tableId("T"), [new Pair(columnId("A"), Sort.Direction.ASCENDING)])));
    const grid = a.mainWindow()!.grid()!.grid;
    const scroller = document.querySelector<HTMLElement>("[data-testid=grid]")!;
    const select = (column: number): void => grid.findAndSelect(Either.left(new CellPosition(CellPosition.row(10), CellPosition.col(column))));
    const inView = (column: number): boolean => grid.sumColumnWidths(0, column) >= scroller.scrollLeft - 1
        && grid.sumColumnWidths(0, column + 1) <= scroller.scrollLeft + scroller.clientWidth + 1;

    select(50);
    await waitForScrollToStop();
    expect(inView(50)).toBe(true);
    expect(inView(48)).toBe(true);
    // A scroll left begins, to column 5; before it moves, column 48 is selected, in view where the grid is
    // but not where it is going:
    select(5);
    select(48);
    await waitForScrollToStop();
    expect(inView(48), `column 48 at ${grid.sumColumnWidths(0, 48)}, scrolled to ${scroller.scrollLeft}`).toBe(true);
});
