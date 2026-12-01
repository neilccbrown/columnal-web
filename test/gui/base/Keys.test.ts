// Not a port: that the keys the tests press reach the page as those keys, in each browser.  Playwright gives
// some keys the key codes of the number pad's digits (Home is 36, as is Numpad7), and on CI's Linux, Firefox
// was seen to type "7"s in the expression editor; this shows which keys, if any, arrive as something else.
import { afterEach, describe, expect, test } from "vitest";
import { push } from "./keyboard.js";

const KEYS = ["Home", "End", "Delete", "Backspace", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "PageUp", "PageDown"];

afterEach(() => { document.body.replaceChildren(); });

describe("keys reach the page as pressed", () =>
{
    for (const kind of ["textarea", "contenteditable"] as const)
    {
        test(`in a ${kind}`, async () =>
        {
            const field: HTMLElement = document.createElement(kind === "textarea" ? "textarea" : "div");
            if (kind === "contenteditable")
                field.contentEditable = "true";
            document.body.append(field);
            const seen: string[] = [];
            field.addEventListener("keydown", e => { seen.push(e.key); });
            const results: string[] = [];
            for (const key of KEYS)
            {
                // (Text either side of the caret, so that each key has something it could do)
                if (field instanceof HTMLTextAreaElement)
                {
                    field.value = "ab\ncd";
                    field.setSelectionRange(1, 1);
                }
                else
                {
                    field.textContent = "ab";
                    const range = document.createRange();
                    range.setStart(field.firstChild!, 1);
                    range.collapse(true);
                    getSelection()!.removeAllRanges();
                    getSelection()!.addRange(range);
                }
                field.focus();
                seen.length = 0;
                await push(key);
                const text = field instanceof HTMLTextAreaElement ? field.value : field.textContent;
                // (Delete and Backspace remove a character; no key adds one)
                results.push(`${key}: ${seen.join(",")}${/[0-9]/.test(text) ? " typed " + JSON.stringify(text) : ""}`);
            }
            expect(results).toEqual(KEYS.map(key => `${key}: ${key}`));
        });
    }
});
