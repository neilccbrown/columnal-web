<script setup lang="ts">
// The dialogs which make and edit transformations, for the project's window
// (docs/gui-spec/transformations.md): picking a transformation and its source table (Java: View.createTable's
// TRANSFORM and CHECK, and View.createTransform), then editing the new transformation (Java:
// TableDisplay.editAfterCreation); editing a transformation from its hat's links (Java: TableHat's
// Clickables) and a Calculate's or an Aggregate's columns from their headers (TransformationEdits.editColumn_Calc
// and editColumn_Agg); and the column menu's Transform type (TableDisplay.transformType).
import { markRaw, shallowRef, watch } from "vue";
import type { CellPosition } from "../../engine/data/data/CellPosition.js";
import type { TypeState } from "../../engine/expressions/transformations/expression/TypeState.js";
import { CallExpression, IdentExpression, type Expression } from "../../engine/expressions/transformations/expression/Expressions.js";
import { TypeExpression } from "../../engine/expressions/transformations/expression/type/TypeExpressions.js";
import { FunctionList } from "../../engine/functions/transformations/function/FunctionList.js";
import { GetOptionalOrDefault } from "../../engine/functions/transformations/function/optional/GetOptionalOrDefault.js";
import { ColumnId } from "../../engine/identifiers/id/ColumnId.js";
import { Filter } from "../../engine/transformations/transformations/Filter.js";
import { DataType } from "../../engine/types/data/datatype/DataType.js";
import type { TypeManager } from "../../engine/types/data/datatype/TypeManager.js";
import { InternalException } from "../../engine/utility-error/error/InternalException.js";
import { UserException } from "../../engine/utility-error/error/UserException.js";
import type { Value } from "../../engine/utility/utility/Value.js";
import { AppUtility } from "../../gui-logic/app/apputility/AppUtility.js";
import { showAlert } from "../alerts.js";
import { ignoreClosed } from "../engine/EngineClient.js";
import type { CheckTypeName, ColumnLookupInfo, SortDirectionName, EngineAlert, HatLink, ManualEditEntryInfo, RenameOnEditKind, TransformationKind, TypeTransformInfo } from "../engine/protocol.js";
import { useEngine } from "../engine/useEngine.js";
import type { PickingMode } from "../grid/picking.js";
import { ColumnLookupCopy } from "../project/columnLookupCopy.js";
import { copyTypeManager } from "../project/typeCopy.js";
import { t } from "../i18n.js";
import EditAggregateSplitByDialog from "./EditAggregateSplitByDialog.vue";
import EditCheckExpressionDialog from "./EditCheckExpressionDialog.vue";
import EnterValueDialog from "./EnterValueDialog.vue";
import ManualEditEntriesDialog from "./ManualEditEntriesDialog.vue";
import PickManualEditIdentifierDialog from "./PickManualEditIdentifierDialog.vue";
import { GridTableDisplay } from "../grid/GridTableDisplay.js";
import PickTypeTransformDialog from "./PickTypeTransformDialog.vue";
import { saveEditorExpression } from "./expressionDialogs.js";
import EditColumnExpressionDialog from "./EditColumnExpressionDialog.vue";
import EditJoinDialog, { type JoinDetails } from "./EditJoinDialog.vue";
import EditSortDialog from "./EditSortDialog.vue";
import HideColumnsDialog from "./HideColumnsDialog.vue";
import TableListDialog from "./TableListDialog.vue";
import EditExpressionDialog from "./EditExpressionDialog.vue";
import EditRTransformationDialog, { type RDetails } from "./EditRTransformationDialog.vue";
import PickTableDialog from "./PickTableDialog.vue";
import PickTransformationDialog from "./PickTransformationDialog.vue";

type Point = { readonly x: number, readonly y: number };

const props = defineProps<{
    // The grid's display of a table, once the grid has it
    findDisplay: (id: string) => Promise<GridTableDisplay | null>,
}>();
const emit = defineEmits<{
    // The grid's picking mode, while a dialog picks a table or column from it (null when none does)
    picking: [mode: PickingMode | null],
    // A fix in an expression editor declared a unit in the copy of the project's types
    typesChanged: [typeManager: TypeManager],
    // A cell to select in the grid (Java: the grid's findAndSelect)
    selectCell: [position: CellPosition],
}>();

const engine = useEngine();

const picking = shallowRef<PickingMode | null>(null);
watch(picking, mode => emit("picking", mode));
// A dialog's picking mode (null when it closes, unless another dialog's has replaced it)
function dialogPicking(kind: PickingMode["kind"], mode: PickingMode | null): void
{
    if (mode !== null || picking.value?.kind === kind)
        picking.value = mode;
}

function alertIfAny(alert: EngineAlert | null): void
{
    if (alert !== null)
        showAlert(alert);
}

// --- Picking the transformation, and its source table ------------------------------------------------

// Java: PickTransformationDialog: for a new table at the position, or (Java: View.createTransform) a
// transformation of the table, below it
type TransformationFor = { readonly kind: "position", readonly position: CellPosition } | { readonly kind: "table", readonly src: string };
const pickTransformation = shallowRef<{ readonly at: Point, readonly for: TransformationFor } | null>(null);
const pickTransformationOpen = shallowRef(false);

// Java: PickTableDialog: the source of a new transformation or Check, or a transformation's new source
type TableFor =
    | { readonly kind: "transformation", readonly transformation: TransformationKind, readonly position: CellPosition }
    | { readonly kind: "check", readonly position: CellPosition }
    | { readonly kind: "source", readonly table: string };
const pickTable = shallowRef<{ readonly at: Point, readonly for: TableFor, readonly exclude: readonly string[] } | null>(null);
const pickTableOpen = shallowRef(false);

/** Java: View.createTable's TRANSFORM: which transformation, then its source table. */
function newTransformation(position: CellPosition, point: Point): void
{
    pickTransformation.value = { at: point, for: { kind: "position", position } };
    pickTransformationOpen.value = true;
}

