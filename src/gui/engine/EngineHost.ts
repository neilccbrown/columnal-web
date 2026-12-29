// The engine's side of the GUI–engine messages (protocol.ts): owns the TableManager, answers the
// GUI's requests and sends it events.  Runs in the engine worker (engineWorker.ts), or in the page
// for GUI tests (InPageTransport), where tests can also read the engine's objects through it.
import { CellPosition } from "../../engine/data/data/CellPosition.js";
import { Column } from "../../engine/data/data/Column.js";
import { DataSource, ImmediateDataSource } from "../../engine/data/data/DataSources.js";
import { ColumnUtility } from "../../engine/data/data/ColumnUtility.js";
import { EditableRecordSet } from "../../engine/data/data/EditableRecordSet.js";
import { TypeExpression } from "../../engine/expressions/transformations/expression/type/TypeExpressions.js";
import { ColumnId } from "../../engine/identifiers/id/ColumnId.js";
import { TableId } from "../../engine/identifiers/id/TableId.js";
import { Table } from "../../engine/data/data/Table.js";
import { TableManager } from "../../engine/data/data/TableManager.js";
import { TransformationManager } from "../../engine/transformations/transformations/TransformationManager.js";
import { ClipboardUtils } from "../../engine/importers/importers/ClipboardUtils.js";
import { DataType } from "../../engine/types/data/datatype/DataType.js";
import { DataTypeUtility } from "../../engine/types/data/datatype/DataTypeUtility.js";
import { Either } from "../../engine/utility-adt/utility/adt/Either.js";
import { Pair } from "../../engine/utility-adt/utility/adt/Pair.js";
import { InternalException } from "../../engine/utility-error/error/InternalException.js";
import { InvalidImmediateValueException } from "../../engine/utility-error/error/InvalidImmediateValueException.js";
import { UserException } from "../../engine/utility-error/error/UserException.js";
import { Log } from "../../engine/utility/log/Log.js";
import { ParseProgress } from "../../engine/utility/utility/ParseProgress.js";
import { TranslationUtility } from "../../engine/utility/utility/TranslationUtility.js";
import { TableDisplayUtility } from "../../gui-logic/stf/gui/dtf/TableDisplayUtility.js";
import { Workers } from "../../engine/utility/utility/Workers.js";
import type { Value } from "../../engine/utility/utility/Value.js";
import { Transformation } from "../../engine/data/data/Transformation.js";
import { EditableColumn } from "../../engine/data/data/EditableColumn.js";
import { CSVExporter } from "../../engine/exporters/exporters/CSVExporter.js";
import { ExcelExporter } from "../../engine/exporters/exporters/ExcelExporter.js";
import { HTMLExporter } from "../../engine/exporters/exporters/HTMLExporter.js";
import { ExporterManager } from "../../engine/exporters/exporters/manager/ExporterManager.js";
import { RExporter } from "../../engine/exporters/exporters/RExporter.js";
import { CallExpression, Expression, IdentExpression } from "../../engine/expressions/transformations/expression/Expressions.js";
import { TypeState } from "../../engine/expressions/transformations/expression/TypeState.js";
import { FunctionList } from "../../engine/functions/transformations/function/FunctionList.js";
import { Mean } from "../../engine/functions/transformations/function/Mean.js";
import { Sum } from "../../engine/functions/transformations/function/Sum.js";
import { SaveTag } from "../../engine/identifiers/id/SaveTag.js";
import { TableAndColumnRenames } from "../../engine/identifiers/id/TableAndColumnRenames.js";
import { GridComment } from "../../engine/data/data/GridComment.js";
import { Aggregate } from "../../engine/transformations/transformations/Aggregate.js";
import { ManualEdit } from "../../engine/transformations/transformations/ManualEdit.js";
import { Sort } from "../../engine/transformations/transformations/Sort.js";
import { VisitableTransformation } from "../../engine/transformations/transformations/VisitableTransformation.js";
import { ErrorHandler } from "../../engine/utility/log/ErrorHandler.js";
import { IdentifierUtility } from "../../engine/utility/utility/IdentifierUtility.js";
import { Utility } from "../../engine/utility/utility/Utility.js";
import { TableHat } from "../../gui-logic/app/gui/table/app/TableHat.js";
import { columnOrigin, isUsed, renameColumnAtOrigin } from "./columnRename.js";
import { ENGINE_METHODS, type CellContent, type ColumnLookupInfo, type CheckResultInfo, type CheckTypeName, type ColumnRecipe, type RenameOnEditKind, type SortDirectionName, type TransformationDetails, type TransformationKind, type TypeTransformInfo, type EditResult, type PasteCellsResult, type EngineAlert, type EngineApi, type EngineError, type EngineEvent, type ExplanationInfo, type ExplanationTarget, type ExporterInfo, type ImportChoiceChange, type ImporterInfo, type ImportPreview, type ImportTrim, type FromEngine, type LoadResult, type NewColumnDetails, type TableDisplayMode, type TableInfo, type TaskInfo, type ToEngine, type TypeInfo } from "./protocol.js";
import { columnLookupInfo } from "./columnLookupInfo.js";
import { typeTransforms } from "./typeTransforms.js";
import { webrUrl } from "./webrDir.js";
import { entryInfo, manualEditEntries, type ManualEditEntry } from "./manualEditEntries.js";
import { ComparableEither } from "../../engine/utility-adt/utility/adt/ComparableEither.js";
import { Decimal } from "../../engine/java/JavaBigDecimal.js";
import ComparableValue = DataTypeUtility.ComparableValue;
import { RenameOnEdit } from "../../engine/data/data/RenameOnEdit.js";
import { ExpressionErrorException } from "../../engine/transformations/error/expressions/ExpressionErrorException.js";
import { BracketedStatus } from "../../engine/expressions/transformations/expression/BracketedStatus.js";
import { ExpressionUtil } from "../../engine/expressions/transformations/expression/ExpressionUtil.js";
import { HashMap } from "../../engine/java/HashMap.js";
import { ExpressionVersion } from "../../engine/parsers/grammar/Versions.js";
import { Calculate } from "../../engine/transformations/transformations/Calculate.js";
import { Check } from "../../engine/transformations/transformations/Check.js";
import { Filter } from "../../engine/transformations/transformations/Filter.js";
import { EvaluateState } from "../../engine/expressions/transformations/expression/EvaluateState.js";
import { EvaluationException } from "../../engine/expressions/transformations/expression/EvaluationException.js";
import type { Explanation } from "../../engine/expressions/transformations/expression/explanation/Explanation.js";
import { explanationInfo } from "./explanations.js";
import { ImportSessions } from "./importSessions.js";
import { JavaFile } from "../../engine/java/JavaFile.js";
import { javaUtf8Bytes } from "../../engine/java/JavaString.js";
import { Concatenate } from "../../engine/transformations/transformations/Concatenate.js";
import { HideColumns } from "../../engine/transformations/transformations/HideColumns.js";
import { Join } from "../../engine/transformations/transformations/Join.js";
import { RTransformation } from "../../engine/transformations/transformations/RTransformation.js";
import { RExecution } from "../../engine/r-interop/rinterop/RExecution.js";
import { WebRSession } from "../../engine/r-interop/rinterop/WebRSession.js";

// How many rows requests are done for each table at once (newest first); older ones are skipped:
const MAX_ROWS_REQUESTS_PER_TABLE = 2;

interface LengthRequest
{
    readonly id: string;
    readonly version: number;
    readonly resolve: (length: number | null) => void;
    readonly reject: (e: unknown) => void;
}

interface RowsRequest
{
    readonly id: string;
    readonly version: number;
    readonly firstRow: number;
    readonly lastRowExcl: number;
    readonly resolve: (cells: readonly (readonly CellContent[])[] | null) => void;
}

// A value on the clipboard: text, or Columnal's value with its type
type PastedValue = string | { readonly type: DataType, readonly value: Either<string, Value> };

// The value to store in the column: as it is if it is of the column's type, else read from its text
function pastedValue(column: Column, item: PastedValue): Either<string, Value>
{
    let text: string;
    if (typeof item === "string")
        text = item;
    else if (item.type.equals(column.getType().getType()) || item.value.either(_ => true, _ => false))
        return item.value;
    else
        text = item.value.either(invalid => invalid, value => DataTypeUtility.valueToString(value));
    return recogniseValue(column.getType().getType(), text);
}

// The value which text typed into a cell of the type stores: the value, or the text if it isn't one
// PORT-NOTE: a Text column's cells show and take the text itself, with no quotes or escapes (Java: as
// valueToString writes it, read by StringRecogniser), so every character typed or pasted is kept.
function recogniseValue(type: DataType, text: string): Either<string, Value>
{
    if (type.equals(DataType.TEXT))
        return Either.right(text);
    const recognised = TableDisplayUtility.recogniser(type, true).recogniser.process(ParseProgress.fromStart(text), false).flatMap(s => s.requireEnd());
    return recognised.either<Either<string, Value>>(() => Either.left(text), success => Either.right(success.value));
}

// The warning when a column is renamed, but later tables couldn't be changed to match
function notRenamed(refused: string | null): EngineAlert | null
{
    return refused === null ? null : { title: "Rename column", message: "Later tables weren't changed to use the new name.  " + refused };
}

export class EngineHost implements EngineApi
{
    public readonly tableManager: TableManager;
    private readonly post: (m: FromEngine) => void;
    // The current tables by id, with the version the GUI knows them by:
    private readonly tables = new Map<string, { readonly table: Table, readonly version: number }>();
    private nextVersion = 1;
    // The edits of transformations' cells awaiting the GUI's answer to "Create edit transformation?"
    // (Java: TableDisplay.promptForTransformationEdit's arguments, while its Alert showed):
    // The importers' dialogs, and the import dialog's sessions:
    private readonly imports: ImportSessions;
    private readonly transformationEditPrompts = new Map<number, { readonly table: Table, readonly index: number, readonly column: Pair<ColumnId, DataType>, readonly value: Either<string, Value> }>();
    private nextPrompt = 1;
    // Each table's position.  (Java: its TableDisplay, which the table asks for its position when
    // saving; a re-run table takes the position of the table it replaces.)
    private readonly positions = new Map<Table, CellPosition>();
    // Each table's columns shown (Java: TableDisplay.columnDisplay, which the table gives its display
    // when it is set, and which the display changes):
    private readonly displays = new Map<Table, Pair<Table.Display, readonly ColumnId[]>>();
    // The error from counting a table's rows, if any (Java: TableDisplay.watchForError_, the table's
    // errorMessage), which its info then gives:
    private readonly rowErrors = new WeakMap<Table, unknown>();
    // The comments, with the ids the GUI knows them by:
    private readonly comments = new Map<GridComment, string>();
    private nextCommentId = 1;
    private tablesEventScheduled = false;
    private modifiedEventScheduled = false;
    // The rows and lengths asked for, answered in timer tasks (see runQueued):
    private rowsQueue: RowsRequest[] = [];
    private lengthQueue: LengthRequest[] = [];
    private queueScheduled = false;
    // The requests whose answers are still being worked out (async methods), for idle to wait for
    private readonly answering = new Set<Promise<void>>();
    // Running R for the R transformations waiting for it (see runR), while it runs:
    private rRun: Promise<void> | null = null;
    // The R transformations whose R is running, for the Task Manager:
    private rRunningFor: readonly string[] = [];

