// Java: VirtualGrid's nudge scrolling (Container.handlePossibleNudgeEvent, setNudgeScroll, its
// nudgeScrollAnimation, and NudgeScrollSpeed): while something is dragged, a pointer near an edge of the
// scrolled view (or past it) scrolls the view that way, every 100 ms, until the pointer moves away or the
// drag ends.  Used by the grid (dragging a table) and the import dialog (dragging the area to import).

// Java: NudgeScrollSpeed.calculateNudge: the speed (px/s) for a pointer this far inside an edge (negative:
// outside it): within 5 px, 500; within 30 px, 100; else none
export function nudgeSpeed(proximity: number): number
{
    return proximity < 5 ? 500 : proximity < 30 ? 100 : 0;
}

export class NudgeScroll
{
    private speed = { x: 0, y: 0 };
    private timer: ReturnType<typeof setInterval> | null = null;

    /**
     * @param scroller the view that scrolls
     * @param scrolled called after each step, with how far the view scrolled (the pointer stays still as
     *   the content scrolls under it, so what is dragged moves by as much)
     */
    constructor(private readonly scroller: () => HTMLElement | null,
                private readonly scrolled: (dx: number, dy: number) => void = () => {})
    {
    }

    /** The pointer has moved, while dragging (Java: handlePossibleNudgeEvent, when enabled). */
    update(e: { readonly clientX: number, readonly clientY: number }): void
    {
        const s = this.scroller();
        if (s === null)
            return;
        // (The client area, without the scroll bars, as Java's less the bars)
        const r = s.getBoundingClientRect();
        const left = e.clientX - r.left - s.clientLeft, right = r.left + s.clientLeft + s.clientWidth - e.clientX;
        const top = e.clientY - r.top - s.clientTop, bottom = r.top + s.clientTop + s.clientHeight - e.clientY;
        this.speed = { x: nudgeSpeed(right) - nudgeSpeed(left), y: nudgeSpeed(bottom) - nudgeSpeed(top) };
        if (this.speed.x === 0 && this.speed.y === 0)
            this.stop();
        else
            this.timer ??= setInterval(() => this.step(), 100);
    }

    /** The drag has ended (Java: setNudgeScroll(false)). */
    stop(): void
    {
        if (this.timer !== null)
            clearInterval(this.timer);
        this.timer = null;
        this.speed = { x: 0, y: 0 };
    }

    private step(): void
    {
        const s = this.scroller();
        if (s === null)
        {
            this.stop();
            return;
        }
        const before = { left: s.scrollLeft, top: s.scrollTop };
        s.scrollBy({ left: this.speed.x / 10, top: this.speed.y / 10, behavior: "instant" });
        const dx = s.scrollLeft - before.left, dy = s.scrollTop - before.top;
        if (dx !== 0 || dy !== 0)
            this.scrolled(dx, dy);
    }
}
