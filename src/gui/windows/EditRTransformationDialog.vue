<script setup lang="ts">
// Java: EditRTransformationDialog: an R transformation's packages (separated by commas), source tables
// (a list of table fields, as TableListDialog's) and expression, with the R names of the tables and their
// columns to insert by clicking them.  It isn't modal and Escape doesn't close it: a column clicked in
// the grid while the expression has the focus goes into it (as its R name, its table added to the
// sources if not there), and a table clicked while a table field has it goes into that field (if it was
// in the last 200 ms), else at the end.  (docs/gui-spec/transformations.md)
import { markRaw, nextTick, onBeforeUnmount, shallowRef, useTemplateRef, watch } from "vue";
import { ColumnId } from "../../engine/identifiers/id/ColumnId.js";
import { TableId } from "../../engine/identifiers/id/TableId.js";
import { ConvertFromR } from "../../engine/r-interop/rinterop/ConvertFromR.js";
import { ConvertToR } from "../../engine/r-interop/rinterop/ConvertToR.js";
import { Either } from "../../engine/utility-adt/utility/adt/Either.js";
import { IdentifierUtility } from "../../engine/utility/utility/IdentifierUtility.js";
import ErrorableLightDialog from "../components/dialogs/ErrorableLightDialog.vue";
import ErrorLabel from "../components/dialogs/ErrorLabel.vue";
import FancyList from "../components/FancyList.vue";
import HelpBox from "../components/HelpBox.vue";
import PickTablePane from "../components/PickTablePane.vue";
import type { ColumnLookupInfo } from "../engine/protocol.js";
import type { PickingMode } from "../grid/picking.js";
import { t } from "../i18n.js";

export interface RDetails
{
    readonly tables: readonly string[];
    readonly packages: readonly string[];
    readonly expression: string;
}

const open = defineModel<boolean>("open", { required: true });
const props = defineProps<{
    // The R transformation being edited (which can't be picked), and the tables' names
    table: string,
    tables: readonly string[],
    // Those which can't be picked in the grid (Java picked only from a TableDisplay: not Checks)
    excludeInGrid: readonly string[],
    // Every table's columns (for the R names to insert)
    lookupInfo: ColumnLookupInfo,
    initial: RDetails,
    // Java: editR's selectWholeExpression (on making one), else the caret goes to the end
    selectWholeExpression: boolean,
}>();
const emit = defineEmits<{
    ok: [details: RDetails],
    picking: [mode: PickingMode | null],
}>();

interface Item
{
    readonly key: number;
    readonly table: string;
}
type Pane = { focus(): void, setContent(table: string | null): void, text(): string, lastFocusedTime(): number };

let nextKey = 0;
const item = (table: string): Item => ({ key: nextKey++, table });
const items = shallowRef<readonly Item[]>(props.initial.tables.map(item));
const list = shallowRef<{ addToEnd(item: Item, editImmediately: boolean): void, focusAddButton(): Promise<void>, clearSelection(): void } | null>(null);
const panes = new Map<number, Pane>();
const packages = shallowRef(props.initial.packages.join(", "));
const expression = shallowRef(props.initial.expression);
const expressionArea = useTemplateRef<HTMLTextAreaElement>("expressionArea");

function setPane(key: number, pane: unknown): void
{
    if (pane === null)
        panes.delete(key);
    else
        panes.set(key, pane as Pane);
}

function picked(cell: Item, setItem: (item: Item) => void, table: string): void
{
    setItem({ key: cell.key, table });
    void list.value?.focusAddButton();
}

// The tables, as their fields show them (see calculateResult)
const tableTexts = (): string[] => items.value.map(i => panes.get(i.key)?.text() ?? i.table);

/**
 * Java: calculateResult.
 *
 * PORT-NOTE: bug fix.  Java's table fields took only a table picked (from the completions or the grid),
 * so a name typed without choosing it was kept as the field's previous value (as TableListDialog's,
 * fixed there too); and its error for an invalid name showed "null" in place of the name.
 */
function calculateResult(): Either<string, RDetails>
{
    const tables: string[] = [];
    for (const text of tableTexts())
    {
        const s = IdentifierUtility.asExpressionIdentifier(text);
        if (s === null)
            return Either.left("Invalid table identifier: \"" + text + "\"");
        tables.push(s);
    }
    const rExpression = expression.value.trim();
    if (rExpression === "")
        return Either.left("R expression cannot be blank");
    return Either.right({ tables, packages: packages.value.split(",").map(s => s.trim()).filter(s => s !== ""), expression: rExpression });
}