    public constructor(post: (m: FromEngine) => void)
    {
        this.post = post;
        this.tableManager = new TableManager(TransformationManager.getInstance(), { getHandledContent: () => new Map() });
        this.imports = new ImportSessions(this.tableManager, e => this.sendEvent(e), (c, row) => cellContent(c, 0, row), typeText);
        this.tableManager.addListener({
            // Java: View's TableManagerListener, which saves after each
            removeTable: t =>
            {
                if (this.tables.get(t.getId().getRaw())?.table === t)
                    this.tables.delete(t.getId().getRaw());
                this.tablesChanged();
                this.modified();
            },
            addSource: t =>
            {
                this.addTable(t);
                this.modified();
            },
            addTransformation: t =>
            {
                this.addTable(t);
                this.modified();
            },
            addComment: c =>
            {
                this.comments.set(c, String(this.nextCommentId++));
                this.tablesChanged();
                this.modified();
            },
            removeComment: c =>
            {
                this.comments.delete(c);
                this.tablesChanged();
                this.modified();
            },
        });
        // Java: the app's ErrorHandler shows errors in an alert (FXUtility.showError)
        const sendAlert = (alert: EngineAlert): void => this.sendEvent({ kind: "alert", alert });
        ErrorHandler.setErrorHandler(new class extends ErrorHandler
        {
            protected override doShowError(title: string, errWrap: (s: string) => string, e: Error): void
            {
                if (e instanceof InternalException)
                    Log.log(e);
                sendAlert({ title, message: errWrap(e instanceof UserException || e instanceof InternalException ? e.getLocalizedMessage() ?? "" : e.message) });
            }
        }());
        registerExporters();
        // R runs in webR, whose files the app serves (scripts/webrFiles.ts); installed packages are kept
        // in IndexedDB.  Once it has started, the GUI is told, to have webR's files cached for offline:
        WebRSession.configure({ baseUrl: webrUrl(), library: { type: "IDBFS" }, onStart: () => this.sendEvent({ kind: "rStarted" }) });
    }

    /** A message from the GUI. */
    public receive(m: ToEngine): void
    {
        const reply = (value: unknown): void => this.post({ kind: "reply", requestId: m.requestId, ok: true, value });
        const fail = (e: unknown): void => this.post({ kind: "reply", requestId: m.requestId, ok: false, error: toEngineError(e) });
        try
        {
            if (!ENGINE_METHODS.has(m.method))
                throw new Error("Unknown engine request: " + m.method);
            const method = this[m.method] as (...args: readonly unknown[]) => unknown;
            const result = method.apply(this, [...m.args]);
            if (result instanceof Promise)
            {
                const answered = result.then(reply, fail);
                this.answering.add(answered);
                void answered.finally(() => this.answering.delete(answered));
            }
            else
                reply(result);
        }
        catch (e)
        {
            fail(e);
        }
    }

    public load(text: string): LoadResult
    {
        let columnWidths: (readonly [number, number])[] = [];
        const loaded = this.tableManager.loadAll(text, widths => { columnWidths = widths.map(w => [w.getFirst(), w.getSecond()] as const); });
        return { errors: loaded.errors.map(e => e.toPlain()), columnWidths };
    }

    public save(displayDetailLines: readonly string[]): string
    {
        const saver = new Table.FullSaver(displayDetailLines);
        this.tableManager.save(null, saver);
        return saver.getCompleteFile();
    }

    public typeInfo(): TypeInfo
    {
        // (Each on its own line, as Table.FullSaver writes them)
        const lines = (items: readonly string[]): string => items.map(s => s.endsWith("\n") ? s : s + "\n").join("");
        return { units: lines(this.tableManager.getUnitManager().save()), types: lines(this.tableManager.getTypeManager().save()) };
    }

    public setTypeInfo(info: TypeInfo): EngineAlert | null
    {
        try
        {
            // (Units first, which the types can use)
            const unitManager = this.tableManager.getUnitManager();
            const typeManager = this.tableManager.getTypeManager();
            unitManager.clearAllUser();
            unitManager.loadUserUnits(info.units);
            typeManager.clearAllUser();
            typeManager.loadTypeDecls(info.types);
            // Java: MainWindow's menu items, View.modified after the dialog
            this.modified();
            return null;
        }
        catch (e)
        {
            return alertFor("error.saving.type.change", e);
        }
    }

    // Java: View.createTable's COMMENT, a new GridComment
    public addComment(column: number, row: number): void
    {
        this.tableManager.addComment(new GridComment(SaveTag.generateRandom(), "", new CellPosition(CellPosition.row(row), CellPosition.col(column)), 2, 2));
    }

    private comment(id: string): GridComment | null
    {
        for (const [c, cid] of this.comments)
        {
            if (cid === id)
                return c;
        }
        return null;
    }

    public setCommentContent(id: string, content: string): void
    {
        // (Java didn't mark the file as modified, so the change was only saved with the next one: a bug)
        this.comment(id)?.setContent(content);
        this.tablesChanged();
        this.modified();
    }

    public setCommentBottomRight(id: string, column: number, row: number): void
    {
        // (Java didn't mark the file as modified either)
        this.comment(id)?.setBottomRight(new CellPosition(CellPosition.row(row), CellPosition.col(column)));
        this.tablesChanged();
        this.modified();
    }

    public removeComment(id: string): void
    {
        const c = this.comment(id);
        if (c !== null)
            this.tableManager.removeComment(c);
    }

    public createDataTable(tableName: string, column: NewColumnDetails, columnIndex: number, rowIndex: number): EngineAlert | null
    {
        try
        {
            const { columnId, dataType, defaultValue } = this.newColumn(column);
            // (A blank name is made up, as Table does for an empty TableId)
            const initialLoadDetails = new Table.InitialLoadDetails(new TableId(tableName), null, new CellPosition(CellPosition.row(rowIndex), CellPosition.col(columnIndex)), null);
            this.tableManager.record(new ImmediateDataSource(this.tableManager, initialLoadDetails, EditableRecordSet.newRecordSetSingleColumn(columnId, dataType, defaultValue)));
            return null;
        }
        catch (e)
        {
            return alertFor("error.creating.first.column", e);
        }
    }

    // Java: View's pasteIntoEmpty
    public pasteTable(content: string | null, text: string | null, columnIndex: number, rowIndex: number): { readonly id: string } | EngineAlert | null
    {
        const target = new CellPosition(CellPosition.row(rowIndex), CellPosition.col(columnIndex));
        const loaded = ClipboardUtils.loadValuesFromClipboard(this.tableManager.getTypeManager(), content);
        if (loaded === null)
        {
            // Try treating them as text values (Java: a temporary file of them, text imported):
            if (text !== null && text.trim() !== "")
            {
                this.imports.importText(new JavaFile("clipboard.txt", javaUtf8Bytes(text)), target, t =>
                {
                    this.tableManager.record(t);
                    this.sendEvent({ kind: "tableImported", id: t.getId().getRaw(), column: columnIndex });
                });
            }
            return null;
        }
        if (loaded.length === 0)
            return null;
        try
        {
            const initialLoadDetails = new Table.InitialLoadDetails(null, null, target, null);
            const data = new ImmediateDataSource(this.tableManager, initialLoadDetails, new EditableRecordSet(loaded.map((c, i) => c.load(i)), () => Math.max(0, ...loaded.map(c => c.dataValues.length))));
            this.tableManager.record(data);
            return { id: data.getId().getRaw() };
        }
        catch (e)
        {
            return alertFor("error.pasting.table.data", e);
        }
    }

    public importers(): readonly ImporterInfo[]
    {
        return this.imports.importers();
    }

    // Java: View.createTable's Import File and Import URL (ImporterManager), recording the tables made
    public importFile(name: string, bytes: Uint8Array, url: string | null, importer: number | null, columnIndex: number, rowIndex: number): void
    {
        this.imports.importFile(name, bytes, url, importer, new CellPosition(CellPosition.row(rowIndex), CellPosition.col(columnIndex)), d => this.tableManager.record(d));
    }

    public importChoice(session: number, index: number, change: ImportChoiceChange): { readonly error: string | null, readonly changed: boolean }
    {
        return this.imports.choice(session, index, change);
    }

    public importSource(session: number): ImportPreview
    {
        return this.imports.source(session);
    }

    public importDest(session: number, trim: ImportTrim): ImportPreview
    {
        return this.imports.dest(session, trim);
    }

    public importClose(session: number, ok: boolean): void
    {
        this.imports.close(session, ok);
    }

    public htmlTablePicked(request: number, picked: { readonly vals: readonly (readonly string[])[], readonly columnNames: readonly string[] } | null): void
    {
        this.imports.answer(request, picked);
    }

    public rTablesPicked(request: number, picked: readonly number[] | null): void
    {
        this.imports.answer(request, picked);
    }

    public importerPicked(request: number, importer: number | null): void
    {
        this.imports.answer(request, importer);
    }

    public addColumn(id: string, version: number, beforeColumn: string | null, column: NewColumnDetails): EngineAlert | null
    {
        const table = this.current(id, version);
        if (!(table instanceof ImmediateDataSource))
            return null;
        try
        {
            const { columnId, dataType, defaultValue } = this.newColumn(column);
            const maker = ColumnUtility.makeImmediateColumn(dataType, columnId, defaultValue);
            table.getData().addColumn(beforeColumn === null ? null : new ColumnId(beforeColumn), rs => maker.apply(rs));
            return null;
        }
        catch (e)
        {
            return alertFor("error.adding.column", e);
        }
    }

    public appendRows(id: string, version: number, count: number): EngineAlert | null
    {
        const appendRows = this.current(id, version)?.getOperations().appendRows ?? null;
        if (appendRows === null)
            return null;
        try
        {
            appendRows(count);
            return null;
        }
        catch (e)
        {
            return alertFor("error.finding.length", e, id);
        }
    }

    public insertRows(id: string, version: number, row: number, count: number): EngineAlert | null
    {
        const insertRows = this.current(id, version)?.getOperations().insertRows ?? null;
        if (insertRows === null)
            return null;
        try
        {
            insertRows(row, count);
            return null;
        }
        catch (e)
        {
            // (Java logged it, on its worker thread)
            return alertFor("error.inserting.rows", e);
        }
    }

    public deleteRows(id: string, version: number, row: number, count: number): EngineAlert | null
    {
        const deleteRows = this.current(id, version)?.getOperations().deleteRows ?? null;
        if (deleteRows === null)
            return null;
        try
        {
            deleteRows(row, count);
            return null;
        }
        catch (e)
        {
            // (Java logged it, on its worker thread)
            return alertFor("error.removing.rows", e);
        }
    }

    public renameTable(id: string, newName: string): EngineAlert | null
    {
        const renameTable = this.tables.get(id)?.table.getOperations().renameTable ?? null;
        // (Its errors are shown through the ErrorHandler)
        renameTable?.(new TableId(newName));
        return null;
    }

    public deleteTable(id: string): void
    {
        const table = this.tables.get(id)?.table;
        if (table !== undefined)
            this.tableManager.remove(table.getId());
    }

    public deleteColumn(id: string, version: number, column: string): EngineAlert | null
    {
        const columnId = new ColumnId(column);
        const deleteColumn = this.current(id, version)?.getOperations().deleteColumn(columnId) ?? null;
        if (deleteColumn === null)
            return null;
        try
        {
            deleteColumn(columnId);
            return null;
        }
        catch (e)
        {
            // (Java logged it, on its worker thread)
            return alertFor("error.deleting.column", e);
        }
    }

