// Sections of a file of a type which isn't known are kept when it is saved again, and warned about.  (Java
// dropped them, with a TODO.)
import { describe, expect, test } from "vitest";
import { CellPosition } from "../../../src/engine/data/data/CellPosition.js";
import { GridComment } from "../../../src/engine/data/data/GridComment.js";
import { Table } from "../../../src/engine/data/data/Table.js";
import type { TableManager } from "../../../src/engine/data/data/TableManager.js";
import { SaveTag } from "../../../src/engine/identifiers/id/SaveTag.js";
import { DummyManager } from "../tests-functions/fixtures/DummyManager.js";

function save(mgr: TableManager): string
{
    const saver = new Table.FullSaver(["COLUMNWIDTH 0 200"]);
    mgr.save(null, saver);
    return saver.getCompleteFile();
}

const FUTURE = "FUTURE @BEGIN XY\nXY some stuff\nXY   indented \u00e9 \ud83d\ude00\n@END XY FUTURE\n";
const OTHER = "OTHER @BEGIN ZZ\r\nZZ more\r\n@END ZZ OTHER\r\n";

function load(content: string): { mgr: TableManager, warnings: string[] }
{
    const mgr = DummyManager.make();
    const loaded = mgr.loadAll(content, () => {});
    return { mgr, warnings: loaded.errors.map(e => e.toPlain()) };
}

describe("LoadUnknownContent", () =>
{
    test("unknown sections are saved again as they were, and warned about", () =>
    {
        const original = DummyManager.make();
        original.addComment(new GridComment(SaveTag.generateRandom(), "Hello", new CellPosition(CellPosition.row(1), CellPosition.col(1)), 2, 2));
        const base = save(original);
        const { mgr, warnings } = load(base + FUTURE + OTHER + FUTURE);
        expect(warnings).toEqual(["This file has content Columnal doesn't recognise (FUTURE, OTHER). It will be kept, but not used."]);

        const saved = save(mgr);
        expect(saved.split(FUTURE).length).toBe(3);
        expect(saved).toContain(OTHER);
        // And the same again from what was saved, which doesn't grow:
        const again = load(saved);
        expect(again.warnings).toEqual(warnings);
        expect(save(again.mgr)).toBe(saved);
    });

    // Java's bug: the last comment ran into the DISPLAY section, and the file didn't load
    test("a file with comments loads again, including one already saved wrongly", () =>
    {
        const original = DummyManager.make();
        for (const [text, row] of [["First", 1], ["@END XY COMMENTDISPLAY", 5]] as const)
            original.addComment(new GridComment(SaveTag.generateRandom(), text, new CellPosition(CellPosition.row(row), CellPosition.col(1)), 2, 2));
        const saved = save(original);
        const broken = saved.replace("COMMENT\nDISPLAY @BEGIN", "COMMENTDISPLAY @BEGIN");
        expect(broken).not.toBe(saved);
        for (const content of [saved, broken])
        {
            const { mgr, warnings } = load(content);
            expect(warnings).toEqual([]);
            expect(save(mgr)).toBe(saved);
        }
    });

    test("loading another file forgets them", () =>
    {
        const base = save(DummyManager.make());
        const { mgr } = load(base + FUTURE);
        expect(mgr.loadAll(base, () => {}).errors).toEqual([]);
        expect(save(mgr)).not.toContain("FUTURE");
    });

    test("a file with none is saved as before", () =>
    {
        const base = save(DummyManager.make());
        const { mgr, warnings } = load(base);
        expect(warnings).toEqual([]);
        expect(save(mgr)).toBe(base);
    });
});