/** Java: View.createTransform, the table menu's Transform. */
function transform(display: GridTableDisplay, point: Point): void
{
    pickTransformation.value = { at: point, for: { kind: "table", src: display.info.id } };
    pickTransformationOpen.value = true;
}

/** Java: View.createTable's CHECK: the source table, then the Check's dialog. */
function newCheck(position: CellPosition, point: Point): void
{
    openPickTable({ at: point, for: { kind: "check", position }, exclude: [] });
}

// Those of a source table (TransformationInfo.make asks for one), and those of none
const SINGLE_SOURCE: ReadonlySet<string> = new Set<TransformationKind>(["calculate", "aggregate", "filter", "sort", "hideColumns", "edit"]);
// (Java's R transformation ignores the table it is made from: it starts with none)
const NO_SOURCE: ReadonlySet<string> = new Set<TransformationKind>(["join", "concatenate", "runr"]);

function transformationChosen(name: string, point: Point): void
{
    const chosen = pickTransformation.value;
    if (chosen === null || !(SINGLE_SOURCE.has(name) || NO_SOURCE.has(name)))
        return;
    const kind = name as TransformationKind;
    // (From a table: of it, to its right)
    if (chosen.for.kind === "table")
        void createTransformation(kind, SINGLE_SOURCE.has(kind) ? chosen.for.src : null, null, chosen.for.src).catch(ignoreClosed);
    else if (NO_SOURCE.has(kind))
        void createTransformation(kind, null, chosen.for.position, null).catch(ignoreClosed);
    else
        openPickTable({ at: point, for: { kind: "transformation", transformation: kind, position: chosen.for.position }, exclude: [] });
}

// Those which can't be picked in the grid (Java picked only from a TableDisplay: not Checks)
const checkIds = (): string[] => engine.tables.tables.value.filter(t => t.check !== null).map(t => t.id);

function openPickTable(target: { readonly at: Point, readonly for: TableFor, readonly exclude: readonly string[] }): void
{
    pickTable.value = target;
    pickTableOpen.value = true;
    // Java: View.enableTablePickingMode, while the dialog shows (from where it was asked for): only
    // tables (not Checks) can be picked
    picking.value = markRaw<PickingMode>({
        kind: "table",
        include: table => !target.exclude.includes(table) && !checkIds().includes(table),
        onPick: picked => tablePicked(picked.table),
        target: () => document.querySelector(".pick-table-dialog")?.closest(".light-dialog")?.getBoundingClientRect() ?? null,
        startPoint: target.at,
    });
}

watch(pickTableOpen, isOpen =>
{
    if (!isOpen)
        dialogPicking("table", null);
});

function tablePicked(src: string): void
{
    const target = pickTable.value;
    pickTableOpen.value = false;
    if (target === null)
        return;
    if (target.for.kind === "transformation")
        void createTransformation(target.for.transformation, src, target.for.position, null).catch(ignoreClosed);
    else if (target.for.kind === "check")
        void openCheckDialog({ kind: "new", src, position: target.for.position }, "ALL_ROWS", "true", true).catch(ignoreClosed);
    // Java: editSourceLink's PickTableDialog
    else
        void engine.client.request("setSource", target.for.table, src).then(alertIfAny).catch(ignoreClosed);
}

// Java: TransformationInfo.make with the source table (if any), then TableDisplay.editAfterCreation
async function createTransformation(kind: TransformationKind, src: string | null, position: CellPosition | null, rightOf: string | null): Promise<void>
{
    const result = await engine.client.request("createTransformation", kind, src, position === null ? null : { column: position.columnIndex, row: position.rowIndex }, rightOf);
    if ("title" in result)
    {
        showAlert(result);
        return;
    }
    // (Once the grid has it)
    const created = await props.findDisplay(result.id);
    if (created === null)
        return;
    const table = created.info.id;
    switch (kind)
    {
        case "calculate":
            await openCalculateColumnDialog(created, null, "TO_SUGGESTED", "transform.calculate.addInitial");
            break;
        // (Java: cancelled, the Aggregate is removed)
        case "aggregate":
            await openAggregateColumnDialog(table, null, "TO_SUGGESTED", true);
            break;
        case "filter":
            await openFilterDialog(table, true, "TO_SUGGESTED", null);
            break;
        case "sort":
            await openSortDialog(table, "TO_SUGGESTED", null);
            break;
        case "join":
            await openJoinDialog(table, "TO_SUGGESTED");
            break;
        case "concatenate":
            await openTableListDialog(table, "TO_SUGGESTED", null);
            break;
        case "hideColumns":
            await openHideColumnsDialog({ kind: "transformation", table }, "TO_SUGGESTED");
            break;
        // (Java: cancelled, the Manual Edit is removed)
        case "edit":
            await openManualEditIdentifierDialog(table, "creation");
            break;
        // (Java: cancelled, the R transformation stays, as it was made)
        case "runr":
            await openRDialog(table, true, "TO_SUGGESTED");
            break;
    }
}

// --- A Calculate's columns ---------------------------------------------------------------------------

// Java: EditColumnExpressionDialog for a Calculate's column: adding one (TableDisplay.addColumnBefore_Calc)
// or editing one (TransformationEdits.editColumn_Calc)
interface CalculateColumnFor
{
    readonly table: string;
    readonly column: string | null;
    readonly expression: string | null;
    readonly lookupInfo: ColumnLookupInfo;
    readonly typeManager: TypeManager;
    readonly rename: RenameOnEditKind;
    readonly topMessageKey: string | null;
}
const calculateColumnFor = shallowRef<CalculateColumnFor | null>(null);
const calculateColumnOpen = shallowRef(false);
async function openCalculateColumnDialog(display: GridTableDisplay, column: string | null, rename: RenameOnEditKind, topMessageKey: string | null = null): Promise<void>
{
    const src = display.info.calculate?.src;
    if (src === undefined)
        return;
    const typeManager = markRaw(await copyTypeManager(engine.client));
    const lookupInfo = markRaw(await engine.client.request("columnLookup", display.info.id, src));
    const expression = column === null ? null : (await engine.client.request("calculateColumn", display.info.id, column))?.expression ?? null;
    calculateColumnFor.value = { table: display.info.id, column, expression, lookupInfo, typeManager, rename, topMessageKey };
    calculateColumnOpen.value = true;
}