    public columnDetails(id: string, version: number, column: string): { readonly type: string, readonly defaultValue: string | null } | null
    {
        const c = this.current(id, version)?.getData().getColumnOrNull(new ColumnId(column)) ?? null;
        if (c === null)
            return null;
        const defaultValue = c.getDefaultValue();
        return {
            // (Java: EditImmediateColumnDialog's TypeExpression.fromDataType)
            type: TypeExpression.fromDataType(c.getType().getType()).save(Expression.SaveDestination.TO_FILE, TableAndColumnRenames.EMPTY),
            defaultValue: defaultValue === null ? null : DataTypeUtility.valueToString(defaultValue),
        };
    }

    public columnLookup(us: string | null, src: string | null): ColumnLookupInfo
    {
        return columnLookupInfo(this.tableManager, us, src);
    }

    // Java: View's new-table dialog's TRANSFORM, and View.createTransform: TransformationInfo.make, with
    // the source table picked (for those with one)
    public createTransformation(kind: TransformationKind, src: string | null, position: { readonly column: number, readonly row: number } | null, rightOf: string | null): { readonly id: string } | EngineAlert
    {
        try
        {
            const srcTable = src === null ? null : this.tableManager.getSingleTableOrThrow(new TableId(src));
            const info = kind === "calculate" ? new Calculate.Info() : kind === "aggregate" ? new Aggregate.Info() : kind === "filter" ? new Filter.Info() : kind === "sort" ? new Sort.Info()
                : kind === "hideColumns" ? new HideColumns.Info() : kind === "edit" ? new ManualEdit.Info() : kind === "join" ? new Join.Info() : kind === "runr" ? new RTransformation.Info()
                : new Concatenate.Info();
            const at = position === null ? this.tableManager.getNextInsertPosition(rightOf === null ? null : new TableId(rightOf)) : new CellPosition(CellPosition.row(position.row), CellPosition.col(position.column));
            const make = info.make(this.tableManager, at, () => srcTable);
            if (make === null)
                throw new InternalException("No source table");
            const transformation = this.tableManager.record(make());
            return { id: transformation.getId().getRaw() };
        }
        catch (e)
        {
            return alertFor("error.creating.transformation", e);
        }
    }

    public transformationDetails(id: string): TransformationDetails | null
    {
        const table = this.tables.get(id)?.table;
        if (table instanceof Filter)
            return { kind: "filter", src: table.getSrcTableId().getRaw(), expression: saveExpression(table.getFilterExpression()) };
        if (table instanceof Check)
            return { kind: "check", src: table.getSrcTableId().getRaw(), expression: saveExpression(table.getCheckExpression()), checkType: table.getCheckType().name() as CheckTypeName };
        if (table instanceof Sort)
            return { kind: "sort", src: table.getSrcTableId().getRaw(), sortBy: table.getSortBy().map(p => [p.getFirst().getRaw(), p.getSecond().name() as SortDirectionName] as const) };
        if (table instanceof Join)
            return { kind: "join", primary: table.getPrimarySource().getRaw(), secondary: table.getSecondarySource().getRaw(), leftJoin: table.isKeepPrimaryWithNoMatch(), columns: table.getColumnsToMatch().map(p => [p.getFirst().getRaw(), p.getSecond().getRaw()] as const) };
        if (table instanceof Concatenate)
            return { kind: "concatenate", tables: table.getPrimarySources().map(t => t.getRaw()), includeMarkerColumn: table.isIncludeMarkerColumn() };
        if (table instanceof HideColumns)
            return { kind: "hideColumns", src: table.getSrcTableId().getRaw(), hidden: table.getHiddenColumns().map(c => c.getRaw()) };
        if (table instanceof ManualEdit)
        {
            const columnIds = (t: Table | null): string[] =>
            {
                try
                {
                    return t === null ? [] : t.getData().getColumnIds().map(c => c.getRaw());
                }
                catch (e)
                {
                    if (!(e instanceof UserException || e instanceof InternalException))
                        throw e;
                    return [];
                }
            };
            return { kind: "manualEdit", src: table.getSrcTableId().getRaw(), identifier: table.getReplacementIdentifier()?.getRaw() ?? null, columns: columnIds(table), srcColumns: columnIds(table.getSrcTable()), entries: manualEditEntries(table).map(entryInfo) };
        }
        if (table instanceof Aggregate)
            return { kind: "aggregate", src: table.getSrcTableId().getRaw(), splitBy: table.getSplitBy().map(c => c.getRaw()), columns: table.getColumnExpressions().map(p => [p.getFirst().getRaw(), saveExpression(p.getSecond())] as const) };
        if (table instanceof RTransformation)
            return { kind: "runr", tables: table.getInputTables().map(t => t.getRaw()), packages: table.getPackagesToLoad(), expression: table.getRExpression() };
        return null;
    }

    // Java: TableHat.editSort
    public setSort(id: string, sortBy: readonly (readonly [string, SortDirectionName])[], rename: RenameOnEditKind): EngineAlert | null
    {
        const sort = this.tables.get(id)?.table;
        if (!(sort instanceof Sort))
            return null;
        try
        {
            const mgr = this.tableManager;
            const newSort = sortBy.map(([c, d]) => new Pair(new ColumnId(c), d === "ASCENDING" ? Sort.Direction.ASCENDING : Sort.Direction.DESCENDING));
            mgr.edit(sort, newId => new Sort(mgr, sort.getDetailsForCopy(newId), sort.getSrcTableId(), newSort), renameOnEdit(rename, Sort.suggestedName(newSort)));
            return null;
        }
        catch (e)
        {
            return alertFor("error.editing.sort", e);
        }
    }

    // Java: TableHat.editJoin
    public setJoin(id: string, primary: string, secondary: string, leftJoin: boolean, columns: readonly (readonly [string, string])[], rename: RenameOnEditKind): EngineAlert | null
    {
        const join = this.tables.get(id)?.table;
        if (!(join instanceof Join))
            return null;
        try
        {
            const mgr = this.tableManager;
            const joinOn = columns.map(([a, b]) => new Pair(new ColumnId(a), new ColumnId(b)));
            mgr.edit(join, newId => new Join(mgr, join.getDetailsForCopy(newId), new TableId(primary), new TableId(secondary), leftJoin, joinOn), renameOnEdit(rename, Join.suggestedName(joinOn)));
            return null;
        }
        catch (e)
        {
            return alertFor("error.editing.join", e);
        }
    }

    // Java: TableHat.editConcatenate
    public setConcatenate(id: string, tables: readonly string[], rename: RenameOnEditKind): EngineAlert | null
    {
        const concatenate = this.tables.get(id)?.table;
        if (!(concatenate instanceof Concatenate))
            return null;
        try
        {
            const mgr = this.tableManager;
            const newList = tables.map(t => new TableId(t));
            mgr.edit(concatenate, newId => new Concatenate(mgr, concatenate.getDetailsForCopy(newId), newList, concatenate.getIncompleteColumnHandling(), concatenate.isIncludeMarkerColumn()), renameOnEdit(rename, Concatenate.suggestedName(newList)));
            return null;
        }
        catch (e)
        {
            return alertFor("error.editing.concatenate", e);
        }
    }

    // Java: TableHat.editR's edit, after the dialog
    public setR(id: string, tables: readonly string[], packages: readonly string[], expression: string, rename: RenameOnEditKind): EngineAlert | null
    {
        const r = this.tables.get(id)?.table;
        if (!(r instanceof RTransformation))
            return null;
        try
        {
            const mgr = this.tableManager;
            mgr.unban(expression);
            mgr.edit(r, newId => new RTransformation(mgr, r.getDetailsForCopy(newId), tables.map(t => new TableId(t)), packages, expression), renameOnEdit(rename, RTransformation.suggestedName(expression)));
            return null;
        }
        catch (e)
        {
            return alertFor("error.editing.r.transformation", e);
        }
    }

    // Java: the Concatenate hat's "with/without source column", which doesn't rename
    public toggleConcatenateMarker(id: string): EngineAlert | null
    {
        const concatenate = this.tables.get(id)?.table;
        if (!(concatenate instanceof Concatenate))
            return null;
        try
        {
            const mgr = this.tableManager;
            mgr.edit(concatenate, newId => new Concatenate(mgr, concatenate.getDetailsForCopy(newId), concatenate.getPrimarySources(), concatenate.getIncompleteColumnHandling(), !concatenate.isIncludeMarkerColumn()), RenameOnEdit.UNNEEDED);
            return null;
        }
        catch (e)
        {
            return alertFor("error.editing.concatenate", e);
        }
    }

    // Java: TableHat.editHideColumns
    public setHiddenColumns(id: string, hidden: readonly string[], rename: RenameOnEditKind): EngineAlert | null
    {
        const hide = this.tables.get(id)?.table;
        if (!(hide instanceof HideColumns))
            return null;
        try
        {
            const mgr = this.tableManager;
            const newHidden = hidden.map(c => new ColumnId(c));
            mgr.edit(hide, newId => new HideColumns(mgr, hide.getDetailsForCopy(newId), hide.getSrcTableId(), newHidden), renameOnEdit(rename, HideColumns.suggestedName(newHidden)));
            return null;
        }
        catch (e)
        {
            return alertFor("error.hiding.column", e);
        }
    }

    // Java: TableDisplay.editAfterCreation's Filter (renaming to the suggested name), and TableHat's
    // editExpressionLink for a Filter (renaming if the old name was automatic)
    public setFilterExpression(id: string, expression: string, rename: RenameOnEditKind): EngineAlert | null
    {
        const filter = this.tables.get(id)?.table;
        if (!(filter instanceof Filter))
            return null;
        try
        {
            const mgr = this.tableManager;
            const newExp = this.loadExpression(expression);
            mgr.edit(filter, newId => new Filter(mgr, filter.getDetailsForCopy(newId), filter.getSrcTableId(), newExp), renameOnEdit(rename, Filter.suggestedName(newExp)));
            return null;
        }
        catch (e)
        {
            return alertFor(rename === "TO_SUGGESTED" ? "error.editing.filter" : "error.editing.column", e);
        }
    }

    // Java: TableHat's editCheckLink
    public fixExpression(id: string, expression: string): EngineAlert | null
    {
        const table = this.tables.get(id)?.table;
        if (table === undefined)
            return null;
        // (The error shown: a Filter's is only thrown once, when its rows are counted)
        let error = this.rowErrors.get(table);
        try
        {
            table.getData();
        }
        catch (e)
        {
            error = e;
        }
        if (!(error instanceof ExpressionErrorException))
            return null;
        const fixer = error.editableExpression;
        try
        {
            const newExp = this.loadExpression(expression);
            // (Java: "we'll live without rename on fix")
            this.tableManager.edit(table, () => fixer.replaceExpression(newExp), RenameOnEdit.UNNEEDED);
            return null;
        }
        catch (e)
        {
            return alertFor("error.applying.fix", e);
        }
    }

    public setCheck(id: string, checkType: CheckTypeName, expression: string): EngineAlert | null
    {
        const check = this.tables.get(id)?.table;
        if (!(check instanceof Check))
            return null;
        try
        {
            const mgr = this.tableManager;
            const newExp = this.loadExpression(expression);
            mgr.edit(check, newId => new Check(mgr, check.getDetailsForCopy(newId), check.getSrcTableId(), checkTypeOf(checkType), newExp), RenameOnEdit.ifOldAuto(Check.suggestedName(newExp)));
            return null;
        }
        catch (e)
        {
            return alertFor("error.editing.column", e);
        }
    }

    // Java: View's new-table dialog's CHECK
    public createCheck(src: string, checkType: CheckTypeName, expression: string, column: number, row: number): EngineAlert | null
    {
        try
        {
            const position = new CellPosition(CellPosition.row(row), CellPosition.col(column));
            this.tableManager.record(new Check(this.tableManager, new Table.InitialLoadDetails(null, null, position, null), new TableId(src), checkTypeOf(checkType), this.loadExpression(expression)));
            return null;
        }
        catch (e)
        {
            return alertFor("error.creating.check", e);
        }
    }