// --- The names to insert (Java: the Variables pane, refreshed every second) ------------------------------

const vars = shallowRef<{ readonly tables: readonly string[], readonly columns: readonly string[] }>({ tables: [], columns: [] });

// Java: getAvailableVars: the R name of each source table (if a valid name), and of each of its columns
function refreshVars(): void
{
    const tableVars: string[] = [];
    const columnVars: string[] = [];
    for (const text of tableTexts())
    {
        const ident = IdentifierUtility.asExpressionIdentifier(text);
        if (ident === null)
            continue;
        const tableId = new TableId(ident);
        tableVars.push(ConvertFromR.usToRTable(tableId));
        // (Java swallowed an error getting the table's columns)
        const info = props.lookupInfo.tables.find(t => t.id === ident && t.single);
        for (const c of info?.columns ?? [])
            columnVars.push(ConvertFromR.usToRTable(tableId) + "$" + ConvertToR.usToRColumn(new ColumnId(c.name), ConvertFromR.TableType.TIBBLE, true));
    }
    vars.value = { tables: tableVars, columns: columnVars };
}

let refreshTimer: ReturnType<typeof setInterval> | null = null;
function stopRefreshing(): void
{
    if (refreshTimer !== null)
        clearInterval(refreshTimer);
    refreshTimer = null;
}
onBeforeUnmount(stopRefreshing);

// Java: insertIntoExpression: replaces the selection, then the expression has the focus
function insertIntoExpression(content: string): void
{
    const area = expressionArea.value;
    if (area === null)
        return;
    area.setRangeText(content, area.selectionStart, area.selectionEnd, "end");
    expression.value = area.value;
    setTimeout(() => area.focus());
}

// --- Picking from the grid ----------------------------------------------------------------------------

// When the expression last had the focus (now, while it has it)
let expressionFocusLost = 0;
const expressionTime = (): number => document.activeElement === expressionArea.value ? Date.now() : expressionFocusLost;

/**
 * Java: the focus tracker's getRecentlyFocused, of the expression and the table fields: the one focused
 * most recently, in the last 250 ms (TimedFocusable; as EditColumnExpressionDialog's, which takes the
 * latest where Java took the earliest).
 */
function recentlyFocused(): "expression" | Pane | null
{
    const curTime = Date.now();
    const candidates: [number, "expression" | Pane][] = [[expressionTime(), "expression"], ...[...panes.values()].map(p => [p.lastFocusedTime(), p] as [number, Pane])];
    return candidates.filter(([time]) => time > curTime - 250).sort(([a], [b]) => b - a)[0]?.[1] ?? null;
}

// Java: pickTableIfEditing
function pickTableIfEditing(table: string): void
{
    const curTime = Date.now();
    const curEditing = items.value.map(i => panes.get(i.key)).find(p => p !== undefined && p.lastFocusedTime() > curTime - 200);
    if (curEditing !== undefined)
    {
        curEditing.setContent(table);
        void list.value?.focusAddButton();
    }
    else
        list.value?.addToEnd(item(table), false);
}

// Java: enableTableOrColumnPickingMode: a column while the expression has the focus, a table while a table
// field does (never the R transformation itself)
const picking = markRaw<PickingMode>({
    kind: "tableOrColumn",
    include: (table, column) =>
    {
        if (table === props.table || props.excludeInGrid.includes(table))
            return false;
        const focused = recentlyFocused();
        return focused === "expression" ? column !== null : focused !== null && column === null;
    },
    onPick: p =>
    {
        const focused = recentlyFocused();
        if (focused === "expression" && p.column !== null)
        {
            // Add the table to the sources, if not already there:
            if (!tableTexts().includes(p.table))
                list.value?.addToEnd(item(p.table), false);
            insertIntoExpression(ConvertFromR.usToRTable(new TableId(p.table)) + "$" + ConvertToR.usToRColumn(new ColumnId(p.column), ConvertFromR.TableType.TIBBLE, true));
        }
        else if (focused !== null && focused !== "expression")
            pickTableIfEditing(p.table);
    },
    target: () => document.querySelector(".edit-r-content")?.closest(".light-dialog")?.getBoundingClientRect() ?? null,
    startPoint: null,
});

watch(open, isOpen =>
{
    emit("picking", isOpen ? picking : null);
    stopRefreshing();
    if (isOpen)
    {
        // (Java: from 900 ms into a 1-second timeline, so first after 100 ms)
        setTimeout(refreshVars, 100);
        refreshTimer = setInterval(refreshVars, 1000);
        void nextTick(() => setTimeout(() =>
        {
            const area = expressionArea.value;
            if (area === null)
                return;
            area.focus();
            if (props.selectWholeExpression)
                area.select();
            else
                area.setSelectionRange(area.value.length, area.value.length);
        }));
    }
}, { immediate: true });
watch(() => props.lookupInfo, refreshVars);
</script>

