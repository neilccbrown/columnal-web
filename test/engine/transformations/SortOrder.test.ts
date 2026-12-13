// Sort's order (one sort of all the rows: Phase 13 step 4) against Java's: ordering by selection, each next
// row the first of those left, in the source's order, with the lowest key.  The two must agree on rows with
// equal keys too, which testSort (PropRunTransformation) does not check.
import { describe } from "vitest";
import type { Column } from "../../../src/engine/data/data/Column.js";
import { InvalidImmediateValueException } from "../../../src/engine/utility-error/error/InvalidImmediateValueException.js";
import { javaStringCompare } from "../../../src/engine/java/JavaObject.js";
import type { JavaRandom } from "../../../src/engine/java/JavaRandom.js";
import { Sort } from "../../../src/engine/transformations/transformations/Sort.js";
import { Either } from "../../../src/engine/utility-adt/utility/adt/Either.js";
import { Pair } from "../../../src/engine/utility-adt/utility/adt/Pair.js";
import { InternalException } from "../../../src/engine/utility-error/error/InternalException.js";
import { UserException } from "../../../src/engine/utility-error/error/UserException.js";
import { Utility } from "../../../src/engine/utility/utility/Utility.js";
import type { Value } from "../../../src/engine/utility/utility/Value.js";
import { assertEquals } from "../../support/junit.js";
import { propertyTest } from "../../support/quickcheck.js";
import { GenRandom } from "../tests-basic/fixtures/gen/GenRandom.js";
import { TFunctionUtil } from "../tests-functions/fixtures/functions/TFunctionUtil.js";
import { GenImmediateData } from "../tests-tables/fixtures/gen/GenImmediateData.js";

// A value, or its error's message (as Sort.getItem reads them)
function read(column: Column, index: number): Either<string, Value>
{
    try
    {
        return Either.right(column.getType().getCollapsed(index));
    }
    catch (e)
    {
        if (e instanceof InvalidImmediateValueException)
            return Either.left(e.getInvalid());
        if (e instanceof InternalException || e instanceof UserException)
            return Either.left(e.getLocalizedMessage());
        throw e;
    }
}

// Sort.compareFixedSet: errors first (by their messages), then each value in its direction
function compare(a: readonly Either<string, Value>[], b: readonly Either<string, Value>[], directions: readonly Sort.Direction[]): number
{
    for (let i = 0; i < a.length; i++)
    {
        const ax = a[i]!;
        const bx = b[i]!;
        if (ax.isLeft())
            return bx.isLeft() ? javaStringCompare(ax.getLeft("a"), bx.getLeft("b")) : -1;
        if (bx.isLeft())
            return 1;
        let cmp = Utility.compareValues(ax.getRight("a"), bx.getRight("b"));
        if (directions[i] === Sort.Direction.DESCENDING)
            cmp = -cmp;
        if (cmp !== 0)
            return cmp;
    }
    return 0;
}

// Java's order: by selection
function selectionOrder(keys: readonly (readonly Either<string, Value>[])[], directions: readonly Sort.Direction[]): number[]
{
    const left = keys.map((_, i) => i);
    const order: number[] = [];
    while (left.length > 0)
    {
        let lowest = 0;
        for (let j = 1; j < left.length; j++)
        {
            if (compare(keys[left[j]!]!, keys[left[lowest]!]!, directions) < 0)
                lowest = j;
        }
        order.push(left.splice(lowest, 1)[0]!);
    }
    return order;
}

const show = (v: Either<string, Value>): string => v.either(e => "error: " + e, v => String(v));

describe("SortOrder", () =>
{
    propertyTest("the order of Java's sort, equal keys included", [new GenImmediateData(), new GenRandom()], (srcTable: GenImmediateData.ImmediateData_Mgr, r: JavaRandom) =>
    {
        const src = srcTable.dataFirst().getData();
        const columns = src.getColumns();
        const sortBy: Pair<Column, Sort.Direction>[] = [];
        const count = 1 + r.nextInt(Math.min(3, columns.length));
        for (let i = 0; i < count; i++)
            sortBy.push(new Pair(columns[r.nextInt(columns.length)]!, r.nextBoolean() ? Sort.Direction.ASCENDING : Sort.Direction.DESCENDING));

        const length = src.getLength();
        const keys = Array.from({ length }, (_, i) => sortBy.map(p => read(p.getFirst(), i)));
        const expected = selectionOrder(keys, sortBy.map(p => p.getSecond()));

        const sort = new Sort(srcTable.mgr, TFunctionUtil.ILD, srcTable.dataFirst().getId(), sortBy.map(p => new Pair(p.getFirst().getName(), p.getSecond())));
        const result = sort.getData();
        for (const column of columns)
        {
            const sorted = result.getColumn(column.getName());
            assertEquals("column " + column.getName().getRaw(), expected.map(i => show(read(column, i))), Array.from({ length }, (_, i) => show(read(sorted, i))));
        }
    });
});