    // Java: TableHat's editSourceLink (which doesn't rename: "ideally would rename, but will live without")
    public setSource(id: string, src: string): EngineAlert | null
    {
        const table = this.tables.get(id)?.table;
        if (!(table instanceof Transformation) || !("withNewSource" in table) || typeof table.withNewSource !== "function")
            return null;
        try
        {
            const withNewSource = (table.withNewSource as (newSrcTableId: TableId) => Transformation).bind(table);
            this.tableManager.edit(table, _id => withNewSource(new TableId(src)), RenameOnEdit.UNNEEDED);
            return null;
        }
        catch (e)
        {
            return alertFor("error.editing.table", e);
        }
    }

    public calculateColumn(id: string, column: string): { readonly expression: string | null } | null
    {
        const calc = this.tables.get(id)?.table;
        if (!(calc instanceof Calculate))
            return null;
        const columnId = new ColumnId(column);
        // Start with the existing value.
        let expression: Expression | null = calc.getCalculatedColumns().get(columnId) ?? null;
        // If that doesn't exist, copy the name of the column if appropriate:
        try
        {
            if (expression === null && calc.getData().getColumns().some(c => c.getName().equals(columnId)))
                expression = IdentExpression.column(columnId);
        }
        catch (e)
        {
            if (!(e instanceof UserException || e instanceof InternalException))
                throw e;
        }
        return { expression: expression === null ? null : saveExpression(expression) };
    }

    // Whether these changes to a Calculate's column only rename a column which it passes on; if so, the
    // table where it starts, or why it can't be renamed
    public checkColumnRename(id: string, column: string, newColumn: string, expression: string): { readonly table: string } | { readonly refused: string } | null
    {
        const calc = this.tables.get(id)?.table;
        const columnId = new ColumnId(column);
        if (!(calc instanceof Calculate) || newColumn === column || calc.getCalculatedColumns().has(columnId))
            return null;
        try
        {
            if (saveExpression(this.loadExpression(expression)) !== saveExpression(IdentExpression.column(columnId)))
                return null;
        }
        catch (e)
        {
            if (e instanceof UserException || e instanceof InternalException)
                return null;
            throw e;
        }
        const found = columnOrigin(this.tableManager, calc, columnId);
        return "origin" in found ? { table: found.origin.getId().getRaw() }
            : { refused: "This column comes from table " + found.blockedBy.getId().getRaw() + ", which it can't be renamed through." };
    }

    // Renames a column which a Calculate passes on, where it starts
    public renameColumnThrough(id: string, column: string, newColumn: string): EngineAlert | null
    {
        const calc = this.tables.get(id)?.table;
        if (!(calc instanceof Calculate))
            return null;
        const from = new ColumnId(column);
        const to = new ColumnId(newColumn);
        try
        {
            const found = columnOrigin(this.tableManager, calc, from);
            if (!("origin" in found))
                return null;
            const refused = this.renameColumnFrom(found.origin, from, to);
            if (refused !== null)
                return { title: "Error", message: refused + "  Nothing was renamed." };
            this.modified();
            return null;
        }
        catch (e)
        {
            return alertFor("error.saving.column", e);
        }
    }

    // Before a change to a Calculate's or Aggregate's own column which renames it: renames it, so that
    // later tables use the new name, or says why not.  Returns the table as it then is, and the column's
    // name in it (the new one only if it was renamed here).
    // PORT-NOTE: bug fix.  Java left later tables using the old name.
    private renameOwnColumn<T extends Calculate | Aggregate>(id: string, table: T, oldColumn: string | null, newColumn: string): { readonly table: T, readonly name: string | null, readonly refused: string | null }
    {
        if (oldColumn === null || oldColumn === newColumn || !isUsed(this.tableManager, table))
            return { table, name: oldColumn, refused: null };
        const refused = this.renameColumnFrom(table, new ColumnId(oldColumn), new ColumnId(newColumn));
        return { table: (this.tables.get(id)?.table ?? table) as T, name: refused === null ? newColumn : oldColumn, refused };
    }

    // Renames a column in the table where it starts and all after it, or returns why it can't
    private renameColumnFrom(origin: Table, from: ColumnId, to: ColumnId): string | null
    {
        const updateHidden = this.hiddenColumnUpdater(from, to);
        const refused = renameColumnAtOrigin(this.tableManager, origin, from, to);
        if (refused === null)
            updateHidden();
        return refused;
    }

    // Custom displays' hidden columns are by name, so a renamed column must be renamed in them too.  Call
    // before the rename, then call what it returns after it.  Only tables which had the old name and now
    // have the new one are changed, as another table may have its own column of the old name.
    // PORT-NOTE: bug fix.  Java left the old name, so the column was shown again.
    private hiddenColumnUpdater(from: ColumnId, to: ColumnId): () => void
    {
        const has = (tableId: TableId, column: ColumnId): boolean =>
        {
            const table = this.tableManager.getSingleTableOrNull(tableId);
            try
            {
                return table !== null && table.getData().getColumnIds().some(c => c.equals(column));
            }
            catch (e)
            {
                if (!(e instanceof UserException || e instanceof InternalException))
                    throw e;
                return false;
            }
        };
        const affected = [...this.displays]
            .filter(([table, display]) => display.getSecond().some(c => c.equals(from)) && has(table.getId(), from))
            .map(([table, display]) => [table.getId(), display] as const);
        return () =>
        {
            for (const [tableId, display] of affected)
            {
                if (has(tableId, to) && !has(tableId, from))
                    this.setDisplay(tableId.getRaw(), Table.Display[display.getFirst()] as TableDisplayMode, display.getSecond().map(c => c.equals(from) ? to.getRaw() : c.getRaw()));
            }
        };
    }

    // Java: TableDisplay.addColumnBefore_Calc and TransformationEdits.editColumn_Calc
    public setCalculateColumn(id: string, oldColumn: string | null, newColumn: string, expression: string, rename: RenameOnEditKind): EngineAlert | null
    {
        const calc = this.tables.get(id)?.table;
        if (!(calc instanceof Calculate))
            return null;
        try
        {
            const mgr = this.tableManager;
            const loaded = this.loadExpression(expression);
            const own = oldColumn !== null && mgr.getSingleTableOrNull(calc.getSrcTableId())?.getData().getColumnOrNull(new ColumnId(oldColumn)) == null;
            // (A column which was replacing one of the source's: later tables keep that one)
            const { table: current, name, refused } = own ? this.renameOwnColumn(id, calc, oldColumn, newColumn) : { table: calc, name: oldColumn, refused: null };
            const replaced = name === null ? null : new ColumnId(name);
            const newCols = Utility.appendToMap(current.getCalculatedColumns(), new ColumnId(newColumn), loaded, replaced);
            const toCalculate = new HashMap<ColumnId, Expression>();
            newCols.forEach((v, k) => toCalculate.set(k, v));
            mgr.edit(current, newId => new Calculate(mgr, current.getDetailsForCopy(newId), current.getSrcTableId(), toCalculate), renameOnEdit(rename, Calculate.suggestedName(toCalculate)));
            return notRenamed(refused);
        }
        catch (e)
        {
            return alertFor(oldColumn === null ? "error.adding.column" : "error.saving.column", e);
        }
    }

    public moveCalculateColumn(id: string, editingColumn: string, newColumn: string | null, expression: string): EngineAlert | null
    {
        const calc = this.tables.get(id)?.table;
        if (!(calc instanceof Calculate))
            return null;
        try
        {
            calc.makeEditor(new ColumnId(editingColumn)).moveExpressionToNewCalculation()(new Pair(newColumn === null ? null : new ColumnId(newColumn), this.loadExpression(expression)));
            return null;
        }
        catch (e)
        {
            return alertFor("error.moving.calculate", e);
        }
    }

    // Java: TableDisplay.addColumnBefore_Agg (added at the end), TransformationEdits.editColumn_Agg, and
    // editAfterCreation's (TableDisplay's aggregate visitor)
    public setAggregateColumn(id: string, oldColumn: string | null, newColumn: string, expression: string, splitBy: readonly string[], rename: RenameOnEditKind): EngineAlert | null
    {
        const agg = this.tables.get(id)?.table;
        if (!(agg instanceof Aggregate))
            return null;
        try
        {
            const mgr = this.tableManager;
            const newColumnId = new ColumnId(newColumn);
            const loaded = this.loadExpression(expression);
            const newSplitBy = splitBy.map(c => new ColumnId(c));
            const { table: current, name, refused } = this.renameOwnColumn(id, agg, oldColumn, newColumn);
            const replaced = name === null ? null : new ColumnId(name);
            const oldColumns = current.getColumnExpressions();
            const newCols = oldColumn === null ? [...oldColumns, new Pair(newColumnId, loaded)]
                : oldColumns.map(c => c.getFirst().equals(replaced) ? new Pair(newColumnId, loaded) : c);
            // PORT-NOTE: bug fix.  Java's addColumnBefore_Agg (adding a column, renaming if the old name
            // was automatic) suggested the name from the old split, not the one chosen in the dialog,
            // which the Aggregate is given.
            mgr.edit(current, newId => new Aggregate(mgr, current.getDetailsForCopy(newId), current.getSrcTableId(), newCols, newSplitBy), renameOnEdit(rename, Aggregate.suggestedName(newSplitBy, newCols)));
            return notRenamed(refused);
        }
        catch (e)
        {
            return alertFor(oldColumn === null ? "error.adding.column" : "error.saving.column", e);
        }
    }

    // Java: TransformationEdits.editAggregateSplitBy
    public setAggregateSplitBy(id: string, splitBy: readonly string[], rename: RenameOnEditKind): EngineAlert | null
    {
        const agg = this.tables.get(id)?.table;
        if (!(agg instanceof Aggregate))
            return null;
        try
        {
            const mgr = this.tableManager;
            const newSplitBy = splitBy.map(c => new ColumnId(c));
            mgr.edit(agg, newId => new Aggregate(mgr, agg.getDetailsForCopy(newId), agg.getSrcTableId(), agg.getColumnExpressions(), newSplitBy), renameOnEdit(rename, Aggregate.suggestedName(newSplitBy, agg.getColumnExpressions())));
            return null;
        }
        catch (e)
        {
            return alertFor("error.editing.aggregate", e);
        }
    }

    // Java: TableDisplay.transformType's possibles
    public typeTransforms(id: string, version: number, column: string): { readonly transforms: readonly TypeTransformInfo[] } | EngineAlert | null
    {
        const table = this.current(id, version);
        if (table === null)
            return null;
        try
        {
            const saveType = (t: DataType): string => TypeExpression.fromDataType(t).save(Expression.SaveDestination.TO_FILE, TableAndColumnRenames.EMPTY);
            return {
                transforms: typeTransforms(this.tableManager, table, new ColumnId(column)).map(tt => ({
                    destType: tt.destType.toString(),
                    expression: "expression" in tt ? saveExpression(tt.expression) : null,
                    unwrap: "unwrap" in tt ? saveType(tt.unwrap) : null,
                })),
            };
        }
        catch (e)
        {
            return alertFor("error.investigating.type.transformation", e);
        }
    }