function calculateColumnChosen(column: string, expression: string): void
{
    const target = calculateColumnFor.value;
    if (target !== null)
        void setCalculateColumn(target, column, expression).catch(ignoreClosed);
}

async function setCalculateColumn(target: NonNullable<typeof calculateColumnFor.value>, column: string, expression: string): Promise<void>
{
    // Only renaming a column which is passed on renames it where it starts, if the user agrees:
    const old = target.column;
    const rename = old === null ? null : await engine.client.request("checkColumnRename", target.table, old, column, expression);
    if (old === null || rename === null)
        alertIfAny(await engine.client.request("setCalculateColumn", target.table, old, column, expression, target.rename));
    else if ("refused" in rename)
        showAlert({ title: "Error", message: rename.refused });
    else
        showAlert({
            title: "Rename column",
            message: "This will rename column " + old + " back in table " + rename.table + " and all further uses.  Continue?",
            onYes: () => void engine.client.request("renameColumnThrough", target.table, old, column).then(alertIfAny).catch(ignoreClosed),
        });
}

// Java: the expression editor's fix, Calculate.makeEditor's moveExpressionToNewCalculation
function calculateColumnMoved(editingColumn: string, newColumn: string | null, expression: string): void
{
    const target = calculateColumnFor.value;
    if (target !== null)
        void engine.client.request("moveCalculateColumn", target.table, editingColumn, newColumn, expression).then(alertIfAny).catch(ignoreClosed);
}

// --- An Aggregate's columns and split ----------------------------------------------------------------

// Java: AggregateSplitByPane.editColumn (EditColumnExpressionDialog with the split to its side) for an
// Aggregate's column: after it is made (TableDisplay.editAfterCreation, removing the Aggregate if
// cancelled), adding one (addColumnBefore_Agg) or editing one (TransformationEdits.editColumn_Agg)
interface AggregateColumnFor
{
    readonly table: string;
    readonly column: string | null;
    readonly expression: string | null;
    readonly splitBy: readonly string[];
    readonly lookupInfo: ColumnLookupInfo;
    readonly typeManager: TypeManager;
    readonly rename: RenameOnEditKind;
    readonly removeIfCancelled: boolean;
}
const aggregateColumnFor = shallowRef<AggregateColumnFor | null>(null);
const aggregateColumnOpen = shallowRef(false);
let aggregateColumnOked = false;
async function openAggregateColumnDialog(table: string, column: string | null, rename: RenameOnEditKind, removeIfCancelled: boolean): Promise<void>
{
    const details = await engine.client.request("transformationDetails", table);
    if (details?.kind !== "aggregate")
        return;
    const typeManager = markRaw(await copyTypeManager(engine.client));
    // Java: agg.getColumnLookup()
    const lookupInfo = markRaw(await engine.client.request("columnLookup", table, details.src));
    // Java: editColumn_Agg starts with the existing value (and edits nothing if there's none)
    const expression = column === null ? null : details.columns.find(([c]) => c === column)?.[1];
    if (expression === undefined)
        return;
    aggregateColumnFor.value = { table, column, expression, splitBy: details.splitBy, lookupInfo, typeManager, rename, removeIfCancelled };
    aggregateColumnOked = false;
    aggregateColumnOpen.value = true;
}

function aggregateColumnChosen(column: string, expression: string, splitBy: string[] | null): void
{
    const target = aggregateColumnFor.value;
    aggregateColumnOked = true;
    if (target !== null)
        void engine.client.request("setAggregateColumn", target.table, target.column, column, expression, splitBy ?? [], target.rename).then(alertIfAny).catch(ignoreClosed);
}

watch(aggregateColumnOpen, isOpen =>
{
    const target = aggregateColumnFor.value;
    if (!isOpen && target !== null && target.removeIfCancelled && !aggregateColumnOked)
        void engine.client.request("deleteTable", target.table).catch(ignoreClosed);
});

// Java: EditAggregateSplitByDialog (TransformationEdits.editAggregateSplitBy), from the hat
const splitByFor = shallowRef<{ readonly table: string, readonly src: string, readonly srcColumns: readonly string[], readonly splitBy: readonly string[] } | null>(null);
const splitByOpen = shallowRef(false);
async function openSplitByDialog(table: string): Promise<void>
{
    const details = await engine.client.request("transformationDetails", table);
    if (details?.kind !== "aggregate")
        return;
    const lookupInfo = await engine.client.request("columnLookup", table, details.src);
    const srcColumns = lookupInfo.tables.find(t => t.id === details.src && t.single)?.columns?.map(c => c.name) ?? [];
    splitByFor.value = { table, src: details.src, srcColumns, splitBy: details.splitBy };
    splitByOpen.value = true;
}

function splitByChosen(splitBy: string[]): void
{
    const target = splitByFor.value;
    if (target !== null)
        void engine.client.request("setAggregateSplitBy", target.table, splitBy, "IF_OLD_AUTO").then(alertIfAny).catch(ignoreClosed);
}

// --- Transform type ----------------------------------------------------------------------------------

// Java: TableDisplay.transformType: the types the column's values could be transformed into
// (PickTypeTransformDialog), then (for unwrapping an Optional, after EnterValueDialog asks for the value
// for None) a Calculate of the table to its right, the column transformed
interface TransformTypeFor
{
    readonly display: GridTableDisplay;
    readonly column: string;
    readonly transforms: readonly TypeTransformInfo[];
}
const transformTypeFor = shallowRef<TransformTypeFor | null>(null);
const transformTypeOpen = shallowRef(false);
async function openTransformType(display: GridTableDisplay, column: string): Promise<void>
{
    const result = await engine.client.request("typeTransforms", display.info.id, display.info.version, column);
    if (result === null)
        return;
    if ("title" in result)
    {
        showAlert(result);
        return;
    }
    transformTypeFor.value = { display, column, transforms: result.transforms };
    transformTypeOpen.value = true;
}