<template>
  <ErrorableLightDialog
    v-model:open="open"
    label="Edit R Transformation"
    resizable
    :modal="false"
    :close-on-escape="false"
    :calculate-result="calculateResult"
    @ok="r => emit('ok', r)"
  >
    <template #default="{ error }">
      <div class="edit-r-content edit-r">
        <label class="edit-r-label">{{ t("edit.r.packages") }}</label>
        <HelpBox help-id="edit-r/packages" />
        <input
          v-model="packages"
          class="r-package-field text-field"
          placeholder="None"
          :aria-label="t('edit.r.packages')"
        >
        <label class="edit-r-label">{{ t("edit.r.srcTables") }}</label>
        <HelpBox help-id="edit-r/srctables" />
        <FancyList
          :ref="(l: unknown) => { list = l as typeof list; }"
          v-model:items="items"
          class="table-list"
          :new-item="() => item('')"
        >
          <template #cell="{ item: cell, editImmediately, setItem }">
            <PickTablePane
              :ref="(p: unknown) => setPane(cell.key, p)"
              :tables="tables"
              :exclude="[table]"
              :initial="cell.table"
              @vue:mounted="() => { if (editImmediately) panes.get(cell.key)?.focus(); }"
              @focus="list?.clearSelection()"
              @picked="(tbl: string) => picked(cell, setItem, tbl)"
            />
          </template>
        </FancyList>
        <label class="edit-r-label">{{ t("edit.r.variables") }}</label>
        <HelpBox help-id="edit-r/variables" />
        <div class="r-variables">
          <span class="r-insertable-header">Tables: </span>
          <template
            v-for="(v, i) in vars.tables"
            :key="i"
          >
            <span v-if="i !== 0">, </span>
            <!-- (tabindex: a control, which the dialog doesn't take a press on to drag it) -->
            <span
              class="r-insertable-link"
              :title="t('edit.r.clickToInsert')"
              tabindex="-1"
              @mousedown.prevent
              @click="insertIntoExpression(v)"
            >{{ v }}</span>
          </template>
          <br>
          <span class="r-insertable-header">Columns: </span>
          <template
            v-for="(v, i) in vars.columns"
            :key="i"
          >
            <span v-if="i !== 0">, </span>
            <!-- (tabindex: a control, which the dialog doesn't take a press on to drag it) -->
            <span
              class="r-insertable-link"
              :title="t('edit.r.clickToInsert')"
              tabindex="-1"
              @mousedown.prevent
              @click="insertIntoExpression(v)"
            >{{ v }}</span>
          </template>
        </div>
        <label class="edit-r-label">{{ t("edit.r.expression") }}</label>
        <HelpBox help-id="edit-r/expression" />
        <textarea
          ref="expressionArea"
          v-model="expression"
          class="r-expression text-area"
          cols="70"
          rows="6"
          spellcheck="false"
          :aria-label="t('edit.r.expression')"
          @blur="expressionFocusLost = Date.now()"
        />
        <ErrorLabel
          class="edit-r-error"
          :error="error"
        />
      </div>
    </template>
  </ErrorableLightDialog>
</template>

<style scoped>
/* Java: LabelledGrid */
.edit-r-content {
    display: grid;
    grid-template-columns: auto auto 1fr;
    align-items: start;
    gap: 5px 10px;
    width: 100%;
    height: 100%;
}
.edit-r-label {
    white-space: nowrap;
    padding-top: 3px;
}
.r-package-field {
    min-width: 0;
}
.table-list {
    min-height: 100px;
    height: 120px;
}
/* Java: the Variables pane, a scroll pane at least 75 px high */
.r-variables {
    min-height: 75px;
    max-height: 120px;
    overflow: auto;
    width: 0;
    min-width: 100%;
}
/* dialogs.scss: .edit-r */
.r-insertable-header {
    color: black;
}
.r-insertable-link {
    text-decoration: underline;
    color: #666;
    cursor: pointer;
}
.r-insertable-link:hover {
    color: black;
}
.r-expression {
    resize: none;
    min-width: 0;
    height: 100%;
    min-height: 6lh;
    font-family: var(--font-mono);
}
.edit-r-error {
    grid-column: 1 / -1;
}
</style>