    // Java: TableDisplay.transformType, once the type is picked: a Calculate to the right of the others
    public createTypeTransform(id: string, column: string, expression: string): EngineAlert | null
    {
        const table = this.tables.get(id)?.table;
        if (table === undefined)
            return null;
        try
        {
            const tableManager = this.tableManager;
            const targetPos = tableManager.getNextInsertPosition(table.getId());
            const columns = new HashMap<ColumnId, Expression>();
            columns.set(new ColumnId(column), this.loadExpression(expression));
            tableManager.record(new Calculate(tableManager, new Table.InitialLoadDetails(null, null, targetPos, null), table.getId(), columns));
            return null;
        }
        catch (e)
        {
            return alertFor("error.making.type.transformation", e);
        }
    }

    // Java: TableDisplay.promptForTransformationEdit, once Yes is clicked: a Manual Edit of the table to
    // the right of the others, with the edit
    public createManualEditFromPrompt(prompt: number): { readonly id: string } | EngineAlert | null
    {
        const details = this.transformationEditPrompts.get(prompt);
        this.transformationEditPrompts.delete(prompt);
        if (details === undefined)
            return null;
        try
        {
            const mgr = this.tableManager;
            const insertPos = mgr.getNextInsertPosition(details.table.getId());
            const manualEdit = mgr.record(new ManualEdit(mgr, new Table.InitialLoadDetails(null, null, insertPos, null), details.table.getId(), null,
                [[details.column.getFirst(), new ManualEdit.ColumnReplacementValues(details.column.getSecond(), [new Pair<Value, Either<string, Value>>(new Decimal(details.index), details.value)])]]));
            return { id: manualEdit.getId().getRaw() };
        }
        catch (e)
        {
            return alertFor("error.creating.edit", e);
        }
    }

    // Java: TableHat.editManualEdit (just made), and the hat's editBy
    public setManualEditIdentifier(id: string, column: string | null, rename: RenameOnEditKind, from: "creation" | "hat"): EngineAlert | null
    {
        const manualEdit = this.tables.get(id)?.table;
        if (!(manualEdit instanceof ManualEdit))
            return null;
        try
        {
            const newReplacementKey = column === null ? null : new ColumnId(column);
            this.tableManager.edit(manualEdit, manualEdit.swapReplacementIdentifierTo(newReplacementKey), renameOnEdit(rename, ManualEdit.suggestedName(newReplacementKey, manualEdit.getReplacements())));
            return null;
        }
        catch (e)
        {
            return alertFor(from === "creation" ? "error.editing.manual.edit" : "error.changing.edit.transformation", e);
        }
    }

    // Java: CheckDisplay's showExplanation, and TableDisplay.getMenuItems' "Why?" (each worked out on a
    // worker thread): the explanation, and the table its locations are relative to
    public explanation(id: string, target: ExplanationTarget): { readonly srcTable: string, readonly info: ExplanationInfo } | null
    {
        const table = this.tables.get(id)?.table;
        if (table === undefined)
            return null;
        const show = (explanation: Explanation | null, srcTableId: TableId): { readonly srcTable: string, readonly info: ExplanationInfo } | null =>
            explanation === null ? null : { srcTable: srcTableId.getRaw(), info: explanationInfo(explanation, srcTableId) };
        // Java: the expression's value at the row, with its explanation (or the error's)
        const explain = (calculate: () => Expression.ValueResult): Explanation | null =>
        {
            try
            {
                return calculate().makeExplanation(null);
            }
            catch (e)
            {
                if (e instanceof EvaluationException)
                    return e.makeExplanation();
                if (e instanceof InternalException)
                {
                    Log.log(e);
                    return null;
                }
                throw e;
            }
        };
        if (target.kind === "check")
            return table instanceof Check ? show(table.getExplanation(), table.getSrcTableId()) : null;
        const columnId = new ColumnId(target.column);
        const typeManager = this.tableManager.getTypeManager();
        if (table instanceof Aggregate)
        {
            const expression = table.getColumnExpressions().find(p => p.getFirst().equals(columnId))?.getSecond();
            return expression === undefined ? null : show(explain(() => expression.calculateValue(table.recreateEvaluateState(typeManager, target.row, true))), table.getSrcTableId());
        }
        if (table instanceof Calculate)
        {
            const expression = table.getCalculatedColumns().get(columnId);
            return expression === undefined ? null : show(explain(() => expression.calculateValue(new EvaluateState(typeManager, target.row, true))), table.getSrcTableId());
        }
        if (table instanceof Filter)
        {
            try
            {
                const srcRowIndex = table.getSourceRowFor(target.row);
                return srcRowIndex === null ? null : show(explain(() => table.getFilterExpression().calculateValue(new EvaluateState(typeManager, srcRowIndex, true))), table.getSrcTableId());
            }
            catch (e)
            {
                if (!(e instanceof InternalException || e instanceof UserException))
                    throw e;
                Log.log(e);
                return null;
            }
        }
        return null;
    }

    // Java: TableHat's editList, once ManualEditEntriesDialog closes
    public setManualEditEntries(id: string, keep: readonly number[], jumpTo: number | null): { readonly jumpTo: { readonly row: number, readonly column: string } | null } | EngineAlert | null
    {
        const manualEdit = this.tables.get(id)?.table;
        if (!(manualEdit instanceof ManualEdit))
            return null;
        try
        {
            const entries = manualEditEntries(manualEdit);
            const jumpEntry = jumpTo === null ? null : entries[jumpTo] ?? null;
            // Java: ManualEditEntriesDialog.fromEntries
            const items = HashMap.javaOrder<ColumnId, [ComparableValue, ComparableEither<string, ComparableValue>][]>();
            for (const entry of keep.map(i => entries[i]).filter(e => e !== undefined))
            {
                const forColumn = items.get(entry.column) ?? [];
                const existing = forColumn.findIndex(([k]) => k.compareTo(entry.key) === 0);
                if (existing === -1)
                    forColumn.push([entry.key, entry.value]);
                else
                    forColumn[existing] = [entry.key, entry.value];
                items.set(entry.column, forColumn);
            }
            const newValues = HashMap.javaOrder<ColumnId, ManualEdit.ColumnReplacementValues>();
            items.forEach((m, c) => newValues.set(c, new ManualEdit.ColumnReplacementValues(manualEdit.getData().getColumn(c).getType().getType(), m.map(([k, v]) => new Pair<Value, Either<string, Value>>(k.getValue(), v.map(x => x.getValue()))))));
            // PORT-NOTE: bug fix: Java only jumped to the entry clicked after a change (inside the check
            // below), so clicking an entry with none deleted did nothing; here it jumps either way.
            const jump = jumpEntry === null ? null : this.manualEditLocation(manualEdit, jumpEntry);
            if (!newValues.equals(manualEdit.getReplacements()))
                this.tableManager.edit(manualEdit, manualEdit.swapReplacementsTo([...newValues.entries()]), renameOnEdit("IF_OLD_AUTO", ManualEdit.suggestedName(manualEdit.getReplacementIdentifier(), newValues)));
            return { jumpTo: jump };
        }
        catch (e)
        {
            return alertFor("error.deleting.manual.edits", e);
        }
    }

    // Java: editList's "Finding manual edit location": the row of the entry's key in the source (the
    // last, if several), or for a row number, that row
    private manualEditLocation(manualEdit: ManualEdit, entry: ManualEditEntry): { readonly row: number, readonly column: string } | null
    {
        try
        {
            const srcTable = manualEdit.getSrcTable();
            if (srcTable === null)
                return null;
            const srcData = srcTable.getData();
            const keyColumnId = manualEdit.getReplacementIdentifier();
            let rowIndex = -1;
            if (keyColumnId === null)
                rowIndex = Number((entry.key.getValue() as Decimal).toString());
            else
            {
                const keyColumn = srcData.getColumn(keyColumnId).getType();
                for (let row = 0; row < srcData.getLength(); row++)
                {
                    try
                    {
                        if (Utility.compareValues(keyColumn.getCollapsed(row), entry.key.getValue()) === 0)
                            rowIndex = row;
                    }
                    catch (e)
                    {
                        // Ignore fetch issues, just check following value.
                        if (!(e instanceof UserException))
                            throw e;
                    }
                }
            }
            return rowIndex === -1 ? null : { row: Math.trunc(rowIndex), column: entry.column.getRaw() };
        }
        catch (e)
        {
            if (e instanceof InternalException)
                Log.log(e);
            else if (!(e instanceof UserException))
                throw e;
            return null;
        }
    }

    // An expression from the GUI, saved as in a file
    private loadExpression(expression: string): Expression
    {
        return ExpressionUtil.parse(null, expression, ExpressionVersion.latest(), this.tableManager.getTypeManager(), FunctionList.getFunctionLookup(this.tableManager.getUnitManager()));
    }

    // Java: TransformationEdits.editColumn_IDS
    public editColumn(id: string, version: number, column: string, details: NewColumnDetails): EngineAlert | null
    {
        const data = this.current(id, version);
        if (!(data instanceof ImmediateDataSource))
            return null;
        const columnId = new ColumnId(column);
        try
        {
            const columnDetails = this.newColumn(details);
            let makeReplacement: (() => ImmediateDataSource) | null = null;
            // If column type and default value are unaltered, don't need to re-do table:
            const oldColumn = data.getData().getColumn(columnId);
            if (!(oldColumn instanceof EditableColumn))
                throw new InternalException("Non-editable column in original data set");
            // Important to check type first, because if type has changed,
            // default values cannot be compared:
            if (!columnDetails.dataType.equals(oldColumn.getType().getType()) || Utility.compareValues(oldColumn.getDefaultValue(), columnDetails.defaultValue) !== 0)
            {
                // Need to redo whole table to edit the column type/default:
                const length = data.getData().getLength();
                const columns = data.getData().getColumns().map(c =>
                {
                    if (c.getName().equals(columnId))
                    {
                        const newValues: Either<string, Value>[] = [];
                        for (let i = 0; i < length; i++)
                        {
                            let stringVersion: string;
                            let typed = false;
                            try
                            {
                                const old = c.getType().getCollapsed(i);
                                // PORT-NOTE: text is converted as its cell shows it, without quotes
                                stringVersion = c.getType().getType().equals(DataType.TEXT) ? Utility.cast(old, String) : DataTypeUtility.valueToString(old);
                            }
                            catch (e)
                            {
                                if (!(e instanceof InvalidImmediateValueException))
                                    throw e;
                                stringVersion = e.getInvalid();
                                typed = true;
                            }
                            // Now turn String back into the new type:
                            if (columnDetails.dataType.equals(DataType.TEXT))
                            {
                                newValues.push(Either.right(stringVersion));
                                continue;
                            }
                            const text = stringVersion.trim();
                            // As a file's value, or failing that, for text which was typed and not valid,
                            // as typed into a cell (e.g. a time with PM).  Not for a valid value of the old
                            // type: a number read so as text would gain quotes, and couldn't be changed back.
                            // PORT-NOTE: Java only read it as in a file, so such a value stayed invalid
                            const loaded = columnDetails.dataType.loadSingleItem(text);
                            newValues.push(typed ? loaded.either(_ => recogniseValue(columnDetails.dataType, text), _ => loaded) : loaded);
                        }
                        return ColumnUtility.makeImmediateColumn(columnDetails.dataType, c.getName(), newValues, columnDetails.defaultValue);
                    }
                    else
                        return EditableRecordSet.copyColumn(c);
                });
                const newRecordSet = new EditableRecordSet(columns, () => length);
                makeReplacement = () => new ImmediateDataSource(this.tableManager, data.getDetailsForCopy(data.getId()), newRecordSet);
            }
            const renames = new TableAndColumnRenames([[data.getId(), new Pair<TableId | null, Iterable<readonly [ColumnId, ColumnId]>>(data.getId(), [[columnId, columnDetails.columnId]])]]);
            const updateHidden = columnId.equals(columnDetails.columnId) ? null : this.hiddenColumnUpdater(columnId, columnDetails.columnId);
            if (makeReplacement === null)
                this.tableManager.editData(data.getId(), null, renames);
            else
                this.tableManager.editData(data.getId(), makeReplacement, renames);
            updateHidden?.();
            return null;
        }
        catch (e)
        {
            return alertFor("error.saving.column", e);
        }
    }

