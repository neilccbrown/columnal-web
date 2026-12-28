// A custom column display is saved with the columns it hides.  (Java left the list out, with a TODO.)
import { describe, expect, test } from "vitest";
import { CellPosition } from "../../../src/engine/data/data/CellPosition.js";
import { EditableRecordSet } from "../../../src/engine/data/data/EditableRecordSet.js";
import { ImmediateDataSource } from "../../../src/engine/data/data/DataSources.js";
import { KnownLengthRecordSet } from "../../../src/engine/data/data/KnownLengthRecordSet.js";
import { Table } from "../../../src/engine/data/data/Table.js";
import type { TableManager } from "../../../src/engine/data/data/TableManager.js";
import { ColumnId } from "../../../src/engine/identifiers/id/ColumnId.js";
import { TableId } from "../../../src/engine/identifiers/id/TableId.js";
import { DummyManager } from "../tests-functions/fixtures/DummyManager.js";

function save(mgr: TableManager): string
{
    const saver = new Table.FullSaver([]);
    mgr.save(null, saver);
    return saver.getCompleteFile();
}

describe("SaveHiddenColumns", () =>
{
    test("the hidden columns of a custom display are loaded again", () =>
    {
        const original = DummyManager.make();
        const table = new ImmediateDataSource(original, new Table.InitialLoadDetails(new TableId("Table1"), null, CellPosition.ORIGIN.offsetByRowCols(1, 1), null), new EditableRecordSet(new KnownLengthRecordSet([], 0)));
        original.record(table);
        // Including a name with a space, and one which is a keyword of the section:
        const hidden = ["A", "Two words", "ALL"];
        table.setShowColumns(Table.Display.CUSTOM, hidden.map(c => new ColumnId(c)));

        const saved = save(original);
        const mgr = DummyManager.make();
        expect(mgr.loadAll(saved, () => {}).errors).toEqual([]);
        const [display, isShown] = [mgr.getAllTables()[0]!.getShowColumns().getFirst(), mgr.getAllTables()[0]!.getShowColumns().getSecond()];
        expect(display).toBe(Table.Display.CUSTOM);
        for (const column of hidden)
            expect(isShown(new ColumnId(column)), column).toBe(false);
        expect(isShown(new ColumnId("B"))).toBe(true);
        expect(save(mgr)).toBe(saved);
    });
});