const enterValueFor = shallowRef<{ readonly table: string, readonly column: string, readonly dataType: DataType, readonly typeManager: TypeManager } | null>(null);
const enterValueOpen = shallowRef(false);
async function typeTransformPicked(index: number): Promise<void>
{
    const target = transformTypeFor.value;
    const transform = target?.transforms[index];
    if (target === null || transform === undefined)
        return;
    const table = target.display.info.id;
    if (transform.expression !== null)
        alertIfAny(await engine.client.request("createTypeTransform", table, target.column, transform.expression));
    else if (transform.unwrap !== null)
    {
        const typeManager = markRaw(await copyTypeManager(engine.client));
        const dataType = TypeExpression.parseTypeExpression(transform.unwrap).toDataType(typeManager);
        if (dataType === null)
            return;
        enterValueFor.value = { table, column: target.column, dataType: markRaw(dataType), typeManager };
        enterValueOpen.value = true;
    }
}

// Java: transformType's unwrapOptionalType: the column's value, or the one entered for None
function unwrapValueEntered(value: Value): void
{
    const target = enterValueFor.value;
    if (target === null)
        return;
    let expression: string;
    try
    {
        const functionLookup = FunctionList.getFunctionLookup(target.typeManager.getUnitManager());
        const defaultValueExpression = AppUtility.valueToExpressionFX(target.typeManager, functionLookup, target.dataType, value);
        expression = saveEditorExpression(new CallExpression(functionLookup, GetOptionalOrDefault.NAME, IdentExpression.column(new ColumnId(target.column)), defaultValueExpression));
    }
    catch (e)
    {
        if (!(e instanceof UserException || e instanceof InternalException))
            throw e;
        showAlert({ title: t("error.converting.value.to.expression"), message: e.getLocalizedMessage() ?? "" });
        return;
    }
    void engine.client.request("createTypeTransform", target.table, target.column, expression).then(alertIfAny).catch(ignoreClosed);
}

// --- A Manual Edit -------------------------------------------------------------------------------------

// Java: TableDisplay.promptForTransformationEdit, once Yes is clicked: a Manual Edit with the edit, then
// how it identifies its rows (TableHat.editManualEdit, removing it if cancelled)
async function manualEditFromPrompt(prompt: number): Promise<void>
{
    const result = await engine.client.request("createManualEditFromPrompt", prompt);
    if (result === null)
        return;
    if ("title" in result)
    {
        showAlert(result);
        return;
    }
    if (await props.findDisplay(result.id) !== null)
        await openManualEditIdentifierDialog(result.id, "creation");
}

// Java: PickManualEditIdentifierDialog: just made (TableHat.editManualEdit: starting by column, blank;
// the source's columns; renamed to its suggested name; removed if cancelled), or from the hat's "identified
// by" (starting as it is; its own columns; renamed if its name was automatic)
interface ManualEditIdentifierFor
{
    readonly table: string;
    readonly from: "creation" | "hat";
    readonly startingValue: string | null | undefined;
    readonly columns: readonly string[];
    // The tables whose columns can be clicked: the source and the Manual Edit
    readonly tables: readonly string[];
}
const manualEditIdentifierFor = shallowRef<ManualEditIdentifierFor | null>(null);
const manualEditIdentifierOpen = shallowRef(false);
let manualEditIdentifierOked = false;
async function openManualEditIdentifierDialog(table: string, from: "creation" | "hat"): Promise<void>
{
    const details = await engine.client.request("transformationDetails", table);
    if (details?.kind !== "manualEdit")
        return;
    manualEditIdentifierFor.value = from === "creation"
        ? { table, from, startingValue: undefined, columns: details.srcColumns, tables: [details.src, table] }
        : { table, from, startingValue: details.identifier, columns: details.columns, tables: [details.src, table] };
    manualEditIdentifierOked = false;
    manualEditIdentifierOpen.value = true;
}

function manualEditIdentifierChosen(column: string | null): void
{
    const target = manualEditIdentifierFor.value;
    manualEditIdentifierOked = true;
    if (target !== null)
        void engine.client.request("setManualEditIdentifier", target.table, column, target.from === "creation" ? "TO_SUGGESTED" : "IF_OLD_AUTO", target.from).then(alertIfAny).catch(ignoreClosed);
}

watch(manualEditIdentifierOpen, isOpen =>
{
    const target = manualEditIdentifierFor.value;
    if (!isOpen && target !== null && target.from === "creation" && !manualEditIdentifierOked)
        void engine.client.request("deleteTable", target.table).catch(ignoreClosed);
});

// Java: ManualEditEntriesDialog (the hat's entries), then the entries deleted are removed, and (if one was
// clicked) its cell is selected
const manualEditEntriesFor = shallowRef<{ readonly table: string, readonly entries: readonly ManualEditEntryInfo[] } | null>(null);
const manualEditEntriesOpen = shallowRef(false);
async function openManualEditEntriesDialog(table: string): Promise<void>
{
    const details = await engine.client.request("transformationDetails", table);
    if (details?.kind !== "manualEdit")
        return;
    manualEditEntriesFor.value = { table, entries: details.entries };
    manualEditEntriesOpen.value = true;
}

async function manualEditEntriesClosed(keep: number[], jumpTo: number | null): Promise<void>
{
    const target = manualEditEntriesFor.value;
    if (target === null)
        return;
    const result = await engine.client.request("setManualEditEntries", target.table, keep, jumpTo);
    if (result === null)
        return;
    if ("title" in result)
    {
        showAlert(result);
        return;
    }
    if (result.jumpTo === null)
        return;
    // (Once the grid has the remade Manual Edit; Java waited half a second)
    await engine.client.request("idle");
    const display = await props.findDisplay(target.table);
    const column = display?.info.columnNames.indexOf(result.jumpTo.column) ?? -1;
    if (display !== null && column !== -1)
        emit("selectCell", display.getPosition().offsetByRowCols(GridTableDisplay.HEADER_ROWS + result.jumpTo.row, column));
}

