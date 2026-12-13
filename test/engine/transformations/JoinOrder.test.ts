// Join's rows (the secondary rows found by a hash of their keys: Phase 13 step 4) against Java's: each
// primary row in turn, with every secondary row whose keys compareValues finds equal, in order, and (for a
// left join) the primary row alone if none; or the same error, where Java's reads stop at one.
import { describe } from "vitest";
import type { ExpressionIdentifier } from "../../../src/engine/anns/Annotations.js";
import type { Column } from "../../../src/engine/data/data/Column.js";
import { ColumnUtility } from "../../../src/engine/data/data/ColumnUtility.js";
import { EditableRecordSet } from "../../../src/engine/data/data/EditableRecordSet.js";
import { ImmediateDataSource } from "../../../src/engine/data/data/ImmediateDataSource.js";
import { Table } from "../../../src/engine/data/data/Table.js";
import { ColumnId } from "../../../src/engine/identifiers/id/ColumnId.js";
import { TableId } from "../../../src/engine/identifiers/id/TableId.js";
import type { RecordSet } from "../../../src/engine/data/data/RecordSet.js";
import type { JavaRandom } from "../../../src/engine/java/JavaRandom.js";
import { Join } from "../../../src/engine/transformations/transformations/Join.js";
import { Either } from "../../../src/engine/utility-adt/utility/adt/Either.js";
import { Pair } from "../../../src/engine/utility-adt/utility/adt/Pair.js";
import { InvalidImmediateValueException } from "../../../src/engine/utility-error/error/InvalidImmediateValueException.js";
import { InternalException } from "../../../src/engine/utility-error/error/InternalException.js";
import { UserException } from "../../../src/engine/utility-error/error/UserException.js";
import { TaggedValue } from "../../../src/engine/utility/utility/TaggedValue.js";
import { IdentifierUtility } from "../../../src/engine/utility/utility/IdentifierUtility.js";
import { Utility } from "../../../src/engine/utility/utility/Utility.js";
import type { Value } from "../../../src/engine/utility/utility/Value.js";
import { assertEquals } from "../../support/junit.js";
import { propertyTest } from "../../support/quickcheck.js";
import { GenRandom } from "../tests-basic/fixtures/gen/GenRandom.js";
import { TFunctionUtil } from "../tests-functions/fixtures/functions/TFunctionUtil.js";
import { GenImmediateData } from "../tests-tables/fixtures/gen/GenImmediateData.js";

// A cell, shown, or its error
function show(column: Column, index: number): string
{
    try
    {
        return String(column.getType().getCollapsed(index));
    }
    catch (e)
    {
        if (e instanceof UserException || e instanceof InternalException)
            return "error: " + e.getLocalizedMessage();
        throw e;
    }
}

function message(e: unknown): string
{
    return e instanceof UserException || e instanceof InternalException ? e.getLocalizedMessage() : String(e);
}

function length(rs: RecordSet): number
{
    let n = 0;
    while (rs.indexValid(n))
        n++;
    return n;
}

// Java's join: the (primary, secondary) row pairs, secondary -1 for a primary row alone; or the error
function javaJoin(primary: RecordSet, secondary: RecordSet, keys: readonly Pair<Column, Column>[], left: boolean): [number, number][] | string
{
    const pairs: [number, number][] = [];
    try
    {
        for (let p = 0; primary.indexValid(p); p++)
        {
            let found = false;
            for (let s = 0; secondary.indexValid(s); s++)
            {
                if (keys.every(k => Utility.compareValues(k.getFirst().getType().getCollapsed(p), k.getSecond().getType().getCollapsed(s)) === 0))
                {
                    found = true;
                    pairs.push([p, s]);
                }
            }
            if (!found && left)
                pairs.push([p, -1]);
        }
    }
    catch (e)
    {
        // (Any error: compareValues may throw others, as Java's ClassCastException, for keys of different types)
        return message(e);
    }
    return pairs;
}