    public setDisplay(id: string, display: TableDisplayMode, hidden: readonly string[] | null): void
    {
        const table = this.tables.get(id)?.table;
        if (table === undefined)
            return;
        // Java: TableDisplay.setDisplay; the menu's items clear the custom list of hidden columns (or set
        // it, for Custom), and middle-clicking the header keeps it
        const blackList = hidden === null ? this.displays.get(table)?.getSecond() ?? [] : hidden.map(c => new ColumnId(c));
        const newState = Table.Display[display];
        this.displays.set(table, new Pair<Table.Display, readonly ColumnId[]>(newState, blackList));
        table.setShowColumns(newState, blackList);
        this.resized(table);
        this.modified();
    }

    // Java: TableDisplay's column recipes (columnQuickTransform), each a SimpleColumnOperation, which
    // puts the new table to the right of the others
    public recipe(id: string, version: number, column: string, recipe: ColumnRecipe): EngineAlert | null
    {
        const table = this.current(id, version);
        if (table === null)
            return null;
        const tableManager = this.tableManager;
        const c = new ColumnId(column);
        const insertPos = tableManager.getNextInsertPosition(table.getId());
        const details = new Table.InitialLoadDetails(null, null, insertPos, null);
        try
        {
            // Java: columnQuickTransform's new column's name, the first of "Prefix column", "Prefix column 1", ...
            const newId = (suggestedPrefix: string): ColumnId =>
            {
                const stem = IdentifierUtility.fixExpressionIdentifier(suggestedPrefix + " " + c.getRaw(), c.getRaw());
                let nextId = stem;
                for (let i = 1; i <= 1000; i++)
                {
                    if (!table.getData().getColumnIds().some(x => x.equals(new ColumnId(nextId))))
                        break;
                    nextId = IdentifierUtility.identNum(stem, i);
                }
                // If we reach 999, just go with that and let user fix it
                return new ColumnId(nextId);
            };
            const functionLookup = FunctionList.getFunctionLookup(tableManager.getUnitManager());
            let t: Table;
            switch (recipe)
            {
                case "sum":
                    t = new Aggregate(tableManager, details, table.getId(), [new Pair<ColumnId, Expression>(newId("Sum"), new CallExpression(functionLookup, Sum.NAME, IdentExpression.column(c)))], []);
                    break;
                case "average":
                    t = new Aggregate(tableManager, details, table.getId(), [new Pair<ColumnId, Expression>(newId("Average"), new CallExpression(functionLookup, Mean.NAME, IdentExpression.column(c)))], []);
                    break;
                case "frequency":
                    t = new Aggregate(tableManager, details, table.getId(), [new Pair<ColumnId, Expression>(newId("Freq"), IdentExpression.load(TypeState.GROUP_COUNT))], [c]);
                    break;
                case "sort":
                    t = new Sort(tableManager, details, table.getId(), [new Pair(c, Sort.Direction.ASCENDING)]);
                    break;
            }
            tableManager.record(t);
            return null;
        }
        catch (e)
        {
            return alertFor("error.adding.column", e);
        }
    }

    public copyAllValues(id: string, version: number): Promise<{ readonly content: Readonly<Record<string, string>> } | { readonly alert: EngineAlert } | null>
    {
        const table = this.current(id, version);
        if (table === null)
            return Promise.resolve(null);
        return new Promise(resolve =>
        {
            try
            {
                const columns = table.getData().getColumns().map(c => new Pair(c.getName(), c.getType()));
                ClipboardUtils.copyValuesToClipboard(this.tableManager.getUnitManager(), this.tableManager.getTypeManager(), columns,
                    () => new ClipboardUtils.RowRange(0, table.getData().getLength() - 1),
                    content => resolve({ content: Object.fromEntries(content) }),
                    copied => { if (!copied) resolve(null); });
            }
            catch (e)
            {
                resolve({ alert: alertFor("error.copying.values", e) });
            }
        });
    }

    public exporters(): readonly ExporterInfo[]
    {
        return ExporterManager.getInstance().getRegisteredExporters().map(e => ({ name: e.getName(), fileTypes: e.getSupportedFileTypes() }));
    }

    public exportTable(id: string, exporter: number): { readonly data: Uint8Array } | { readonly alert: EngineAlert }
    {
        const table = this.tables.get(id)?.table;
        const e = ExporterManager.getInstance().getRegisteredExporters()[exporter];
        try
        {
            if (table === undefined || e === undefined)
                throw new UserException("No such table or exporter");
            return { data: e.exportData(table) };
        }
        catch (err)
        {
            return { alert: alertFor("error.exporting", err) };
        }
    }

    // A new column's name, type and default value, from the GUI's column dialog
    private newColumn(details: NewColumnDetails): { readonly columnId: ColumnId, readonly dataType: DataType, readonly defaultValue: Value }
    {
        const dataType = TypeExpression.parseTypeExpression(details.type).toDataType(this.tableManager.getTypeManager());
        if (dataType === null)
            throw new UserException("Invalid type: " + details.type);
        const recognised = TableDisplayUtility.recogniser(dataType, true).recogniser.process(ParseProgress.fromStart(details.defaultValue), false).flatMap(s => s.requireEnd());
        const defaultValue = recognised.either<Value>(err => { throw new UserException(err.error.toPlain()); }, success => success.value);
        return { columnId: new ColumnId(details.columnName), dataType, defaultValue };
    }

    public copy(id: string, version: number, firstColumn: number, lastColumnIncl: number, rows: { readonly firstRow: number, readonly lastRowIncl: number } | null): Promise<Readonly<Record<string, string>> | null>
    {
        const table = this.current(id, version);
        if (table === null)
            return Promise.resolve(null);
        const columns = this.shownColumns(table).slice(firstColumn, lastColumnIncl + 1).map(c => new Pair(c.getName(), c.getType()));
        return new Promise(resolve =>
        {
            ClipboardUtils.copyValuesToClipboard(this.tableManager.getUnitManager(), this.tableManager.getTypeManager(), columns,
                () => rows === null ? new ClipboardUtils.RowRange(0, table.getData().getLength() - 1) : new ClipboardUtils.RowRange(rows.firstRow, rows.lastRowIncl),
                content => resolve(Object.fromEntries(content)),
                copied => { if (!copied) resolve(null); });
        });
    }

    public pasteCells(id: string, version: number, column: number, row: number, columnCount: number, rowCount: number, records: string | null, text: string | null, addRows: boolean): PasteCellsResult
    {
        const done = (message: string | null): PasteCellsResult => ({ kind: "done", alert: message === null ? null : { title: "Error", message } });
        const table = this.current(id, version);
        if (table === null)
            return done("The table changed while pasting, so nothing was pasted.");
        if (!(table instanceof ImmediateDataSource))
            return done("Values can only be pasted into a data table.");

        // The values, by row then column; each is either Columnal's (with its type) or text:
        const loaded = ClipboardUtils.loadValuesFromClipboard(this.tableManager.getTypeManager(), records);
        let pasted: PastedValue[][];
        if (loaded !== null)
            pasted = Array.from({ length: Math.max(0, ...loaded.map(c => c.dataValues.length)) }, (_, r) => loaded.map(c => ({ type: c.dataType, value: c.dataValues[r]! })));
        else
        {
            const lines = (text ?? "").split(/\r\n|\r|\n/);
            if (lines[lines.length - 1] === "")
                lines.pop();
            pasted = lines.map(l => l.split("\t"));
        }
        const width = Math.max(0, ...pasted.map(r => r.length));
        if (width === 0)
            return done(null);
        const single = pasted.length === 1 && width === 1;
        const height = single ? rowCount : pasted.length;
        const shown = this.shownColumns(table);
        const columns = shown.slice(column, column + (single ? columnCount : width));
        const length = table.getData().getLength();
        const extraRows = Math.max(0, row + height - length);
        if (extraRows > 0 && !addRows)
            return { kind: "needsRows", rows: extraRows, droppedColumns: width - Math.min(width, columns.length) };

        let alert: EngineAlert | null = null;
        if (extraRows > 0)
            alert = this.appendRows(id, version, extraRows);
        const rowsNow = table.getData().getLength();
        let readOnly = false;
        for (let r = 0; r < height && row + r < rowsNow && alert === null; r++)
        {
            columns.forEach((c, i) =>
            {
                const item = single ? pasted[0]![0]! : pasted[r]![i];
                if (item === undefined)
                    return;
                if (!this.canEdit(id, version, column + i, row + r))
                {
                    readOnly = true;
                    return;
                }
                alert ??= this.store(() => c.getType().setCollapsed(row + r, pastedValue(c, item)));
            });
        }
        this.modified();
        this.resized(table);
        alert ??= this.reRun(table);
        if (alert !== null)
            return { kind: "done", alert };
        if (readOnly)
            return done("Some cells can't be edited, so they were left as they were.");
        const dropped = width - Math.min(width, columns.length);
        return done(dropped === 0 ? null : "The table has no columns for the last " + dropped + " of the pasted columns, so they were left out.");
    }

    public setPosition(id: string, column: number, row: number): void
    {
        const t = this.tables.get(id);
        if (t === undefined)
            return;
        const position = new CellPosition(CellPosition.row(row), CellPosition.col(column));
        if (this.positions.get(t.table)?.equals(position) === true)
            return;
        this.positions.set(t.table, position);
        this.tablesChanged();
        this.modified();
    }

    public canEdit(id: string, version: number, column: number, row: number): boolean
    {
        const table = this.current(id, version);
        const c = table === null ? undefined : this.shownColumns(table)[column];
        if (c === undefined)
            return false;
        try
        {
            const status = c.getEditableStatus();
            return status.editable && (status.checkEditable === null || status.checkEditable(row));
        }
        catch (e)
        {
            // (Java: an InternalException is logged and the edit goes ahead)
            if (!(e instanceof InternalException))
                throw e;
            Log.log(e);
            return true;
        }
    }

    public edit(id: string, version: number, column: number, row: number, text: string): EditResult
    {
        const table = this.current(id, version);
        const c = table === null ? undefined : this.shownColumns(table)[column];
        if (table === null || c === undefined)
            return { kind: "stale" };
        // Java: RecogniserDocument.recognise(true): the value, or the text if it isn't one
        let value: Either<string, Value>;
        try
        {
            value = recogniseValue(c.getType().getType(), text);
        }
        catch (e)
        {
            return { kind: "saved", cell: cellContent(c, column, row), alert: alertFor("error.storing.data", e) };
        }
        let alert = this.store(() => c.getType().setCollapsed(row, value));
        // Java: TableDisplay's onModify, View.modified
        this.modified();
        alert ??= this.reRun(table);
        return { kind: "saved", cell: cellContent(c, column, row), alert };
    }

