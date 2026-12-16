// The book renders from its AsciiDoc (scripts/book.ts, Phase 13 step 6).
import { expect, test } from "vitest";
import { renderBook } from "../../scripts/book.js";

test("the book renders whole: every include found, every contents link to a section, no scripts", async () =>
{
    const book = await renderBook();
    expect(book.warnings).toEqual([]);
    expect(book.title).toBe("Columnal Book (Early Access)");
    expect(book.byline).toBe("Neil Brown · v0.5, 2019-10-18");
    // A chapter of each included file, and the one from the video scripts:
    for (const id of ["_introduction", "_columnal_in_a_minute", "_columnals_three_key_features", "_tagged_types", "_units", "_date_and_time_types", "_record_types", "_lists", "_types_when_to_use_which", "_immutability", "_transformations", "_sorting", "_filtering", "_concatenate", "_join", "_expressions_2", "_expression_literals"])
        expect(book.body, id).toContain(`id="${id}"`);
    const links = [...book.contents.matchAll(/href="#([^"]+)"/g)].map(m => m[1]!);
    expect(links.length).toBeGreaterThan(40);
    for (const id of links)
        expect(book.body, id).toContain(`id="${id}"`);
    expect(book.body.match(/<table/g)?.length).toBe(19);
    // The website's analytics script is left out:
    expect(book.body).not.toMatch(/<script|plausible/);
});