// --- A Filter's expression ---------------------------------------------------------------------------

// Java: EditExpressionDialog for a Filter's expression: after it is made (TableDisplay.editAfterCreation,
// with the expression selected, renaming the Filter to its suggested name), or from its hat (TableHat's
// editExpressionLink, renaming it if its old name was automatic)
interface FilterFor
{
    readonly table: string;
    readonly expression: string;
    readonly lookup: Expression.ColumnLookup;
    readonly makeTypeState: () => TypeState;
    readonly typeManager: TypeManager;
    readonly selectAll: boolean;
    readonly rename: RenameOnEditKind;
    readonly centreOn: Point | null;
    // A Filter's error's fix (fixExpressionLink: no header, and the expression in error is replaced):
    readonly fix: boolean;
}
const filterFor = shallowRef<FilterFor | null>(null);
const filterOpen = shallowRef(false);
async function openFilterDialog(table: string, selectAll: boolean, rename: RenameOnEditKind, centreOn: Point | null): Promise<void>
{
    const details = await engine.client.request("transformationDetails", table);
    if (details?.kind !== "filter")
        return;
    const typeManager = markRaw(await copyTypeManager(engine.client));
    // Java: MultipleTableLookup(filter.getId(), mgr, filter.getSrcTableId(), null)
    const lookup = markRaw(new ColumnLookupCopy(await engine.client.request("columnLookup", table, details.src), typeManager, null));
    // Java: Filter.makeTypeState
    filterFor.value = { table, expression: details.expression, lookup, makeTypeState: () => Filter.makeTypeState(typeManager), typeManager, selectAll, rename, centreOn, fix: false };
    filterOpen.value = true;
}

/**
 * Java: TableDisplay.fixExpressionLink: EditExpressionDialog (with no header) for the expression of a
 * Filter whose type is in error, with its EditableExpression's lookup and type state.  (Check's
 * EditableExpression is never offered: Java's CheckDisplay shows its error as the result.)
 */
async function fixExpression(table: string): Promise<void>
{
    const details = await engine.client.request("transformationDetails", table);
    if (details?.kind !== "filter")
        return;
    const typeManager = markRaw(await copyTypeManager(engine.client));
    const lookup = markRaw(new ColumnLookupCopy(await engine.client.request("columnLookup", table, details.src), typeManager, null));
    filterFor.value = { table, expression: details.expression, lookup, makeTypeState: () => Filter.makeTypeState(typeManager), typeManager, selectAll: false, rename: "UNNEEDED", centreOn: null, fix: true };
    filterOpen.value = true;
}

function filterChosen(expression: string): void
{
    const target = filterFor.value;
    if (target === null)
        return;
    // Java: fixExpressionLink's alertOnError_ ("error.applying.fix")
    if (target.fix)
        void engine.client.request("fixExpression", target.table, expression).then(alertIfAny).catch(ignoreClosed);
    else
        void engine.client.request("setFilterExpression", target.table, expression, target.rename).then(alertIfAny).catch(ignoreClosed);
}

// --- A Check ---------------------------------------------------------------------------------------

// Java: EditCheckExpressionDialog, for a new Check of the source table at the position (View.createTable's
// CHECK), or a Check's type and expression from its hat (TableHat's editCheckLink)
type CheckTarget = { readonly kind: "new", readonly src: string, readonly position: CellPosition } | { readonly kind: "edit", readonly table: string };
interface CheckFor
{
    readonly target: CheckTarget;
    readonly checkType: CheckTypeName;
    readonly expression: string;
    readonly lookupInfo: ColumnLookupInfo;
    readonly typeManager: TypeManager;
    readonly selectAll: boolean;
}
const checkFor = shallowRef<CheckFor | null>(null);
const checkOpen = shallowRef(false);
async function openCheckDialog(target: CheckTarget, checkType: CheckTypeName, expression: string, selectAll: boolean): Promise<void>
{
    const typeManager = markRaw(await copyTypeManager(engine.client));
    let src: string;
    if (target.kind === "new")
        src = target.src;
    else
    {
        const details = await engine.client.request("transformationDetails", target.table);
        if (details?.kind !== "check")
            return;
        src = details.src;
    }
    // Java: Check.getColumnLookup(mgr, src, the Check or null, the check type)
    const lookupInfo = markRaw(await engine.client.request("columnLookup", target.kind === "edit" ? target.table : null, src));
    checkFor.value = { target, checkType, expression, lookupInfo, typeManager, selectAll };
    checkOpen.value = true;
}

function checkChosen(checkType: CheckTypeName, expression: string): void
{
    const target = checkFor.value?.target;
    if (target === undefined)
        return;
    if (target.kind === "new")
        void engine.client.request("createCheck", target.src, checkType, expression, target.position.columnIndex, target.position.rowIndex).then(alertIfAny).catch(ignoreClosed);
    else
        void engine.client.request("setCheck", target.table, checkType, expression).then(alertIfAny).catch(ignoreClosed);
}

// --- Sort, Join, Concatenate and Hide columns ---------------------------------------------------------

// Java: EditSortDialog (TableHat.editSort), for the Sort's columns
interface SortFor
{
    readonly table: string;
    readonly sortBy: readonly (readonly [string, SortDirectionName])[] | null;
    readonly lookupInfo: ColumnLookupInfo;
    readonly typeManager: TypeManager;
    readonly rename: RenameOnEditKind;
    readonly centreOn: Point | null;
}
const sortFor = shallowRef<SortFor | null>(null);
const sortOpen = shallowRef(false);
async function openSortDialog(table: string, rename: RenameOnEditKind, centreOn: Point | null): Promise<void>
{
    const details = await engine.client.request("transformationDetails", table);
    if (details?.kind !== "sort")
        return;
    const typeManager = markRaw(await copyTypeManager(engine.client));
    const lookupInfo = markRaw(await engine.client.request("columnLookup", table, details.src));
    // (Java: null for none, which starts with one to edit)
    sortFor.value = { table, sortBy: details.sortBy.length === 0 ? null : details.sortBy, lookupInfo, typeManager, rename, centreOn };
    sortOpen.value = true;
}