    public deleteCells(id: string, version: number, firstColumn: number, lastColumnIncl: number, firstRow: number, lastRowIncl: number, shownFirstRow: number, shownLastRowExcl: number): { readonly shownFirst: number, readonly cells: readonly (readonly CellContent[])[], readonly alert: EngineAlert | null } | null
    {
        const table = this.current(id, version);
        if (table === null)
            return null;
        const columns = this.shownColumns(table).slice(firstColumn, lastColumnIncl + 1);
        let alert: EngineAlert | null = null;
        for (const c of columns)
        {
            // (Java: the cells' documents; a read-only one ignores it)
            if (!c.getEditableStatus().editable)
                continue;
            const defaultValue = c.getDefaultValue();
            if (defaultValue === null)
                continue;
            for (let row = firstRow; row <= lastRowIncl; row++)
                alert ??= this.store(() => c.getType().setCollapsed(row, Either.right(defaultValue)));
        }
        this.modified();
        alert ??= this.reRun(table);
        const shownFirst = Math.max(firstRow, shownFirstRow);
        const cells: CellContent[][] = [];
        for (let row = shownFirst; row <= Math.min(lastRowIncl, shownLastRowExcl - 1); row++)
            cells.push(columns.map((c, i) => cellContent(c, firstColumn + i, row)));
        return { shownFirst, cells, alert };
    }

    // Java: the Saver's FXUtility.alertOnError_ (a SilentCancelEditException just leaves the old value)
    private store(set: () => void): EngineAlert | null
    {
        try
        {
            set();
            return null;
        }
        catch (e)
        {
            if (e instanceof Transformation.SilentCancelEditException)
                return null;
            return alertFor("error.storing.data", e);
        }
    }

    // Java: TableDisplay's onModify, which re-runs the tables that depend on the table (and marks the
    // file as modified, which the callers do)
    private reRun(table: Table): EngineAlert | null
    {
        try
        {
            this.tableManager.reRun(table);
            return null;
        }
        catch (e)
        {
            return alertFor("error.updating.dependent.transformations", e);
        }
    }

    public length(id: string, version: number): Promise<number | null>
    {
        return new Promise((resolve, reject) =>
        {
            this.lengthQueue.push({ id, version, resolve, reject });
            this.scheduleQueued();
        });
    }

    private lengthNow(id: string, version: number): number | null
    {
        const table = this.current(id, version);
        if (table === null)
            return null;
        try
        {
            return table.getData().getLength();
        }
        catch (e)
        {
            // Java: TableDisplay's "Determining row count", in watchForError_: the error is shown on the
            // table (its rows stay as found before it; here none)
            if (!(e instanceof UserException || e instanceof InternalException))
                throw e;
            if (!this.rowErrors.has(table))
            {
                this.rowErrors.set(table, e);
                this.tablesChanged();
            }
            return 0;
        }
    }

    public rows(id: string, version: number, firstRow: number, lastRowExcl: number): Promise<readonly (readonly CellContent[])[] | null>
    {
        return new Promise(resolve =>
        {
            this.rowsQueue.push({ id, version, firstRow, lastRowExcl, resolve });
            this.scheduleQueued();
        });
    }

    public tasks(): readonly TaskInfo[]
    {
        // (Java ran R within the task that made the R transformation, such as "Re-evaluating <table>")
        return [...this.rRunningFor.map(id => ({ name: "Running R for " + id, priority: Workers.Priority[Workers.Priority.FETCH] })),
            ...Workers.getTaskList().map(w => ({ name: w.taskName, priority: Workers.Priority[w.priority] }))];
    }

    // Java: HeadedDisplay's "Re-evaluate" (getReevaluateOperation), on the worker thread as "Re-evaluating
    // <table>" (FETCH), alerting "Error evaluating R" on an error
    public reevaluate(id: string, version: number): EngineAlert | null
    {
        const reRun = this.current(id, version)?.getReevaluateOperation() ?? null;
        if (reRun === null)
            return null;
        try
        {
            reRun();
            return null;
        }
        catch (e)
        {
            return alertFor("error.evaluating.r", e);
        }
    }

    // Arranges for R to run for the R transformations waiting for it (see RExecution), once the current
    // operation has made all its tables.
    private scheduleR(): void
    {
        if (this.rRun !== null)
            return; // It goes on while there is more waiting
        this.rRun = this.runR().catch(e => Log.log(e)).finally(() =>
        {
            this.rRun = null;
            this.rRunningFor = [];
        });
    }

    // Runs the requests waiting (and waits for any run already going, which may be running ours), then
    // re-evaluates the R transformations waiting for R, which take their results.  Re-evaluating
    // re-runs the tables that depend on them, which may be R transformations asking for R in turn.
    private async runR(): Promise<void>
    {
        await new Promise(resolve => setTimeout(resolve, 0));
        do
        {
            this.rRunningFor = this.waitingForR().map(t => t.getId().getRaw());
            await RExecution.runWaiting();
            this.rRunningFor = [];
            for (const t of this.waitingForR())
            {
                // (Re-evaluating one re-runs those that depend on it, so check it's still there)
                if (this.tables.get(t.getId().getRaw())?.table !== t)
                    continue;
                try
                {
                    t.getReevaluateOperation()?.();
                }
                catch (e)
                {
                    this.sendEvent({ kind: "alert", alert: alertFor("error.evaluating.r", e) });
                }
            }
        }
        while (RExecution.hasWaiting());
    }

    private waitingForR(): RTransformation[]
    {
        return [...this.tables.values()].map(t => t.table).filter(t => t instanceof RTransformation && t.isWaitingForR()) as RTransformation[];
    }

    /** For tests: resolves once no R is running or waiting to run for this engine. */
    public async _test_whenRDone(): Promise<void>
    {
        while (this.rRun !== null)
            await this.rRun;
    }

    public async idle(): Promise<void>
    {
        // The requests before this one that are still being answered (an async method's answer can come
        // after a later request's):
        await Promise.allSettled([...this.answering]);
        // The engine's work (Workers) runs in timer tasks, as do Platform.runLater callbacks and rows
        // requests, so wait until a timer task finds nothing waiting:
        return new Promise(resolve =>
        {
            const check = (): void =>
            {
                if (Workers.getTaskList().length === 0 && this.rowsQueue.length === 0 && this.lengthQueue.length === 0 && !this.queueScheduled && !this.tablesEventScheduled && !this.modifiedEventScheduled)
                    resolve();
                else
                    setTimeout(check, 1);
            };
            setTimeout(check, 0);
        });
    }

    private addTable(table: Table): void
    {
        this.tables.set(table.getId().getRaw(), { table, version: this.nextVersion++ });
        if (table instanceof RTransformation && table.isWaitingForR())
            this.scheduleR();
        if (table instanceof ImmediateDataSource)
        {
            // Java: TableDisplay, the record set's listener: a change re-runs the tables that depend on
            // it (onModify), and rows or columns added or removed change the table's size
            const onModify = (): void =>
            {
                const alert = this.reRun(table);
                if (alert !== null)
                    this.sendEvent({ kind: "alert", alert });
                this.modified();
            };
            table.getData().setListener({
                modifiedDataItems: onModify,
                removedAddedRows: () =>
                {
                    this.resized(table);
                    onModify();
                },
                addedColumn: () => this.resized(table),
                removedColumn: () => this.resized(table),
            });
        }
        // Java: TableHat's listener, which remade a manual edit's hat when it was modified
        if (table instanceof ManualEdit)
            table.addModificationListener(() => this.tablesChanged());
        table.setDisplay({
            loadPosition: (position, display) =>
            {
                // Column 0 holds the row labels of the tables in column 1, and tables can't be dragged there or
                // to row 0, but a saved file may have them there:
                this.positions.set(table, new CellPosition(CellPosition.row(Math.max(1, position.rowIndex)), CellPosition.col(Math.max(1, position.columnIndex))));
                this.displays.set(table, display);
            },
            getMostRecentPosition: () => this.position(table),
            getBottomRightIncl: () => this.bottomRight(table),
            // (The GUI asks; the edit itself is cancelled, as in Java)
            promptForTransformationEdit: (index, column, value) =>
            {
                const prompt = this.nextPrompt++;
                this.transformationEditPrompts.set(prompt, { table, index, column, value });
                this.sendEvent({ kind: "transformationEditPrompt", prompt });
            },
            getTable: () => table,
        });
        this.tablesChanged();
    }

    // The table's size or columns changed: it has a new version, for the GUI to fetch it again
    private resized(table: Table): void
    {
        const id = table.getId().getRaw();
        if (this.tables.get(id)?.table === table)
        {
            this.tables.set(id, { table, version: this.nextVersion++ });
            this.tablesChanged();
        }
    }

    /**
     * Java: TableDisplay.recalculateBottomRightIncl, as the GUI's GridTableDisplay works it out, for
     * TableManager.getNextInsertPosition: the columns shown, with any column of add-column arrows (and a
     * Check's result below its name).  Of the rows, only the header's are counted: the length isn't
     * worked out for this, and getNextInsertPosition only uses the column.
     */
    private bottomRight(table: Table): CellPosition
    {
        const position = this.position(table);
        if (table instanceof Check)
            return position.offsetByRowCols(1, 0);
        if (this.displays.get(table)?.getFirst() === Table.Display.COLLAPSED)
            return position;
        let columns: number;
        try
        {
            columns = this.shownColumns(table).length;
        }
        catch (e)
        {
            if (!(e instanceof UserException || e instanceof InternalException))
                throw e;
            return position;
        }
        if (columns === 0)
            return position;
        // (As TableInfo.canAddColumn: the tables whose columns can be added to)
        const addColumnArrows = table instanceof ImmediateDataSource || table instanceof Calculate || table instanceof Aggregate;
        return position.offsetByRowCols(2, columns + (addColumnArrows ? 1 : 0) - 1);
    }

    private position(table: Table): CellPosition
    {
        // (Until the GUI places it; GridArea's position starts at the origin)
        return this.positions.get(table) ?? CellPosition.ORIGIN;
    }

    private current(id: string, version: number): Table | null
    {
        const t = this.tables.get(id);
        return t !== undefined && t.version === version ? t.table : null;
    }

    // Tables change several at a time (loading, re-running), so the event is sent once they're done:
    private tablesChanged(): void
    {
        if (this.tablesEventScheduled)
            return;
        this.tablesEventScheduled = true;
        setTimeout(() =>
        {
            this.tablesEventScheduled = false;
            const tables = this.tableInfos();
            const comments = [...this.comments].map(([c, id]) => ({
                id,
                column: c.getPosition().columnIndex,
                row: c.getPosition().rowIndex,
                bottomColumn: c.getBottomRight().columnIndex,
                bottomRow: c.getBottomRight().rowIndex,
                content: c.getContent(),
            }));
            this.sendEvent({ kind: "tables", tables, comments });
        }, 0);
    }

    public tableList(): readonly TableInfo[]
    {
        return this.tableInfos();
    }

    private tableInfos(): TableInfo[]
    {
        return [...this.tables.values()].map(t => this.tableInfo(t.table, t.version));
    }

    // Several changes come together (loading, re-running), so the event is sent once they're done:
    private modified(): void
    {
        if (this.modifiedEventScheduled)
            return;
        this.modifiedEventScheduled = true;
        setTimeout(() =>
        {
            this.modifiedEventScheduled = false;
            this.sendEvent({ kind: "modified" });
        }, 0);
    }

    private sendEvent(event: EngineEvent): void
    {
        this.post({ kind: "event", event });
    }

    // Java: TableDisplay's displayColumns (TableDisplayUtility.makeStableViewColumns), the columns shown
    private shownColumns(table: Table): readonly Column[]
    {
        const display = this.displays.get(table) ?? new Pair<Table.Display, readonly ColumnId[]>(Table.Display.ALL, []);
        const selection = display.mapSecond(blackList => (c: ColumnId) => !blackList.some(b => b.equals(c)));
        return table.getData().getColumns().filter(c => c.shouldShow(selection));
    }

