// The completion list's scroll position as its completions change (Java went back to the top each time,
// with a TODO to keep the position).
import { describe, expect, test } from "vitest";
import { StyledString } from "../../../src/engine/utility-error/styled/StyledString.js";
import { LexCompletion } from "../../../src/gui-logic/lex-editor-completion/gui/lexeditor/completion/LexCompletion.js";
import { LexCompletionGroup } from "../../../src/gui-logic/lex-editor-completion/gui/lexeditor/completion/LexCompletionGroup.js";
import { LexCompletionList } from "../../../src/gui-logic/lex-editor-completion/gui/lexeditor/completion/LexCompletionList.js";

const ROW = LexCompletionList.ITEM_HEIGHT;
const items = Array.from({ length: 60 }, (_, i) => new LexCompletion(0, 10, "item" + i));
const group = (from: number, to: number): LexCompletionGroup => new LexCompletionGroup(items.slice(from, to), StyledString.s("Things"), 2);

// A list of all the items, with item n selected (by moving down to it)
function listAt(n: number): LexCompletionList
{
    const list = new LexCompletionList({ complete: () => {}, insert: () => {} });
    list.setCompletions([group(0, 60)]);
    for (let i = 0; i <= n; i++)
        list.down();
    return list;
}

// Where item n of the first group shows, from the top of the list
const shownAt = (list: LexCompletionList, n: number): number => ROW * (n + 1) - list.getScrollPosition();

describe("LexCompletionListScroll", () =>
{
    test("the selected item stays where it was when the list narrows", () =>
    {
        const list = listAt(40);
        const before = shownAt(list, 40);
        list.setCompletions([group(10, 60)]);
        expect(list.getSelectedItem()).toBe(items[40]);
        // (Now the 31st)
        expect(shownAt(list, 30)).toBe(before);
    });

    test("it stays in sight when the list becomes too short to keep it there", () =>
    {
        const list = listAt(40);
        list.setCompletions([group(40, 60)]);
        expect(list.getSelectedItem()).toBe(items[40]);
        expect(list.getScrollPosition()).toBe(0);
    });

    test("without a selected item, the list is at its top", () =>
    {
        const list = listAt(40);
        list.setCompletions([group(41, 60)]);
        expect(list.getSelectedItem()).toBeNull();
        expect(list.getScrollPosition()).toBe(0);
    });
});