function sortChosen(sortBy: [string, SortDirectionName][]): void
{
    const target = sortFor.value;
    if (target !== null)
        void engine.client.request("setSort", target.table, sortBy, target.rename).then(alertIfAny).catch(ignoreClosed);
}

// Java: EditJoinDialog (TableHat.editJoin)
const joinFor = shallowRef<{ readonly table: string, readonly initial: JoinDetails, readonly rename: RenameOnEditKind } | null>(null);
const joinOpen = shallowRef(false);
async function openJoinDialog(table: string, rename: RenameOnEditKind): Promise<void>
{
    const details = await engine.client.request("transformationDetails", table);
    if (details?.kind !== "join")
        return;
    joinFor.value = { table, initial: details, rename };
    joinOpen.value = true;
}

function joinChosen(details: JoinDetails): void
{
    const target = joinFor.value;
    if (target !== null)
        void engine.client.request("setJoin", target.table, details.primary, details.secondary, details.leftJoin, details.columns, target.rename).then(alertIfAny).catch(ignoreClosed);
}

// Java: TableListDialog (TableHat.editConcatenate), for the Concatenate's tables
const tableListFor = shallowRef<{ readonly table: string, readonly tables: readonly string[], readonly rename: RenameOnEditKind, readonly centreOn: Point | null } | null>(null);
const tableListOpen = shallowRef(false);
async function openTableListDialog(table: string, rename: RenameOnEditKind, centreOn: Point | null): Promise<void>
{
    const details = await engine.client.request("transformationDetails", table);
    if (details?.kind !== "concatenate")
        return;
    tableListFor.value = { table, tables: details.tables, rename, centreOn };
    tableListOpen.value = true;
}

function tableListChosen(tables: string[]): void
{
    const target = tableListFor.value;
    if (target !== null)
        void engine.client.request("setConcatenate", target.table, tables, target.rename).then(alertIfAny).catch(ignoreClosed);
}

// Java: HideColumnsDialog (TableHat.editHideColumns), for a Hide columns' hidden columns, and
// CustomColumnDisplayDialog (the table menu's Custom), for the columns a table's display hides
type HideFor = { readonly kind: "transformation", readonly table: string } | { readonly kind: "display", readonly display: GridTableDisplay };
interface HideColumnsFor
{
    readonly target: HideFor;
    readonly srcColumns: readonly string[] | null;
    readonly srcMessage: string;
    readonly hidden: readonly string[];
    readonly rename: RenameOnEditKind;
}
const hideFor = shallowRef<HideColumnsFor | null>(null);
const hideOpen = shallowRef(false);
async function openHideColumnsDialog(target: HideFor, rename: RenameOnEditKind): Promise<void>
{
    let src: string;
    let hidden: readonly string[];
    if (target.kind === "transformation")
    {
        const details = await engine.client.request("transformationDetails", target.table);
        if (details?.kind !== "hideColumns")
            return;
        src = details.src;
        hidden = details.hidden;
    }
    else
    {
        src = target.display.info.id;
        hidden = target.display.info.hiddenColumns;
    }
    // Java: HideColumnsPanel's fetch of the source's columns
    const lookupInfo = await engine.client.request("columnLookup", null, src);
    const srcTable = lookupInfo.tables.find(t => t.id === src && t.single);
    const srcColumns = srcTable?.columns?.map(c => c.name) ?? null;
    const srcMessage = srcTable === undefined ? "Could not find source table." : "Error:" + (srcTable.error ?? "");
    hideFor.value = { target, srcColumns, srcMessage, hidden, rename };
    hideOpen.value = true;
}

function hideColumnsChosen(hidden: readonly string[]): void
{
    const target = hideFor.value;
    if (target === null)
        return;
    if (target.target.kind === "transformation")
        void engine.client.request("setHiddenColumns", target.target.table, hidden, target.rename).then(alertIfAny).catch(ignoreClosed);
    // Java: TableDisplay.editCustomDisplay, which only switches if not cancelled
    else
        target.target.display.setDisplay("CUSTOM", hidden);
}

// --- R --------------------------------------------------------------------------------------------------

// Java: TableHat.editR: EditRTransformationDialog, then the R transformation is edited (unbanning its
// expression), renaming as given
interface RFor
{
    readonly table: string;
    readonly details: RDetails;
    readonly lookupInfo: ColumnLookupInfo;
    readonly selectWholeExpression: boolean;
    readonly rename: RenameOnEditKind;
}
const rFor = shallowRef<RFor | null>(null);
const rOpen = shallowRef(false);
async function openRDialog(table: string, selectWholeExpression: boolean, rename: RenameOnEditKind): Promise<void>
{
    const details = await engine.client.request("transformationDetails", table);
    if (details?.kind !== "runr")
        return;
    const lookupInfo = markRaw(await engine.client.request("columnLookup", table, null));
    rFor.value = { table, details: { tables: details.tables, packages: details.packages, expression: details.expression }, lookupInfo, selectWholeExpression, rename };
    rOpen.value = true;
}

// (The names of the tables' columns, which the dialog offers, follow the tables while it shows)
watch(() => engine.tables.tables.value, () =>
{
    const target = rFor.value;
    if (target === null || !rOpen.value)
        return;
    void engine.client.request("columnLookup", target.table, null).then(lookupInfo =>
    {
        if (rFor.value === target)
            rFor.value = { ...target, lookupInfo: markRaw(lookupInfo) };
    }).catch(ignoreClosed);
});