// A copy of the table with its columns renamed (so that the join's are not the same), and its rows drawn at
// random, with repeats, so that a row may match several, in an order unlike the original's
function copyTable(data: GenImmediateData.ImmediateData_Mgr, table: Table, r: JavaRandom): Table
{
    const rs = table.getData();
    const n = length(rs);
    const rows = Array.from({ length: n === 0 ? 0 : r.nextInt(0, 2 * n) }, () => r.nextInt(n));
    const columns = rs.getColumns().map((c, i) =>
    {
        const values = rows.map(row =>
        {
            try
            {
                return Either.right<string, Value>(c.getType().getCollapsed(row));
            }
            catch (e)
            {
                if (e instanceof InvalidImmediateValueException)
                    return Either.left<string, Value>(e.getInvalid());
                throw e;
            }
        });
        return ColumnUtility.makeImmediateColumn(c.getType().getType(), new ColumnId(IdentifierUtility.identNum("Copy" as ExpressionIdentifier, i)), values, c.getDefaultValue()!);
    });
    const copy = new ImmediateDataSource(data.mgr, new Table.InitialLoadDetails(new TableId("Copy"), null, null, null), new EditableRecordSet(columns, () => rows.length));
    data.mgr.record(copy);
    return copy;
}

describe("JoinOrder", () =>
{
    propertyTest("the rows of Java's join, in its order", [new GenImmediateData({ numTables: { minTables: 1, maxTables: 2 } }), new GenRandom()], (data: GenImmediateData.ImmediateData_Mgr, r: JavaRandom) =>
    {
        const primaryTable = data.data[0]!;
        // (A table joined with a copy of itself, its rows reordered and repeated, or with another)
        const secondaryTable = data.data.length === 1 ? copyTable(data, primaryTable, r) : data.data[1]!;
        const primary = primaryTable.getData();
        const secondary = secondaryTable.getData();
        // One or two keys, each with a secondary column of the same type where there is one
        const keys: Pair<Column, Column>[] = [];
        const keyCount = 1 + r.nextInt(2);
        for (let i = 0; i < keyCount; i++)
        {
            const p = primary.getColumns()[r.nextInt(primary.getColumns().length)]!;
            const sameType = secondary.getColumns().filter(s => s.getType().getType().equals(p.getType().getType()));
            const choices = sameType.length > 0 && r.nextInt(5) !== 0 ? sameType : secondary.getColumns();
            keys.push(new Pair(p, choices[r.nextInt(choices.length)]!));
        }
        const left = r.nextBoolean();

        const expected = javaJoin(primary, secondary, keys, left);
        const join = new Join(data.mgr, TFunctionUtil.ILD, primaryTable.getId(), secondaryTable.getId(), left, keys.map(k => new Pair(k.getFirst().getName(), k.getSecond().getName())));
        const result = join.getData();
        let actualLength: number | string;
        try
        {
            actualLength = length(result);
        }
        catch (e)
        {
            actualLength = message(e);
        }
        if (typeof expected === "string")
        {
            assertEquals("the error", expected, actualLength);
            return;
        }
        assertEquals("rows", expected.length, actualLength);
        // The result's columns are the primary's then the secondary's
        const resultColumns = result.getColumns();
        primary.getColumns().forEach((c, i) =>
            assertEquals("primary column " + c.getName().getRaw(), expected.map(([p]) => show(c, p)), expected.map((_, row) => show(resultColumns[i]!, row))));
        if (!left)
        {
            secondary.getColumns().forEach((c, i) =>
                assertEquals("secondary column " + c.getName().getRaw(), expected.map(([, s]) => show(c, s)), expected.map((_, row) => show(resultColumns[primary.getColumns().length + i]!, row))));
        }
        else
        {
            // (Wrapped in an optional, None, tag 0, where there is no secondary row)
            assertEquals("unmatched rows", expected.map(([, s]) => s === -1), expected.map((_, row) => Utility.cast(resultColumns[primary.getColumns().length]!.getType().getCollapsed(row), TaggedValue).getTagIndex() === 0));
        }
    });
});