    private tableInfo(table: Table, version: number): TableInfo
    {
        let columnNames: string[] = [];
        let columnTypes: string[] = [];
        let columnEditable: boolean[] = [];
        let columnNumber: boolean[] = [];
        let columnStyles: (readonly string[])[] = [];
        let columnDeletable: boolean[] = [];
        let columnHeaderClasses: (readonly string[])[] = [];
        let columnAfter: (string | null)[] = [];
        let someAltered = false;
        let error: string | null = null;
        let errorFixable = false;
        const operations = table.getOperations();
        try
        {
            const columns = this.shownColumns(table);
            columnNames = columns.map(c => c.getName().getRaw());
            columnTypes = columns.map(c => typeText(c));
            columnEditable = columns.map(c => c.getEditableStatus().editable);
            columnNumber = columns.map(c => isNumberType(c.getType().getType()));
            columnStyles = columns.map(c => TableDisplayUtility.stfStylesFor(c.getType().getType()));
            columnDeletable = columns.map(c => operations.deleteColumn(c.getName()) !== null);
            columnHeaderClasses = columns.map(c => c.getAlteredState() === Column.AlteredState.OVERWRITTEN ? ["column-title-overwritten"] : []);
            const all = table.getData().getColumns();
            columnAfter = columns.map(c =>
            {
                const index = all.indexOf(c);
                return index + 1 < all.length ? all[index + 1]!.getName().getRaw() : null;
            });
            // Java: headerMiddleClicked's count of altered columns
            const altered = all.filter(c => c.getAlteredState() !== Column.AlteredState.UNALTERED).length;
            someAltered = altered !== 0 && altered !== all.length;
        }
        catch (e)
        {
            error = toEngineError(e).message;
            errorFixable = e instanceof ExpressionErrorException;
        }
        if (error === null && this.rowErrors.has(table))
        {
            const e = this.rowErrors.get(table);
            error = toEngineError(e).message;
            errorFixable = e instanceof ExpressionErrorException;
        }
        const position = this.positions.get(table);
        return {
            id: table.getId().getRaw(),
            version,
            kind: table instanceof DataSource ? "data" : "transformation",
            column: position?.columnIndex ?? 0,
            row: position?.rowIndex ?? 0,
            columnNames,
            columnTypes,
            columnEditable,
            columnNumber,
            columnStyles,
            canAppendRows: error === null && operations.appendRows !== null,
            canAddColumn: error === null && (table instanceof ImmediateDataSource || table instanceof Calculate || table instanceof Aggregate),
            error,
            errorFixable,
            rRunning: table instanceof RTransformation && table.isWaitingForR(),
            canReevaluate: table.getReevaluateOperation() !== null,
            display: Table.Display[this.displays.get(table)?.getFirst() ?? Table.Display.ALL] as TableDisplayMode,
            hiddenColumns: (this.displays.get(table)?.getSecond() ?? []).map(c => c.getRaw()),
            someAltered,
            canRename: operations.renameTable !== null,
            canInsertRows: error === null && operations.insertRows !== null,
            canDeleteRows: error === null && operations.deleteRows !== null,
            columnDeletable,
            // (Java: any of a Calculate's columns, TransformationEdits.editColumn_Calc; an Aggregate's
            // calculated columns, not those it splits by, editColumn_Agg)
            columnHeaderEditable: columnNames.map(c => table instanceof ImmediateDataSource || table instanceof Calculate
                || (table instanceof Aggregate && table.getColumnExpressions().some(p => p.getFirst().getRaw() === c))),
            columnHeaderClasses,
            columnAfter,
            hat: table instanceof VisitableTransformation ? TableHat.content(this.tableManager, table) : null,
            calculate: table instanceof Calculate ? { src: table.getSrcTableId().getRaw() } : null,
            aggregate: table instanceof Aggregate ? { src: table.getSrcTableId().getRaw() } : null,
            check: table instanceof Check ? this.checkResult(table) : null,
            columnExplainable: columnNames.map(c => table instanceof Calculate ? table.getCalculatedColumns().has(new ColumnId(c))
                : table instanceof Aggregate ? table.getColumnExpressions().some(p => p.getFirst().getRaw() === c)
                    : table instanceof Filter),
        };
    }

    // Java: CheckDisplay's loading of the result (and CheckSummaryLabel's), worked out once per Check
    // (a change makes a new one)
    private readonly checkResults = new WeakMap<Check, CheckResultInfo>();
    private checkResult(check: Check): CheckResultInfo
    {
        const existing = this.checkResults.get(check);
        if (existing !== undefined)
            return existing;
        let result: CheckResultInfo;
        try
        {
            const pass = check.getResult();
            result = { text: pass ? "OK" : "Fail", passed: pass, failing: !pass, explainable: !pass && check.getExplanation() !== null };
        }
        catch (e)
        {
            if (!(e instanceof UserException || e instanceof InternalException))
                throw e;
            if (check.getExplanation() !== null)
                result = { text: "Error", passed: null, failing: true, explainable: true };
            else
            {
                Log.log(e);
                result = { text: "ERR:" + e.getLocalizedMessage(), passed: null, failing: false, explainable: false };
            }
        }
        this.checkResults.set(check, result);
        return result;
    }

    private scheduleQueued(): void
    {
        if (this.queueScheduled)
            return;
        this.queueScheduled = true;
        setTimeout(() => this.runQueued(), 0);
    }

    // (Not in Java, which worked out each table's length and rows on its worker thread, in the order asked)
    // The rows waiting, then one length, then (in another timer task, so that requests that have come
    // meanwhile are seen) the same again.  A length may take a while (it works out which rows a Filter or
    // a Join has), and the grid asks for every table's length but only for the rows in view: those rows
    // come before the lengths of tables out of view (Phase 13 step 4).
    private runQueued(): void
    {
        this.queueScheduled = false;
        try
        {
            if (this.rowsQueue.length > 0)
                this.runRowsRequests();
            const length = this.lengthQueue.shift();
            if (length !== undefined)
            {
                try
                {
                    length.resolve(this.lengthNow(length.id, length.version));
                }
                catch (e)
                {
                    // (As the request's answer, as when length was answered at once)
                    length.reject(e);
                }
            }
        }
        finally
        {
            if (this.rowsQueue.length > 0 || this.lengthQueue.length > 0)
                this.scheduleQueued();
        }
    }

    private runRowsRequests(): void
    {
        const queue = this.rowsQueue;
        this.rowsQueue = [];
        const counts = new Map<string, number>();
        // Newest first:
        for (let i = queue.length - 1; i >= 0; i--)
        {
            const r = queue[i]!;
            const n = counts.get(r.id) ?? 0;
            counts.set(r.id, n + 1);
            const table = this.current(r.id, r.version);
            if (table === null || n >= MAX_ROWS_REQUESTS_PER_TABLE)
            {
                r.resolve(null);
                continue;
            }
            const columns = this.shownColumns(table);
            const cells: CellContent[][] = [];
            for (let row = r.firstRow; row < r.lastRowExcl; row++)
                cells.push(columns.map((c, i) => cellContent(c, i, row)));
            r.resolve(cells);
        }
    }
}

// An expression for the GUI, saved as in a file (which the GUI loads, and saves for its editor)
function saveExpression(expression: Expression): string
{
    return expression.save(Expression.SaveDestination.TO_FILE, BracketedStatus.DONT_NEED_BRACKETS, TableAndColumnRenames.EMPTY);
}

function renameOnEdit(rename: RenameOnEditKind, suggested: TableId): RenameOnEdit
{
    return rename === "UNNEEDED" ? RenameOnEdit.UNNEEDED : rename === "IF_OLD_AUTO" ? RenameOnEdit.ifOldAuto(suggested) : RenameOnEdit.renameToSuggested(suggested);
}

function checkTypeOf(name: CheckTypeName): Check.CheckType
{
    const checkType = Check.CheckType.values().find(c => c.name() === name);
    if (checkType === undefined)
        throw new InternalException("Unknown check type " + name);
    return checkType;
}

function typeText(column: Column): string
{
    try
    {
        return column.getType().getType().toString();
    }
    catch (e)
    {
        return toEngineError(e).message;
    }
}

// A stand-in for showing a cell, until Phase 8 brings Java's display rules (e.g. NumberColumnFormatter).
// Java: TableDisplayUtility.valueAndComponent gives number columns a NumberColumnFormatter
function isNumberType(type: DataType): boolean
{
    return type.apply<boolean>({
        number: () => true,
        text: () => false,
        date: () => false,
        bool: () => false,
        tagged: () => false,
        record: () => false,
        array: () => false,
    });
}

/** Java: EditorKitCache.ValueLoader.run, and the error position the cell's RecogniserDocument finds. */
function cellContent(column: Column, _columnIndex: number, row: number): CellContent
{
    // PORT-NOTE: a Text column's cell is given the text itself (see recogniseValue)
    let plain: { plain?: true } = {};
    try
    {
        if (column.getType().getType().equals(DataType.TEXT))
        {
            plain = { plain: true };
            return { kind: "value", text: Utility.cast(column.getType().getCollapsed(row), String), ...plain };
        }
        return { kind: "value", text: DataTypeUtility.valueToString(column.getType().getCollapsed(row)) };
    }
    catch (e)
    {
        if (e instanceof InvalidImmediateValueException)
        {
            // (An invalid text, stored before text was taken literally, or from a file, may look like any
            // other, so it is always marked, until it is edited)
            const position = errorPosition(column, e.getInvalid());
            return { kind: "invalid", text: e.getInvalid(), errorPosition: plain.plain === true ? position ?? 0 : position, ...plain };
        }
        if (e instanceof InternalException)
            Log.log(e);
        if (e instanceof UserException || e instanceof InternalException)
        {
            const msg = e.getLocalizedMessage();
            return { kind: "error", text: msg === null ? TranslationUtility.getString("loading.error.nodetail") : TranslationUtility.getString("loading.error.detail", msg) };
        }
        throw e;
    }
}

// Where the column's recogniser finds an error in the text (Java: RecogniserDocument.recognise):
function errorPosition(column: Column, text: string): number | null
{
    try
    {
        const result = TableDisplayUtility.recogniser(column.getType().getType(), true).recogniser.process(ParseProgress.fromStart(text), false).flatMap(s => s.requireEnd());
        return result.either(err => err.errorPosition, () => null);
    }
    catch (e)
    {
        if (!(e instanceof InternalException || e instanceof UserException))
            throw e;
        return null;
    }
}

// Java: FXUtility.alertOnError_, which shows UserExceptions and InternalExceptions
function alertFor(titleKey: string, e: unknown, ...titleValues: string[]): EngineAlert
{
    if (!(e instanceof UserException || e instanceof InternalException))
        throw e;
    if (e instanceof InternalException)
        Log.log(e);
    return { title: TranslationUtility.getString(titleKey, ...titleValues), message: e.getLocalizedMessage() ?? "Unknown error" };
}

function toEngineError(e: unknown): EngineError
{
    if (e instanceof Error)
        return { name: e.name, message: e.message, stack: e.stack ?? null };
    return { name: "Error", message: String(e), stack: null };
}

let exportersRegistered = false;

// Java: Main's registering of the exporters (once, as the manager is shared)
function registerExporters(): void
{
    if (exportersRegistered)
        return;
    exportersRegistered = true;
    ExporterManager.getInstance().registerExporter(new CSVExporter());
    ExporterManager.getInstance().registerExporter(new HTMLExporter());
    ExporterManager.getInstance().registerExporter(new ExcelExporter());
    ExporterManager.getInstance().registerExporter(new RExporter());
}