function rChosen(details: RDetails): void
{
    const target = rFor.value;
    if (target === null)
        return;
    void engine.client.request("setR", target.table, details.tables, details.packages, details.expression, target.rename).then(alertIfAny).catch(ignoreClosed);
}

// --- The hat's links ---------------------------------------------------------------------------------

/** Java: TableHat's Clickables' onClick, for the primary button. */
async function hatLinkClicked(display: GridTableDisplay, link: HatLink, point: Point): Promise<void>
{
    const table = display.info.id;
    // Java: editSourceLink's PickTableDialog, which excludes the table itself
    if (link.kind === "source")
        openPickTable({ at: point, for: { kind: "source", table }, exclude: [table] });
    else if (link.part === "calculateColumn" && link.column !== null)
        await openCalculateColumnDialog(display, link.column, "UNNEEDED");
    else if (link.part === "aggregateColumn" && link.column !== null)
        await openAggregateColumnDialog(table, link.column, "IF_OLD_AUTO", false);
    else if (link.part === "expression")
    {
        const details = await engine.client.request("transformationDetails", table);
        if (details?.kind === "filter")
            await openFilterDialog(table, false, "IF_OLD_AUTO", null);
        else if (details?.kind === "check")
            await openCheckDialog({ kind: "edit", table }, details.checkType, details.expression, false);
    }
    else if (link.part === "sortBy")
        await openSortDialog(table, "IF_OLD_AUTO", point);
    else if (link.part === "join")
        await openJoinDialog(table, "IF_OLD_AUTO");
    else if (link.part === "concatenateTables")
        await openTableListDialog(table, "IF_OLD_AUTO", point);
    // Java: toggled with no dialog
    else if (link.part === "concatenateToggle")
        alertIfAny(await engine.client.request("toggleConcatenateMarker", table));
    else if (link.part === "hideColumns")
        await openHideColumnsDialog({ kind: "transformation", table }, "IF_OLD_AUTO");
    else if (link.part === "splitBy")
        await openSplitByDialog(table);
    else if (link.part === "manualEditIdentifier")
        await openManualEditIdentifierDialog(table, "hat");
    else if (link.part === "manualEditEntries")
        await openManualEditEntriesDialog(table);
    else if (link.part === "r")
        await openRDialog(table, false, "IF_OLD_AUTO");
}

defineExpose({
    newTransformation,
    newCheck,
    transform,
    hatLinkClicked: (display: GridTableDisplay, link: HatLink, point: Point) => void hatLinkClicked(display, link, point).catch(ignoreClosed),
    fixExpression: (table: string) => void fixExpression(table).catch(ignoreClosed),
    // Java: TableDisplay.addColumnBefore_Calc (from the add-column arrows and the column menu)
    addCalculateColumn: (display: GridTableDisplay) => void openCalculateColumnDialog(display, null, "IF_OLD_AUTO").catch(ignoreClosed),
    // Java: TransformationEdits.editColumn_Calc (a Calculate's columns' headers)
    editCalculateColumn: (display: GridTableDisplay, column: string) => void openCalculateColumnDialog(display, column, "UNNEEDED").catch(ignoreClosed),
    // Java: TableDisplay.addColumnBefore_Agg (from the add-column arrows and the column menu)
    addAggregateColumn: (display: GridTableDisplay) => void openAggregateColumnDialog(display.info.id, null, "IF_OLD_AUTO", false).catch(ignoreClosed),
    // Java: TransformationEdits.editColumn_Agg (an Aggregate's calculated columns' headers)
    editAggregateColumn: (display: GridTableDisplay, column: string) => void openAggregateColumnDialog(display.info.id, column, "IF_OLD_AUTO", false).catch(ignoreClosed),
    // Java: TableDisplay.promptForTransformationEdit, Yes clicked
    manualEditFromPrompt: (prompt: number) => void manualEditFromPrompt(prompt).catch(ignoreClosed),
    // Java: the column menu's Transform type (TableDisplay.transformType)
    transformType: (display: GridTableDisplay, column: string) => void openTransformType(display, column).catch(ignoreClosed),
    // Java: the table menu's Custom (TableDisplay.editCustomDisplay)
    customDisplay: (display: GridTableDisplay) => void openHideColumnsDialog({ kind: "display", display }, "UNNEEDED").catch(ignoreClosed),
});
</script>

