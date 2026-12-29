<script setup lang="ts">
// A project's window (Java: MainWindow, with View's file handling in ProjectSession): its menu bar,
// the grid of its tables, and a banner while loading or read-only (docs/gui-spec/projects.md).
import { computed, markRaw, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from "vue";
import GuidanceWindow from "../components/GuidanceWindow.vue";
import type { Guidance } from "../components/guidance.js";
import { formulaGuidance } from "./formulaGuidance.js";
import type { VirtualGrid } from "../../gui-logic/stf/gui/grid/VirtualGrid.js";
import { showAlert } from "../alerts.js";
import { readClipboard } from "../clipboard.js";
import AboutDialog from "../components/dialogs/AboutDialog.vue";
import MenuBar from "../components/menus/MenuBar.vue";
import { checkMenuItem, menu, menuItem, separator, type MenuItem } from "../components/menus/menus.js";
import type { CellPosition } from "../../engine/data/data/CellPosition.js";
import NewTableDialog, { type DataOrTransform } from "../components/dialogs/NewTableDialog.vue";
import type { TypeManager } from "../../engine/types/data/datatype/TypeManager.js";
import type { EngineAlert, ExplanationInfo, ExplanationSegment, ExplanationTarget, ExporterInfo } from "../engine/protocol.js";
import { download } from "../download.js";
import { ignoreClosed } from "../engine/EngineClient.js";
import { provideEngine } from "../engine/useEngine.js";
import { GridTableDisplay } from "../grid/GridTableDisplay.js";
import { provideTableActions } from "../grid/tableActions.js";
import { provideDialogReturnFocus } from "../components/dialogs/dialogs.js";
import { copyTypeManager, typeInfoOf } from "../project/typeCopy.js";
import TypesDialog from "./types/TypesDialog.vue";
import UnitsDialog from "./types/UnitsDialog.vue";
import EditImmediateColumnDialog, { type ColumnDetails } from "./EditImmediateColumnDialog.vue";
import { Either } from "../../engine/utility-adt/utility/adt/Either.js";
import { EntireTableSelection } from "../../gui-logic/table-gui/gui/table/EntireTableSelection.js";
import ChecksPane from "./ChecksPane.vue";
import TransformationDialogs from "./TransformationDialogs.vue";
import ImportDialogs from "./import/ImportDialogs.vue";
import type { PickingMode } from "../grid/picking.js";
import ErrorDetailsDialog from "./ErrorDetailsDialog.vue";
import ExportDialog from "./ExportDialog.vue";
import GotoRowDialog from "./GotoRowDialog.vue";
import EngineGrid from "../grid/EngineGrid.vue";
import TaskManagerWindow from "./TaskManagerWindow.vue";
import { openBook } from "../book.js";
import { cacheWebR, keepStorage } from "../offline.js";
import { label, t } from "../i18n.js";
import { useAppContext } from "../project/appContext.js";
import { ProjectSession } from "../project/ProjectSession.js";
import type { ProjectSummary } from "../project/ProjectStore.js";
import OpenProjectDialog from "./OpenProjectDialog.vue";
import { useFocusGuard } from "./focusGuard.js";
import { recentProjectItems } from "./recentMenu.js";
import SaveAsDialog from "./SaveAsDialog.vue";

const props = defineProps<{ projectId: string }>();

const context = useAppContext();
const engine = provideEngine(context.makeTransport());
const root = useTemplateRef<HTMLElement>("root");
const engineGrid = useTemplateRef<InstanceType<typeof EngineGrid>>("engineGrid");
const transformations = useTemplateRef<InstanceType<typeof TransformationDialogs>>("transformations");
const imports = useTemplateRef<InstanceType<typeof ImportDialogs>>("imports");
const session = shallowRef<ProjectSession | null>(null);
const recent = shallowRef<readonly ProjectSummary[]>([]);
const opening = shallowRef(false);
const savingAs = shallowRef(false);
const about = shallowRef(false);
const taskManager = shallowRef(false);
// When a menu was last opened, for the Save item's "saved Ns ago" (Java: SaveMenuItem re-evaluates it
// when its menu shows):
const menuShownAt = shallowRef(Date.now());

// Java: View's VirtualGridManager
let cancelSave: ReturnType<typeof setTimeout> | null = null;
const manager: VirtualGrid.VirtualGridManager = markRaw({
    createTable: (position, point) => createTable(position, point as { x: number, y: number }),
    pasteIntoEmpty: target => void pasteIntoEmpty(target).catch(ignoreClosed),
    notifyColumnSizeChanged: () =>
    {
        // Save after five seconds of no resizing:
        if (cancelSave !== null)
            clearTimeout(cancelSave);
        cancelSave = setTimeout(() =>
        {
            cancelSave = null;
            session.value?.modified();
        }, 5000);
    },
});

const stopListening = engine.client.listen(event =>
{
    if (event.kind === "modified")
        session.value?.modified();
    // (For working offline)
    else if (event.kind === "rStarted")
        cacheWebR();
    else if (event.kind === "alert")
        showAlert(event.alert);
    // Java: TableDisplay.promptForTransformationEdit
    else if (event.kind === "transformationEditPrompt")
    {
        const prompt = event.prompt;
        showAlert({
            title: "Create edit transformation?",
            message: "Transformation results cannot be directly edited.  Add an edit transformation to allow editing of specific items?",
            onYes: () => transformations.value?.manualEditFromPrompt(prompt),
        });
    }
    // Java: pasteIntoEmpty's selectAfter, for a table made by pasting text
    else if (event.kind === "tableImported")
    {
        const { id, column } = event;
        void waitForTable(id).then(display =>
        {
            if (display !== null)
                engineGrid.value?.grid.select(new EntireTableSelection(display, column));
        });
    }
});

// Java: View.createTable: what to make, at the empty cell
const newTable = shallowRef<{ position: CellPosition, point: { x: number, y: number } } | null>(null);
const newTableOpen = shallowRef(false);
// Java: View's pasteIntoEmpty: a data table of the clipboard's values (if it has Columnal's), made at the
// cell, then selected; else of its text, through the text importer (selected once it is made: the
// "tableImported" event)
async function pasteIntoEmpty(target: CellPosition): Promise<void>
{
    const clip = await readClipboard();
    const result = await engine.client.request("pasteTable", clip.records, clip.text, target.columnIndex, target.rowIndex);
    if (result === null)
        return;
    if ("title" in result)
    {
        showAlert(result);
        return;
    }
    const display = await waitForTable(result.id);
    if (display !== null)
        engineGrid.value?.grid.select(new EntireTableSelection(display, target.columnIndex));
}

function createTable(position: CellPosition, point: { x: number, y: number }): void
{
    newTable.value = { position, point };
    newTableOpen.value = true;
}

// The column dialog: for a new table at a position, a new column in a table (before a column), or
// editing a column (focusing its name or type)
type ColumnFor =
    | { kind: "table", position: CellPosition, point: { x: number, y: number } }
    | { kind: "column", display: GridTableDisplay, beforeColumn: string | null }
    | { kind: "edit", display: GridTableDisplay, column: string, type: string, defaultValue: string | null, focus: "name" | "type" };
const columnFor = shallowRef<ColumnFor | null>(null);
const columnTypeManager = shallowRef<TypeManager | null>(null);
const columnOpen = shallowRef(false);
async function openColumnDialog(target: ColumnFor): Promise<void>
{
    try
    {
        columnTypeManager.value = markRaw(await copyTypeManager(engine.client));
    }
    catch (e)
    {
        ignoreClosed(e);
        // (The project's types couldn't be read: as Java's alertOnError)
        showAlert({ title: t(target.kind === "table" ? "error.creating.first.column" : target.kind === "column" ? "error.adding.column" : "error.saving.column"), message: e instanceof Error ? e.message : String(e) });
        return;
    }
    columnFor.value = target;
    columnOpen.value = true;
}

function newTableChosen(choice: DataOrTransform, point: { x: number, y: number }): void
{
    const target = newTable.value;
    // Java: View.createTable's TRANSFORM (which transformation, then its source table) and CHECK
    if (target !== null && choice === "TRANSFORM")
        transformations.value?.newTransformation(target.position, point);
    else if (target !== null && choice === "CHECK")
        transformations.value?.newCheck(target.position, point);
    else if (target !== null && choice === "DATA")
        void openColumnDialog({ kind: "table", position: target.position, point });
    // Java: View.createTable's IMPORT_FILE and IMPORT_URL (ImporterManager.chooseAndImportFile and
    // chooseAndImportURL), which record the tables imported
    else if (target !== null && choice === "IMPORT_FILE")
        imports.value?.chooseAndImportFile(target.position);
    else if (target !== null && choice === "IMPORT_URL")
        imports.value?.chooseAndImportURL(target.position);
    // Java: View.createTable's COMMENT, a new comment there
    else if (target !== null && choice === "COMMENT")
        void engine.client.request("addComment", target.position.columnIndex, target.position.rowIndex).catch(ignoreClosed);
}

function columnChosen(details: ColumnDetails): void
{
    const target = columnFor.value;
    if (target === null)
        return;
    const column = { columnName: details.columnName, type: details.type, defaultValue: details.defaultValue };
    const done = (alert: EngineAlert | null): void =>
    {
        if (alert !== null)
            showAlert(alert);
    };
    if (target.kind === "table")
        void engine.client.request("createDataTable", details.tableName ?? "", column, target.position.columnIndex, target.position.rowIndex).then(done).catch(ignoreClosed);
    else if (target.kind === "column")
        void engine.client.request("addColumn", target.display.info.id, target.display.info.version, target.beforeColumn, column).then(done).catch(ignoreClosed);
    else
        void engine.client.request("editColumn", target.display.info.id, target.display.info.version, target.column, column).then(done).catch(ignoreClosed);
}

// The grid's picking mode, while a dialog picks a table or column from it
const picking = shallowRef<PickingMode | null>(null);

// The grid's display of the table, once it has it
function waitForTable(id: string): Promise<GridTableDisplay | null>
{
    return new Promise(resolve =>
    {
        // (The grid's displays, which it makes once the engine's tables have changed)
        const find = (): GridTableDisplay | null => engineGrid.value?.displays().find(d => d.info.id === id) ?? null;
        const found = find();
        if (found !== null)
        {
            resolve(found);
            return;
        }
        const stop = watch(find, d =>
        {
            if (d !== null)
            {
                stop();
                resolve(d);
            }
        });
    });
}

// Java: TransformationEdits.editColumn_IDS: the column dialog for the column
async function editColumn(display: GridTableDisplay, column: string, focus: "name" | "type"): Promise<void>
{
    // Java: a Calculate's columns' primary edit operation, editColumn_Calc, and an Aggregate's,
    // editColumn_Agg
    if (display.info.calculate !== null)
    {
        transformations.value?.editCalculateColumn(display, column);
        return;
    }
    if (display.info.aggregate !== null)
    {
        transformations.value?.editAggregateColumn(display, column);
        return;
    }
    const details = await engine.client.request("columnDetails", display.info.id, display.info.version, column);
    if (details !== null)
        await openColumnDialog({ kind: "edit", display, column, type: details.type, defaultValue: details.defaultValue, focus });
}

// Java: DataDisplay.gotoRow's GotoRowDialog
// Java: TableDisplay.ErrorDetailsDialog, from clicking a table's error
const errorDetails = shallowRef("");
const errorDetailsOpen = shallowRef(false);

const gotoRowFor = shallowRef<{ display: GridTableDisplay, column: number } | null>(null);
const gotoRowOpen = shallowRef(false);

// Java: ExporterManager.chooseAndExportFile: the exporter, then the file (here, downloaded)
const exportFor = shallowRef<GridTableDisplay | null>(null);
const exporters = shallowRef<readonly ExporterInfo[]>([]);
const exportOpen = shallowRef(false);
async function exportTable(display: GridTableDisplay): Promise<void>
{
    exporters.value = await engine.client.request("exporters");
    exportFor.value = display;
    exportOpen.value = true;
}

async function exporterChosen(exporter: number): Promise<void>
{
    const display = exportFor.value;
    const info = exporters.value[exporter];
    if (display === null || info === undefined)
        return;
    const result = await engine.client.request("exportTable", display.info.id, exporter);
    if ("alert" in result)
        showAlert(result.alert);
    else
        download(display.info.id + "." + (info.fileTypes[0] ?? "*.dat").replace(/^\*\./, ""), result.data as Uint8Array<ArrayBuffer>, "application/octet-stream");
}

// Java: View ▸ Types... and Units...: the dialogs change a copy of the project's types and units, which
// goes to the engine when they close (Java: they changed the project's, then View.modified)
const typesManager = shallowRef<TypeManager | null>(null);
const typesOpen = shallowRef<"types" | "units" | null>(null);
async function openTypesDialog(which: "types" | "units"): Promise<void>
{
    typesManager.value = markRaw(await copyTypeManager(engine.client));
    typesOpen.value = which;
}

function typesDialogClosed(): void
{
    const tm = typesManager.value;
    typesOpen.value = null;
    if (tm !== null)
        sendTypeInfo(tm);
}

// Gives the engine a copy's declared types and units (after the Types and Units dialogs, or a fix
// in an editor which declared one)
function sendTypeInfo(tm: TypeManager): void
{
    void engine.client.request("setTypeInfo", typeInfoOf(tm)).then(alert =>
    {
        if (alert !== null)
            showAlert(alert);
    }).catch(ignoreClosed);
}

// Java: CheckSummaryLabel, the status bar's count of the Checks which pass (from the engine's tables;
// "?" while any has no result), shown while there are any; clicking it shows the checks pane
const checks = computed(() => engine.tables.tables.value.filter(t => t.check !== null));
const checksSummary = computed(() =>
{
    const total = checks.value.length;
    const passing = checks.value.some(c => c.check?.passed === null) ? null : checks.value.filter(c => c.check?.passed === true).length;
    return { text: "Checks: " + (passing === null ? "?" : String(passing)) + "/" + String(total) + " OK", failing: passing === null || passing !== total };
});

// Java: MainWindow's left pane (the View menu's "Close left pane" and "All check results")
const leftPane = shallowRef<"none" | "checks">("none");

// Java: ChecksLeftPane's entries: the Check selected on the grid
function selectCheck(id: string): void
{
    const display = engineGrid.value?.displays().find(d => d.info.id === id);
    if (display !== undefined)
        engineGrid.value!.grid.findAndSelect(Either.right(new EntireTableSelection(display, display.getPosition().columnIndex)));
}

// Java: DataCellSupplier's GuidanceWindow.  PORT-NOTE: one at a time here (a new one replaces it); Java
// opened another window each time.
const guidance = shallowRef<Guidance | null>(null);
let guidanceCount = 0;

// Java: View's explanationDisplay: one at a time, below the cell it is attached to; it goes when its
// table is removed or changed (Java: CheckDisplay.cleanupFloatingItems).
// PORT-NOTE: bug fix: Java only removed a Check's (TableDisplay's cleanup didn't), so a cell's "Why?"
// stayed after its table was deleted or changed.
interface ShownExplanation
{
    readonly table: string;
    readonly version: number;
    // Null while it loads (Java: "Loading..."):
    readonly info: ExplanationInfo | null;
    readonly attachedTo: CellPosition;
}
const explanation = shallowRef<ShownExplanation | null>(null);
let explanationCount = 0;

// Java: View.showExplanationDisplay, once the explanation is worked out (a Check's is shown loading)
async function explain(display: GridTableDisplay, target: ExplanationTarget, attachedTo: CellPosition): Promise<void>
{
    const n = ++explanationCount;
    const shown = { table: display.info.id, version: display.info.version, attachedTo };
    if (target.kind === "check")
        explanation.value = { ...shown, info: null };
    const result = await engine.client.request("explanation", display.info.id, target);
    if (n !== explanationCount)
        return;
    explanation.value = result === null ? (target.kind === "check" ? null : explanation.value) : { ...shown, info: markRaw(result.info) };
}

watch(engine.tables.tables, tables =>
{
    const e = explanation.value;
    if (e !== null && !tables.some(t => t.id === e.table && t.version === e.version))
    {
        explanationCount++;
        explanation.value = null;
    }
});

// Java: showExplanationDisplay's jumpTo: a location's cell selected, if it is a cell shown in a table
function explanationJump(link: NonNullable<ExplanationSegment["link"]>): void
{
    const display = engineGrid.value?.displays().find(d => d.info.id === link.table);
    if (display === undefined || link.column === null || link.row === null)
        return;
    const column = display.info.columnNames.indexOf(link.column);
    if (column !== -1)
        selectCell(display.getPosition().offsetByRowCols(GridTableDisplay.HEADER_ROWS + link.row, column));
}

function closeExplanation(): void
{
    explanationCount++;
    explanation.value = null;
}

// Java: the grid's findAndSelect, of a cell
function selectCell(position: CellPosition): void
{
    engineGrid.value?.grid.findAndSelect(Either.left(position));
}

function focusGrid(): void
{
    document.querySelector<HTMLElement>("[data-testid=grid]")?.focus();
}
provideDialogReturnFocus(focusGrid);
// (Focus lost to nothing, as by a hat's link when its edit makes the hat again, goes to the grid)
useFocusGuard(root, focusGrid);

provideTableActions({
    // (Java: TableDisplay.addColumnOperation: a Calculate's is addColumnBefore_Calc, an Aggregate's
    // addColumnBefore_Agg; both add the column at the end)
    addColumn: (display, beforeColumn) =>
    {
        if (display.info.calculate !== null)
            transformations.value?.addCalculateColumn(display);
        else if (display.info.aggregate !== null)
            transformations.value?.addAggregateColumn(display);
        else
            void openColumnDialog({ kind: "column", display, beforeColumn });
    },
    editColumn: (display, column, focus) => void editColumn(display, column, focus).catch(ignoreClosed),
    gotoRow: (display, column) =>
    {
        gotoRowFor.value = { display, column };
        gotoRowOpen.value = true;
    },
    exportTable: display => void exportTable(display).catch(ignoreClosed),
    hatLinkClicked: (display, link, point) => transformations.value?.hatLinkClicked(display, link, point),
    fixExpression: display => transformations.value?.fixExpression(display.info.id),
    errorDetails: display =>
    {
        if (display.info.error === null)
            return;
        errorDetails.value = display.info.error;
        errorDetailsOpen.value = true;
    },
    transform: (display, point) => transformations.value?.transform(display, point),
    transformType: (display, column) => transformations.value?.transformType(display, column),
    formulaTyped: display =>
    {
        const grid = engineGrid.value?.grid;
        if (grid === undefined)
            return;
        const id = display.info.id;
        guidanceCount++;
        guidance.value = markRaw(formulaGuidance(grid, () => document.querySelector(`.table[data-table="${CSS.escape(id)}"]`)?.getBoundingClientRect() ?? null));
    },
    customDisplay: display => transformations.value?.customDisplay(display),
    explain: (display, target, attachedTo) => void explain(display, target, attachedTo).catch(ignoreClosed),
});

onMounted(async () =>
{
    const s = markRaw(new ProjectSession(context.store, props.projectId, engine.client, engineGrid.value!.grid, (title, message) => showAlert({ title, message })));
    session.value = s;
    if (!await s.load())
    {
        showAlert({ title: t("error.readingfile"), message: t("project.notFound", props.projectId) });
        context.showInitial();
    }
});

onBeforeUnmount(() =>
{
    stopListening();
    if (cancelSave !== null)
        clearTimeout(cancelSave);
    void session.value?.close();
});

// The project's name (for the page's heading)
const projectName = computed(() => session.value?.name.value ?? "");

// Java: View.addTitleListenerAndCallNow (the file's name and directory)
watch(() => session.value?.name.value, name =>
{
    if (name !== undefined && name !== "")
        document.title = name;
});

async function refreshRecent(): Promise<void>
{
    recent.value = await context.store.recent();
}
void refreshRecent();

// Java: InitialWindow.newProject and openProject from a MainWindow, which open another window
async function newProject(): Promise<void>
{
    keepStorage();
    context.openProjectInNewTab(await context.store.createUntitled());
}

async function openProject(id: string): Promise<void>
{
    await context.store.usedProject(id);
    void refreshRecent();
    context.openProjectInNewTab(id);
}

async function saveAs(name: string): Promise<void>
{
    const s = session.value;
    if (s === null)
        return;
    context.setProjectInUrl(await s.saveAs(name));
    void refreshRecent();
}

async function close(): Promise<void>
{
    await session.value?.close();
    context.showInitial();
}

// Java: SaveMenuItem
function saveItem(): MenuItem
{
    const lastSave = session.value?.lastSaveTime.value;
    const text = lastSave === null
        ? t("menu.project.modified")
        : t("menu.project.save", String(Math.floor((menuShownAt.value - (lastSave ?? new Date()).getTime()) / 1000)));
    return { ...menuItem("menu.project.save", () => void session.value?.save(true)), label: { ...label("menu.project.save"), text } };
}

// (Java's Exit is left out: closing the tab does it.)
// PORT-NOTE: Java's Edit ▸ Settings is dropped (its R settings mean nothing with webR; Phase 12).
// (Java's Find is commented out.)
const menus = computed(() => [
    menu("menu.project",
        menuItem("menu.project.new", () => void newProject()),
        menuItem("menu.project.open", () => { opening.value = true; }),
        menu("menu.project.open.recent", ...recentProjectItems(recent.value, id => void openProject(id))),
        saveItem(),
        menuItem("menu.project.saveAs", () => { savingAs.value = true; }),
        menuItem("menu.project.download", () => void session.value?.downloadCopy()),
        menuItem("menu.project.close", () => void close())),
    menu("menu.edit",
        menuItem("menu.edit.undo", () => void session.value?.undo())),
    menu("menu.view",
        // Java: View.gotoRowDialog, the selection's gotoRow
        menuItem("menu.view.goto.row", () => engineGrid.value?.grid.gotoRow(null)),
        separator(),
        menuItem("menu.view.types", () => void openTypesDialog("types").catch(ignoreClosed)),
        menuItem("menu.view.units", () => void openTypesDialog("units").catch(ignoreClosed)),
        menuItem("menu.view.tasks", () => { taskManager.value = true; }),
        separator(),
        // Java: radio menu items
        checkMenuItem("menu.view.nopane", leftPane.value === "none", () => { leftPane.value = "none"; }),
        checkMenuItem("menu.view.checks", leftPane.value === "checks", () => { leftPane.value = "checks"; })),
    menu("menu.help",
        menuItem("menu.help.book", openBook),
        menuItem("menu.help.about", () => { about.value = true; })),
]);

const bannerText = computed(() =>
{
    switch (session.value === null ? "loading" : session.value.banner.value)
    {
        case "loading": return t("banner.loading");
        case "readOnly": return t("banner.readOnly");
        case "openElsewhere": return t("banner.openElsewhere");
        default: return null;
    }
});

defineExpose({
    session: () => session.value,
    grid: () => engineGrid.value,
    engine,
});
</script>

<template>
  <div
    ref="root"
    class="main-window"
  >
    <!-- (Landmarks and a heading, for screen readers) -->
    <header>
      <MenuBar
        :menus="menus"
        @opened="menuShownAt = Date.now()"
      />
    </header>
    <main class="main-view">
      <h1 class="visually-hidden">
        {{ projectName }}
      </h1>
      <ChecksPane
        v-if="leftPane === 'checks'"
        :checks="checks"
        @close="leftPane = 'none'"
        @select="selectCheck"
      />
      <EngineGrid
        ref="engineGrid"
        class="main-grid"
        :class="{ 'main-grid-blurred': newTableOpen }"
        :manager="manager"
        :picking="picking"
        :explanation="explanation"
        @explanation-closed="closeExplanation"
        @explanation-jump="explanationJump"
      />
      <div
        v-if="bannerText !== null"
        class="banner-message"
        :class="{ error: session?.banner.value === 'readOnly' || session?.banner.value === 'openElsewhere' }"
      >
        {{ bannerText }}
      </div>
    </main>
    <footer
      v-if="checks.length > 0"
      class="status-bar"
    >
      <span
        class="check-summary-counts"
        :class="{ failing: checksSummary.failing }"
        role="button"
        tabindex="0"
        @click="leftPane = 'checks'"
        @keydown.enter.space.prevent="leftPane = 'checks'"
      >{{ checksSummary.text }}</span>
    </footer>
    <OpenProjectDialog
      v-model:open="opening"
      @chosen="openProject"
    />
    <SaveAsDialog
      v-model:open="savingAs"
      :current-name="session?.name.value ?? ''"
      @chosen="saveAs"
    />
    <AboutDialog v-model:open="about" />
    <TaskManagerWindow v-model:open="taskManager" />
    <NewTableDialog
      v-model:open="newTableOpen"
      :centre-on="newTable?.point ?? null"
      :transform-is-valid="engine.tables.tables.value.length > 0"
      @chosen="newTableChosen"
    />
    <GuidanceWindow
      v-if="guidance !== null"
      :key="guidanceCount"
      :initial-guidance="guidance"
      @close="guidance = null"
    />
    <ImportDialogs ref="imports" />
    <TransformationDialogs
      ref="transformations"
      :find-display="waitForTable"
      @picking="mode => picking = mode"
      @types-changed="sendTypeInfo"
      @select-cell="selectCell"
    />
    <EditImmediateColumnDialog
      v-if="columnTypeManager !== null"
      v-model:open="columnOpen"
      :type-manager="columnTypeManager"
      :table-ids="columnFor?.kind === 'table' ? engine.tables.tables.value.map(t => t.id) : null"
      :centre-on="columnFor?.kind === 'table' ? columnFor.point : null"
      :initial-column="columnFor?.kind === 'edit' ? { name: columnFor.column, type: columnFor.type, defaultValue: columnFor.defaultValue } : null"
      :initial-focus="columnFor?.kind === 'edit' ? columnFor.focus : 'name'"
      @ok="columnChosen"
      @types-changed="sendTypeInfo(columnTypeManager)"
    />
    <TypesDialog
      v-if="typesManager !== null"
      :open="typesOpen === 'types'"
      :type-manager="typesManager"
      @update:open="o => { if (!o) typesDialogClosed(); }"
    />
    <UnitsDialog
      v-if="typesManager !== null"
      :open="typesOpen === 'units'"
      :type-manager="typesManager"
      @update:open="o => { if (!o) typesDialogClosed(); }"
    />
    <ErrorDetailsDialog
      v-model:open="errorDetailsOpen"
      :error="errorDetails"
    />
    <GotoRowDialog
      v-model:open="gotoRowOpen"
      :rows="gotoRowFor?.display.currentKnownRows ?? 0"
      @chosen="row => gotoRowFor?.display.selectRow(row, gotoRowFor.column)"
    />
    <ExportDialog
      v-model:open="exportOpen"
      :exporters="exporters"
      @chosen="e => void exporterChosen(e).catch(ignoreClosed)"
    />
  </div>
</template>

<style scoped>
.main-window {
    display: flex;
    flex-direction: column;
    height: 100vh;
}
.main-view {
    position: relative;
    display: flex;
    flex: 1;
    min-height: 0;
}
.main-grid {
    flex: 1;
    min-width: 0;
    height: 100%;
}
/* Java: View.createTable's GaussianBlur(4.0) over the grid (a kernel of radius 4, about three standard
   deviations), while the new-table dialog shows (the dialog's overlay dims it, as Java's ColorAdjust did) */
.main-grid-blurred {
    filter: blur(1.33px);
}
/* mainview.scss: .status-bar */
.status-bar {
    padding: 2px 0 2px 8px;
    border-top: 1px solid var(--status-bar-border);
    background: var(--status-bar-background);
    font-family: var(--font-main);
}
.check-summary-counts.failing {
    color: var(--table-header-background-color-check-failing);
}
.check-summary-counts:hover {
    text-decoration: underline;
    cursor: pointer;
}
/* mainview.scss: .banner-message */
.banner-message {
    position: absolute;
    top: 0;
    left: 50%;
    transform: translateX(-50%);
    padding: 6px 10px;
    background: beige;
    color: black;
    font-family: var(--font-main);
    z-index: 10;
}
.banner-message.error {
    background: darkred;
    color: white;
}
</style>
