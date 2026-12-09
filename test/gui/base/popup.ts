// Port of the Java GUI tests' PopupTrait (tests-gui-base): popups that may be in the way are
// dismissed with a middle click, which the app's popups (e.g. ErrorableTextField's) hide on.
// PORT-NOTE: popups are elements here (Reka's popper content, tooltips, menus, listboxes), not windows.
import { page, userEvent } from "vitest/browser";
import { pageUpdated } from "./settled.js";

const POPUPS = "[data-reka-popper-content-wrapper], [role=tooltip], [role=menu], [role=listbox]";

// (A margin around each popup, as callers often click a pixel or two from the point they give: the caret's
// centre and then just right of it)
const NEAR = 3;

// The point in the popup at or nearest to p, if one is there (or near)
function popupAt(p: { x: number, y: number }): { x: number, y: number } | null
{
    for (const popup of document.querySelectorAll(POPUPS))
    {
        const r = popup.getBoundingClientRect();
        if (r.left - NEAR <= p.x && p.x <= r.right + NEAR && r.top - NEAR <= p.y && p.y <= r.bottom + NEAR)
            return { x: Math.min(Math.max(p.x, r.left + 1), r.right - 1), y: Math.min(Math.max(p.y, r.top + 1), r.bottom - 1) };
    }
    return null;
}

async function middleClickAt(p: { x: number, y: number }): Promise<void>
{
    const element = document.elementFromPoint(p.x, p.y);
    if (element === null)
        return;
    const box = element.getBoundingClientRect();
    // On Linux, a middle click in an editable field pastes the last selected text there (and moves the
    // caret), which JavaFX didn't do: so its default is prevented.  (Firefox pastes anyway: its middle
    // paste is turned off in vitest.browser.config.ts)
    const preventPaste = (e: MouseEvent): void => { if (e.button === 1) e.preventDefault(); };
    const events = ["mousedown", "mouseup", "auxclick"] as const;
    for (const type of events)
        window.addEventListener(type, preventPaste, true);
    try
    {
        await userEvent.click(page.elementLocator(element), { button: "middle", position: { x: p.x - box.left, y: p.y - box.top }, force: true });
    }
    finally
    {
        for (const type of events)
            window.removeEventListener(type, preventPaste, true);
    }
}

/**
 * Moves to the point (client coordinates) and middle-clicks there, then middle-clicks in any popup at (or
 * within a few pixels of) the point until none is there (at most 10 times).
 */
export async function moveAndDismissPopupsAtPos(p: { x: number, y: number }): Promise<void>
{
    // (Java always middle-clicked once, as popup windows' positions weren't reliable)
    await middleClickAt(p);
    for (let attempts = 1, at = popupAt(p); at !== null && attempts < 10; attempts++, at = popupAt(p))
    {
        await middleClickAt(at);
        await pageUpdated();
    }
}
