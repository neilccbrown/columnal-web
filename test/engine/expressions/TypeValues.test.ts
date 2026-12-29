// type{..}, unit{..} and "type of" give values which show their type or unit (not possible in Java).
import { expect, test } from "vitest";
import type { ExpressionIdentifier } from "../../../src/engine/anns/Annotations.js";
import { ImmediateDataSource } from "../../../src/engine/data/data/DataSources.js";
import { EditableRecordSet } from "../../../src/engine/data/data/EditableRecordSet.js";
import { MemoryNumericColumn } from "../../../src/engine/data/data/MemoryNumericColumn.js";
import { Table } from "../../../src/engine/data/data/Table.js";
import { FunctionList } from "../../../src/engine/functions/transformations/function/FunctionList.js";
import { ColumnId } from "../../../src/engine/identifiers/id/ColumnId.js";
import { TableId } from "../../../src/engine/identifiers/id/TableId.js";
import { Decimal } from "../../../src/engine/java/JavaBigDecimal.js";
import { HashMap } from "../../../src/engine/java/HashMap.js";
import { Calculate } from "../../../src/engine/transformations/transformations/Calculate.js";
import { DataTypeUtility } from "../../../src/engine/types/data/datatype/DataTypeUtility.js";
import { NumberInfo } from "../../../src/engine/types/data/datatype/NumberInfo.js";
import { Unit } from "../../../src/engine/types/data/unit/Unit.js";
import { Either } from "../../../src/engine/utility-adt/utility/adt/Either.js";
import { DummyManager } from "../tests-functions/fixtures/DummyManager.js";
import { TFunctionUtil } from "../tests-functions/fixtures/functions/TFunctionUtil.js";

test("calculated columns of types and units show them", () =>
{
    const mgr = DummyManager.make();
    mgr.record(new ImmediateDataSource(mgr, new Table.InitialLoadDetails(new TableId("T" as ExpressionIdentifier), null, null, null),
        new EditableRecordSet([rs => new MemoryNumericColumn(rs, new ColumnId("A" as ExpressionIdentifier), new NumberInfo(Unit.SCALAR),
            [1, 2].map(n => Either.right<string, Decimal>(new Decimal(n))), new Decimal(0))], () => 2)));
    const cases: [string, string, string][] = [
        ["literal", "type{Number{m}}", "type{Number{m}}"],
        ["record", "type{(b: Text, a: [Boolean])}", "type{(a: [Boolean], b: Text)}"],
        ["unit", "unit{cm}", "unit{cm}"],
        ["scalar", "unit{1}", "unit{1}"],
        ["of", "@call function\\\\core\\type of(column\\\\A)", "type{Number}"],
        ["list", "[type{Date}, type{Date}]", "[type{Date}, type{Date}]"],
    ];
    const functions = FunctionList.getFunctionLookup(mgr.getUnitManager());
    const calc = new Calculate(mgr, new Table.InitialLoadDetails(new TableId("C" as ExpressionIdentifier), null, null, null), new TableId("T" as ExpressionIdentifier),
        new HashMap(cases.map(([name, src]) => [new ColumnId(name as ExpressionIdentifier), TFunctionUtil.parseExpression(src, mgr.getTypeManager(), functions)])));
    mgr.record(calc);
    for (const [name, , expected] of cases)
        expect(DataTypeUtility.valueToString(calc.getData().getColumn(new ColumnId(name as ExpressionIdentifier)).getType().getCollapsed(1)), name).toBe(expected);
});