<template>
  <PickTransformationDialog
    v-model:open="pickTransformationOpen"
    :centre-on="pickTransformation?.at ?? null"
    @chosen="transformationChosen"
  />
  <PickTableDialog
    v-model:open="pickTableOpen"
    :tables="engine.tables.tables.value.map(t => t.id)"
    :exclude="pickTable?.exclude ?? []"
    :centre-on="pickTable?.at ?? null"
    @picked="tablePicked"
  />
  <EditColumnExpressionDialog
    v-if="calculateColumnFor !== null"
    :key="calculateColumnFor.table + '/' + calculateColumnFor.column + '/' + String(calculateColumnOpen)"
    v-model:open="calculateColumnOpen"
    :type-manager="calculateColumnFor.typeManager"
    :lookup-info="calculateColumnFor.lookupInfo"
    :initial-name="calculateColumnFor.column"
    :initial-expression="calculateColumnFor.expression"
    :top-message-key="calculateColumnFor.topMessageKey"
    @ok="calculateColumnChosen"
    @move="calculateColumnMoved"
    @picking="mode => dialogPicking('column', mode)"
    @types-changed="emit('typesChanged', calculateColumnFor.typeManager)"
  />
  <EditColumnExpressionDialog
    v-if="aggregateColumnFor !== null"
    :key="aggregateColumnFor.table + '/' + aggregateColumnFor.column + '/' + String(aggregateColumnOpen)"
    v-model:open="aggregateColumnOpen"
    :type-manager="aggregateColumnFor.typeManager"
    :lookup-info="aggregateColumnFor.lookupInfo"
    :initial-name="aggregateColumnFor.column"
    :initial-expression="aggregateColumnFor.expression"
    top-message-key="aggregate.header"
    :aggregate="{ splitBy: aggregateColumnFor.splitBy }"
    @ok="aggregateColumnChosen"
    @picking="mode => dialogPicking('column', mode)"
    @types-changed="emit('typesChanged', aggregateColumnFor.typeManager)"
  />
  <EditAggregateSplitByDialog
    v-if="splitByFor !== null"
    :key="splitByFor.table + '/' + String(splitByOpen)"
    v-model:open="splitByOpen"
    :src="splitByFor.src"
    :src-columns="splitByFor.srcColumns"
    :original-split-by="splitByFor.splitBy"
    :centre-on="null"
    @ok="splitByChosen"
    @picking="mode => dialogPicking('column', mode)"
  />
  <PickTypeTransformDialog
    v-if="transformTypeFor !== null"
    :key="transformTypeFor.display.info.id + '/' + transformTypeFor.column + '/' + String(transformTypeOpen)"
    v-model:open="transformTypeOpen"
    :types="transformTypeFor.transforms.map(tt => tt.destType)"
    @ok="i => void typeTransformPicked(i).catch(ignoreClosed)"
  />
  <PickManualEditIdentifierDialog
    v-if="manualEditIdentifierFor !== null"
    :key="manualEditIdentifierFor.table + '/' + String(manualEditIdentifierOpen)"
    v-model:open="manualEditIdentifierOpen"
    :starting-value="manualEditIdentifierFor.startingValue"
    :columns="manualEditIdentifierFor.columns"
    :tables="manualEditIdentifierFor.tables"
    @ok="manualEditIdentifierChosen"
    @picking="mode => dialogPicking('column', mode)"
  />
  <ManualEditEntriesDialog
    v-if="manualEditEntriesFor !== null"
    :key="manualEditEntriesFor.table + '/' + String(manualEditEntriesOpen)"
    v-model:open="manualEditEntriesOpen"
    :entries="manualEditEntriesFor.entries"
    @closed="(keep, jumpTo) => void manualEditEntriesClosed(keep, jumpTo).catch(ignoreClosed)"
  />
  <EnterValueDialog
    v-if="enterValueFor !== null"
    :key="enterValueFor.table + '/' + String(enterValueOpen)"
    v-model:open="enterValueOpen"
    :data-type="enterValueFor.dataType"
    @ok="unwrapValueEntered"
  />
  <EditExpressionDialog
    v-if="filterFor !== null"
    :key="filterFor.table + '/' + String(filterOpen)"
    v-model:open="filterOpen"
    :type-manager="filterFor.typeManager"
    :column-lookup="filterFor.lookup"
    :make-type-state="filterFor.makeTypeState"
    :expected-type="DataType.BOOLEAN"
    :initial-expression="filterFor.expression"
    :select-all="filterFor.selectAll"
    :top-message-key="filterFor.fix ? null : 'filter.header'"
    :centre-on="filterFor.centreOn"
    @ok="filterChosen"
    @picking="mode => dialogPicking('column', mode)"
    @types-changed="emit('typesChanged', filterFor.typeManager)"
  />
  <EditCheckExpressionDialog
    v-if="checkFor !== null"
    :key="(checkFor.target.kind === 'edit' ? checkFor.target.table : 'new') + '/' + String(checkOpen)"
    v-model:open="checkOpen"
    :type-manager="checkFor.typeManager"
    :lookup-info="checkFor.lookupInfo"
    :initial-check-type="checkFor.checkType"
    :initial-expression="checkFor.expression"
    :select-all="checkFor.selectAll"
    :centre-on="null"
    @ok="checkChosen"
    @picking="mode => dialogPicking('column', mode)"
    @types-changed="emit('typesChanged', checkFor.typeManager)"
  />
  <EditSortDialog
    v-if="sortFor !== null"
    :key="sortFor.table + '/' + String(sortOpen)"
    v-model:open="sortOpen"
    :type-manager="sortFor.typeManager"
    :lookup-info="sortFor.lookupInfo"
    :original-sort-by="sortFor.sortBy"
    :centre-on="sortFor.centreOn"
    @ok="sortChosen"
    @picking="mode => dialogPicking('column', mode)"
  />
  <EditJoinDialog
    v-if="joinFor !== null"
    :key="joinFor.table + '/' + String(joinOpen)"
    v-model:open="joinOpen"
    :tables="engine.tables.tables.value.map(t => t.id)"
    :join="joinFor.table"
    :exclude-in-grid="checkIds()"
    :initial="joinFor.initial"
    @ok="joinChosen"
    @picking="mode => dialogPicking('tableOrColumn', mode)"
  />
  <TableListDialog
    v-if="tableListFor !== null"
    :key="tableListFor.table + '/' + String(tableListOpen)"
    v-model:open="tableListOpen"
    :tables="engine.tables.tables.value.map(t => t.id)"
    :exclude="[tableListFor.table]"
    :exclude-in-grid="checkIds()"
    :original-items="tableListFor.tables"
    :centre-on="tableListFor.centreOn"
    @ok="tableListChosen"
    @picking="mode => dialogPicking('table', mode)"
  />
  <EditRTransformationDialog
    v-if="rFor !== null"
    :key="rFor.table + '/' + String(rOpen)"
    v-model:open="rOpen"
    :table="rFor.table"
    :tables="engine.tables.tables.value.map(t => t.id)"
    :exclude-in-grid="checkIds()"
    :lookup-info="rFor.lookupInfo"
    :initial="rFor.details"
    :select-whole-expression="rFor.selectWholeExpression"
    @ok="rChosen"
    @picking="mode => dialogPicking('tableOrColumn', mode)"
  />
  <HideColumnsDialog
    v-if="hideFor !== null"
    v-model:open="hideOpen"
    :src-columns="hideFor.srcColumns"
    :src-message="hideFor.srcMessage"
    :initially-hidden="hideFor.hidden"
    @ok="hideColumnsChosen"
  />
</template>
