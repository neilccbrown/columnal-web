// The messages between the GUI and the engine (PLAN.md §6: the engine runs in a Web Worker, which
// owns the TableManager).  The GUI makes requests (EngineApi's methods), each answered by one reply,
// and the engine sends events when things change.  Everything sent must survive structuredClone:
// plain data only, never engine objects.

/** A table, as the GUI sees it. */
export interface TableInfo
{
    readonly id: string;
    // Increases each time the table is replaced (when it, or a table it depends on, is re-run).
    // Requests about a table name the version they are about, and get no answer for an old one.
    readonly version: number;
    readonly kind: "data" | "transformation";
    // Top-left position on the grid:
    readonly column: number;
    readonly row: number;
    readonly columnNames: readonly string[];
    readonly columnTypes: readonly string[];
    // Whether each column's cells can be edited (Java: Column.getEditableStatus().editable):
    readonly columnEditable: readonly boolean[];
    // Whether rows can be added at the end (Java: TableOperations.appendRows), and columns at the right
    // (Java: TableDisplay.addColumnOperation, for now only for data tables):
    readonly canAppendRows: boolean;
    readonly canAddColumn: boolean;
    // Whether each column holds numbers (which the GUI lays out with NumberColumnFormatter):
    readonly columnNumber: readonly boolean[];
    // Each column's cell style classes (Java: TableDisplayUtility.stfStylesFor):
    readonly columnStyles: readonly (readonly string[])[];
    // The error if the table's columns can't be found (e.g. a transformation that failed):
    readonly error: string | null;
    // Whether the error is in an expression's types (a Filter's), which "Edit expression" fixes (Java:
    // ExpressionErrorException, TableDisplay.fixExpressionLink):
    readonly errorFixable: boolean;
    // Whether the table is an R transformation waiting for R to give its result (its error says so):
    readonly rRunning: boolean;
    // Whether the table can be re-evaluated (Java: Table.getReevaluateOperation, an R transformation's),
    // which its name row offers:
    readonly canReevaluate: boolean;
    // Which columns are shown (Java: Table.getShowColumns; the column lists above are of those shown):
    readonly display: TableDisplayMode;
    // The columns a CUSTOM display hides (Java: the display's list, kept while another display shows):
    readonly hiddenColumns: readonly string[];
    // Whether some, but not all, of the columns are altered (Java: headerMiddleClicked only cycles to
    // ALTERED then):
    readonly someAltered: boolean;
    // Whether the table can be renamed (Java: TableOperations.renameTable), and rows inserted and
    // deleted (insertRows, deleteRows):
    readonly canRename: boolean;
    readonly canInsertRows: boolean;
    readonly canDeleteRows: boolean;
    // Whether each column can be deleted (Java: TableOperations.deleteColumn):
    readonly columnDeletable: readonly boolean[];
    // Whether clicking each column's name or type edits it (Java: ColumnHeaderOps.getPrimaryEditOperation;
    // for now only data tables' columns):
    readonly columnHeaderEditable: readonly boolean[];
    // Each column header's extra style classes (Java: column-title-overwritten):
    readonly columnHeaderClasses: readonly (readonly string[])[];
    // The column after each, among all the table's columns (Java: the "Add column after" item), or null:
    readonly columnAfter: readonly (string | null)[];
    // A transformation's "hat", which describes it (Java: TableHat), or null for a data table:
    readonly hat: TableHatInfo | null;
    // For a Calculate, its source table (its columns are edited with the expression dialog), else null:
    readonly calculate: { readonly src: string } | null;
    // For an Aggregate, its source table (its columns are edited with the expression dialog, with its
    // split), else null:
    readonly aggregate: { readonly src: string } | null;
    // For a Check, its result as its display shows it (Java: CheckDisplay's result cell: "OK", "Fail",
    // "Error", or "ERR:" and the message), whether it passed (null for an error), and whether its title
    // shows it failing (Java: the check-failing pseudoclass); else null:
    readonly check: CheckResultInfo | null;
    // Whether each column's cells have "Why?" (Java: TableDisplay.getMenuItems: a Calculate's calculated
    // columns, an Aggregate's calculated columns, and all of a Filter's):
    readonly columnExplainable: readonly boolean[];
}

/** A Check's result (TableInfo.check). */
export interface CheckResultInfo
{
    readonly text: string;
    readonly passed: boolean | null;
    readonly failing: boolean;
    // Whether clicking the result shows why (Java: CheckDisplay's failExplanationProperty, set when it
    // failed, or for an error, with an explanation):
    readonly explainable: boolean;
}

/** An importer, as the importer lists show it (Java: its getName and getSupportedFileTypes). */
export interface ImporterInfo
{
    readonly name: string;
    readonly fileTypes: readonly string[];
}

/**
 * A choice in the import dialog (Java: a row of the import's getGUI): a choice of value (Java:
 * ImporterGUI.makeGUI: a label when there is only one option or none, else a combo box, with
 * "Other..." last if a value can be typed in), or a check box; with its label's key and help.
 */
export type ImportChoiceInfo =
    | { readonly kind: "label", readonly labelKey: string, readonly helpId: string, readonly text: string }
    | { readonly kind: "combo", readonly labelKey: string, readonly helpId: string, readonly items: readonly string[], readonly other: boolean, readonly selected: number, readonly otherText: string, readonly newData: boolean }
    | { readonly kind: "check", readonly labelKey: string, readonly helpId: string, readonly checked: boolean };

/** A change to an import choice: the combo box's item (the last for "Other...", with the text typed), or the check box. */
export type ImportChoiceChange = { readonly selected: number, readonly otherText: string } | { readonly checked: boolean };

/** Java: GuessFormat.TrimChoice: how many rows and columns of the source are left out at each side. */
export interface ImportTrim
{
    readonly top: number;
    readonly bottom: number;
    readonly left: number;
    readonly right: number;
}

/**
 * The import dialog's source or preview: none (no source format), an error (Java logged it and
 * showed no columns), or the table: its columns (a source's names, a preview's names and types), its
 * cells, and for a source, the trim guessed.
 */
export type ImportPreview =
    | { readonly kind: "none" }
    | { readonly kind: "error" }
    | { readonly kind: "table", readonly columns: readonly { readonly name: string, readonly type: string | null }[], readonly rows: readonly (readonly CellContent[])[], readonly trim: ImportTrim | null };

/**
 * A dialog the importers ask for (Java: shown with showAndWait; ImporterDialogs): picking an HTML file's
 * table (the page parses the file, as the engine's Web Worker has no DOM), some of an R file's tables,
 * or the importer for a file whose extension none handles.
 */
export type ImportDialogRequest =
    | { readonly kind: "pickHTMLTable", readonly fileName: string, readonly bytes: Uint8Array, readonly source: string }
    | { readonly kind: "pickRTables", readonly tables: readonly string[] }
    | { readonly kind: "pickImporter", readonly fileName: string, readonly guess: number | null };

/**
 * What explanation to show (Java: ExplanationDisplay's explanation): a Check's, or a transformation's cell's
 * (Java: TableDisplay.getMenuItems' "Why?").
 */
export type ExplanationTarget =
    | { readonly kind: "check" }
    | { readonly kind: "cell", readonly column: string, readonly row: number };

/**
 * An explanation's text (Java: ExplanationDisplay.makeCell's StyledString): its lines, the last first
 * (Java joined them with "\n⬑ "), each its parts; and the expressions parts can highlight.
 */
export interface ExplanationInfo
{
    readonly lines: readonly (readonly ExplanationSegment[])[];
    readonly highlights: readonly ExplanationHighlight[];
}

/**
 * A part of an explanation's line: its text and style classes, the location it links to (Java:
 * hyperlinkLocation's Clickable), the innermost expression it shows (an index into highlights), and, if
 * its text is a shortened value, the value in full.
 */
export interface ExplanationSegment
{
    readonly text: string;
    readonly classes: readonly string[];
    // CSS of the styles which have no class, such as a string literal's monospace font
    readonly style: Readonly<Record<string, string>>;
    readonly link: { readonly table: string, readonly column: string | null, readonly row: number | null } | null;
    readonly highlight: number | null;
    readonly full: string | null;
}

/**
 * An expression shown in an explanation (Java: ExplanationDisplay.HighlightExpression): which expression
 * it is (the same number for equal expressions), whether it is explained directly, and the expressions
 * shown inside it and around it (nearest first), as indexes into highlights.
 */
export interface ExplanationHighlight
{
    readonly expression: number;
    readonly explainedDirectly: boolean;
    readonly inner: readonly number[];
    readonly parents: readonly number[];
}

/**
 * The transformations the GUI can make (Java: PickTransformationDialog's, as each is built): the first
 * six of a source table ("edit" is a Manual Edit); Join and Concatenate are made empty, of no table.
 */
export type TransformationKind = "calculate" | "aggregate" | "filter" | "sort" | "hideColumns" | "edit" | "join" | "concatenate" | "runr";

/** Java: Sort.Direction, by its name. */
export type SortDirectionName = "ASCENDING" | "DESCENDING";

/** A Check's type (Java: Check.CheckType, by its name). */
export type CheckTypeName = "ALL_ROWS" | "ANY_ROW" | "NO_ROWS" | "STANDALONE";

/**
 * A transformation's details for its dialog: a Filter's or Check's source table and expression (saved as
 * in a file), and a Check's type; a Sort's source and columns; a Join's tables, whether it keeps the
 * primary's rows with no match, and the columns it matches; a Concatenate's tables, and whether it has
 * the source column; the columns a Hide columns hides; an Aggregate's source, the columns it splits by,
 * and its columns with their expressions; a Manual Edit's source, the column identifying its rows (null
 * for the row number), its own columns and the source's, and its entries.
 */
export type TransformationDetails =
    | { readonly kind: "filter", readonly src: string, readonly expression: string }
    | { readonly kind: "check", readonly src: string, readonly expression: string, readonly checkType: CheckTypeName }
    | { readonly kind: "sort", readonly src: string, readonly sortBy: readonly (readonly [string, SortDirectionName])[] }
    | { readonly kind: "join", readonly primary: string, readonly secondary: string, readonly leftJoin: boolean, readonly columns: readonly (readonly [string, string])[] }
    | { readonly kind: "concatenate", readonly tables: readonly string[], readonly includeMarkerColumn: boolean }
    | { readonly kind: "hideColumns", readonly src: string, readonly hidden: readonly string[] }
    | { readonly kind: "aggregate", readonly src: string, readonly splitBy: readonly string[], readonly columns: readonly (readonly [string, string])[] }
    | { readonly kind: "manualEdit", readonly src: string, readonly identifier: string | null, readonly columns: readonly string[], readonly srcColumns: readonly string[], readonly entries: readonly ManualEditEntryInfo[] }
    | { readonly kind: "runr", readonly tables: readonly string[], readonly packages: readonly string[], readonly expression: string };

/**
 * One of a Manual Edit's entries (Java: ManualEditEntriesDialog.Entry), as its dialog shows it: the key
 * (a value of the identifying column, or a row number), the column, and the value (or an invalid
 * value's text); or the error if it can't be shown.
 */
export type ManualEditEntryInfo = { readonly key: string, readonly column: string, readonly value: string } | { readonly error: string };

/**
 * A type a column could be transformed into (Java: PickTypeTransformDialog.TypeTransform): the type as
 * shown, and the expression which does it (saved as in a file), or for unwrapping an Optional, its
 * inner type (saved as in a file; the GUI asks for the value to use for None).
 */
export interface TypeTransformInfo
{
    readonly destType: string;
    readonly expression: string | null;
    readonly unwrap: string | null;
}

/** How an edit renames the table it changes (Java: RenameOnEdit). */
export type RenameOnEditKind = "UNNEEDED" | "IF_OLD_AUTO" | "TO_SUGGESTED";

/** Which of a table's columns are shown (Java: Table.Display). */
export type PasteCellsResult =
    { readonly kind: "needsRows", readonly rows: number, readonly droppedColumns: number }
    | { readonly kind: "done", readonly alert: EngineAlert | null };

export type TableDisplayMode = "COLLAPSED" | "ALL" | "ALTERED" | "CUSTOM";

/**
 * The text of a transformation's hat (Java: TableHat's StyledString): its parts, with their style
 * classes, and what a clickable part does.  Collapsed, it shows just the transformation's kind.
 */
export interface TableHatInfo
{
    readonly content: readonly HatSegment[];
    readonly collapsed: string;
}

export interface HatSegment
{
    readonly text: string;
    readonly classes: readonly string[];
    readonly link: HatLink | null;
}

/**
 * A clickable part of a hat: the source table (its id, and whether it no longer exists), or another part
 * that edits the transformation (which part; for a Calculate's column, which column; and for a
 * Concatenate's tables, which tables, highlighted while the part is hovered).
 */
export type HatLink =
    | { readonly kind: "source", readonly tableId: string, readonly broken: boolean }
    | { readonly kind: "edit", readonly tooltipKey: string | null, readonly part: HatEditPart, readonly column: string | null, readonly tables: readonly string[] };

/** Which part of a transformation a hat's edit link edits (Java: each part's Clickable in TableHat). */
export type HatEditPart = "expression" | "calculateColumn" | "aggregateColumn" | "sortBy" | "splitBy" | "concatenateTables" | "concatenateToggle" | "hideColumns" | "manualEditEntries" | "manualEditIdentifier" | "join" | "r";

/** A way to make a transformation from a column (Java: TableDisplay's column recipes). */
export type ColumnRecipe = "sum" | "average" | "frequency" | "sort";

/** A task waiting or running in the engine (Java: Workers.WorkInfo, as TaskManagerWindow shows it). */
export interface TaskInfo
{
    readonly name: string;
    // The priority's name (Java: Workers.Priority's toString), e.g. "FETCH"
    readonly priority: string;
}

/** An exporter, as the export dialog lists it (Java: Exporter.getName and getSupportedFileTypes). */
export interface ExporterInfo
{
    readonly name: string;
    readonly fileTypes: readonly string[];
}

/**
 * A cell's content (Java: what EditorKitCache's ValueLoader gets): the value as text (Java:
 * DataTypeUtility.valueToString); or the text of an invalid value (one that was typed and stored as
 * text), with where its recogniser finds the error; or, when the value can't be worked out, the error
 * ("ERR: ...").  plain: the column's type is Text, so text is the value itself, without quotes or
 * escapes.
 */
export type CellContent =
    | { readonly kind: "value", readonly text: string, readonly plain?: true }
    | { readonly kind: "invalid", readonly text: string, readonly errorPosition: number | null, readonly plain?: true }
    | { readonly kind: "error", readonly text: string };

/** An error to show the user in an alert (Java: FXUtility.showError: the title, and the message). */
export interface EngineAlert
{
    readonly title: string;
    readonly message: string;
}

/**
 * What an edit did (Java: the cell's Saver, then the re-run of the tables that depend on it): "saved"
 * with the cell's new content (unchanged if storing failed, or was cancelled), and any error to show; or
 * "stale" if the table has been replaced since the edit began (nothing is stored).
 */
export type EditResult =
    | { readonly kind: "saved", readonly cell: CellContent, readonly alert: EngineAlert | null }
    | { readonly kind: "stale" };

/**
 * A new column (Java: EditImmediateColumnDialog.ColumnDetails): its name, its type (a TypeExpression,
 * saved as in a file), and its default value (as the value's display text, as a cell shows it).
 */
export interface NewColumnDetails
{
    readonly columnName: string;
    readonly type: string;
    readonly defaultValue: string;
}

/**
 * A comment on the grid (Java: GridComment): an id the engine gives it, its top left and bottom right
 * cells, and its text.
 */
export interface CommentInfo
{
    readonly id: string;
    readonly column: number;
    readonly row: number;
    readonly bottomColumn: number;
    readonly bottomRow: number;
    readonly content: string;
}

/** The types and units the user declared, as saved in a file (each item's lines, in order). */
export interface TypeInfo
{
    readonly units: string;
    readonly types: string;
}

/**
 * What an expression editor can refer to (Java: the editor's MultipleTableLookup, over the
 * TableManager), from which the GUI makes a ColumnLookup of its own (`columnLookupCopy.ts`): each table
 * with its columns, and the tables available to the table being edited.
 */
export interface ColumnLookupInfo
{
    // The table being edited, and its source table (as given)
    readonly us: string | null;
    readonly src: string | null;
    // Every table, in TableManager.getAllTables's order
    readonly tables: readonly LookupTableInfo[];
    // TableManager.getAllTablesAvailableTo(us, false), in its order
    readonly available: readonly string[];
}

export interface LookupTableInfo
{
    readonly id: string;
    // Whether TableManager.getSingleTableOrNull finds it (it doesn't when its name is shared)
    readonly single: boolean;
    // Null when the table's data can't be had (and why)
    readonly columns: readonly LookupColumnInfo[] | null;
    readonly error: string | null;
}

export interface LookupColumnInfo
{
    readonly name: string;
    // The type, saved as in a file, or null when it can't be had (and why)
    readonly type: string | null;
    readonly typeError: string | null;
    // Column.AlteredState
    readonly altered: number;
}

export interface LoadResult
{
    readonly errors: readonly string[];
    readonly columnWidths: readonly (readonly [number, number])[];
}

/** What the GUI can ask the engine.  Each method is answered by one reply. */
export interface EngineApi
{
    /**
     * Whether these changes to a Calculate's column only rename one which it passes on: if so, the table
     * where the column starts, or why it can't be renamed; else null.
     */
    checkColumnRename(id: string, column: string, newColumn: string, expression: string): { readonly table: string } | { readonly refused: string } | null;
    /** Renames a column which a Calculate passes on, in the table where it starts and all after it. */
    renameColumnThrough(id: string, column: string, newColumn: string): EngineAlert | null;

    /**
     * Loads a saved file, replacing what was loaded (as Java's loadAll).  Returns the errors, as plain
     * text, and the column widths the file gives (Java: View.loadColumnWidths), as [column, width].
     */
    load(text: string): LoadResult;
    /**
     * The saved file for everything loaded, with the given display details (Java: View.doSaveTo's
     * "COLUMNWIDTH column width" lines).
     */
    save(displayDetailLines: readonly string[]): string;
    /** The declared types and units, for the GUI's editors (which need a TypeManager of their own). */
    typeInfo(): TypeInfo;
    /**
     * Replaces the declared types and units with those given (Java: the Types and Units dialogs changed
     * the TypeManager and UnitManager as they went; here they change a copy, which is then sent).
     */
    setTypeInfo(info: TypeInfo): EngineAlert | null;
    /** Adds an empty comment, two columns by two rows, at the cell (Java: View.createTable, for a comment). */
    addComment(column: number, row: number): void;
    /** Sets a comment's text (Java: its DisplayDocument's setAndSave). */
    setCommentContent(id: string, content: string): void;
    /** Sets a comment's bottom right cell (Java: GridCommentDisplay, resizing). */
    setCommentBottomRight(id: string, column: number, row: number): void;
    /** Removes a comment (Java: CommentSelection.doDelete). */
    removeComment(id: string): void;
    /**
     * Makes a data table with one column (Java: View.createTable, for a data table); its name, if
     * blank, is made up.  Gives an alert if it failed.
     */
    createDataTable(tableName: string, column: NewColumnDetails, columnIndex: number, rowIndex: number): EngineAlert | null;
    /**
     * Makes a data table of the clipboard's content, at the position (Java: View's pasteIntoEmpty): of
     * its Columnal content, giving its id; else of its text, through the text importer (with the import
     * dialog; the table is then selected through a "tableImported" event); null if there is nothing to
     * paste, or an alert if it failed.
     */
    pasteTable(content: string | null, text: string | null, columnIndex: number, rowIndex: number): { readonly id: string } | EngineAlert | null;
    /** The importers (Java: ImporterManager's registered importers, as PickImporterPane lists them). */
    importers(): readonly ImporterInfo[];
    /**
     * Imports a file (its name, bytes, and the URL it came from, null for a file picked), with the given
     * importer, or (null) the one for its extension (Java: ImporterManager.importFile, or for Import URL,
     * the importer picked), at the position.  The importer asks for the dialogs it needs through
     * "importChoices" and "importDialog" events.
     */
    importFile(name: string, bytes: Uint8Array, url: string | null, importer: number | null, columnIndex: number, rowIndex: number): void;
    /**
     * A choice in the import dialog changed (Java: its control's listener): its error, if any, and whether
     * the source format changed (Java: the dialog reloads the source only then).
     */
    importChoice(session: number, index: number, change: ImportChoiceChange): { readonly error: string | null, readonly changed: boolean };
    /** The import dialog's source (Java: Import.loadSource, for the current source format). */
    importSource(session: number): ImportPreview;
    /** The import dialog's preview of the result (Java: Import.loadDest, for the trim). */
    importDest(session: number, trim: ImportTrim): ImportPreview;
    /** The import dialog closed, with OK (importing with the last preview's format) or not. */
    importClose(session: number, ok: boolean): void;
    /** PickHTMLTableDialog's result: the table picked's rows and column names (HTMLImporter.readTable), or null. */
    htmlTablePicked(request: number, picked: { readonly vals: readonly (readonly string[])[], readonly columnNames: readonly string[] } | null): void;
    /** PickImportsDialog's result: the R tables picked (by index), or null. */
    rTablesPicked(request: number, picked: readonly number[] | null): void;
    /** PickImporterDialog's result: the importer picked (by index), or null. */
    importerPicked(request: number, importer: number | null): void;
    /** Adds a column to a data table, before the given column, or at the end (Java: TableDisplay.addColumnBefore_IDS). */
    addColumn(id: string, version: number, beforeColumn: string | null, column: NewColumnDetails): EngineAlert | null;
    /** Adds rows at the end of the table (Java: ExpandTableArrowSupplier's add-row button). */
    appendRows(id: string, version: number, count: number): EngineAlert | null;
    /** Inserts rows of default values before the given row (Java: the row label menu's insert items). */
    insertRows(id: string, version: number, row: number, count: number): EngineAlert | null;
    /** Deletes rows (Java: the row label menu's delete item). */
    deleteRows(id: string, version: number, row: number, count: number): EngineAlert | null;
    /** Renames a table (Java: TableOperations.renameTable, from the table name field), any version. */
    renameTable(id: string, newName: string): EngineAlert | null;
    /** Deletes a table, any version (Java: the table menu's Delete, and deleting an entire table selection). */
    deleteTable(id: string): void;
    /** Deletes a column (Java: TableOperations.deleteColumn, from the column menu or Delete). */
    deleteColumn(id: string, version: number, column: string): EngineAlert | null;
    /**
     * A data table's column's type, saved as in a file, and its default value as display text (for the
     * column dialog), or null.
     */
    columnDetails(id: string, version: number, column: string): { readonly type: string, readonly defaultValue: string | null } | null;
    /** What an expression editor for a table (us), from the given source table, can refer to. */
    columnLookup(us: string | null, src: string | null): ColumnLookupInfo;
    /**
     * Makes a transformation (Java: TransformationInfo.make) of the source table (none for Join and
     * Concatenate) at the position (the new-table dialog's Transform), or if null, to the right of the
     * table (Java: View.createTransform, getNextInsertPosition), giving its id, or the error.
     */
    createTransformation(kind: TransformationKind, src: string | null, position: { readonly column: number, readonly row: number } | null, rightOf: string | null): { readonly id: string } | EngineAlert;
    /** A transformation's details for its dialog, or null if it has none (yet). */
    transformationDetails(id: string): TransformationDetails | null;
    /**
     * Sets an R transformation's tables, packages and expression (Java: TableHat.editR: unbanning the
     * expression, then the edit; error "Error editing R transformation").
     */
    setR(id: string, tables: readonly string[], packages: readonly string[], expression: string, rename: RenameOnEditKind): EngineAlert | null;
    /** Sets a Sort's columns (Java: TableHat.editSort). */
    setSort(id: string, sortBy: readonly (readonly [string, SortDirectionName])[], rename: RenameOnEditKind): EngineAlert | null;
    /** Sets a Join's tables, kind and columns (Java: TableHat.editJoin). */
    setJoin(id: string, primary: string, secondary: string, leftJoin: boolean, columns: readonly (readonly [string, string])[], rename: RenameOnEditKind): EngineAlert | null;
    /** Sets a Concatenate's tables (Java: TableHat.editConcatenate). */
    setConcatenate(id: string, tables: readonly string[], rename: RenameOnEditKind): EngineAlert | null;
    /** Toggles whether a Concatenate has the source column (Java: its hat's "with source column"). */
    toggleConcatenateMarker(id: string): EngineAlert | null;
    /** Sets the columns a Hide columns hides (Java: TableHat.editHideColumns). */
    setHiddenColumns(id: string, hidden: readonly string[], rename: RenameOnEditKind): EngineAlert | null;
    /**
     * Sets a Filter's expression, saved as in a file (Java: TableDisplay.editAfterCreation, renaming to
     * the suggested name, and the hat's expression link, renaming if the old name was automatic).
     */
    setFilterExpression(id: string, expression: string, rename: RenameOnEditKind): EngineAlert | null;
    /**
     * Replaces the expression in the table's error (Java: fixExpressionLink, the error's
     * EditableExpression.replaceExpression), not renaming the table; an alert if it failed.
     */
    fixExpression(id: string, expression: string): EngineAlert | null;
    /**
     * Re-evaluates the table (Java: HeadedDisplay's "Re-evaluate", the table's getReevaluateOperation;
     * error "Error evaluating R").
     */
    reevaluate(id: string, version: number): EngineAlert | null;
    /** Sets a Check's type and expression, saved as in a file (Java: the hat's editCheckLink). */
    setCheck(id: string, checkType: CheckTypeName, expression: string): EngineAlert | null;
    /** Makes a Check of the source table at the position (Java: the new-table dialog's Check). */
    createCheck(src: string, checkType: CheckTypeName, expression: string, column: number, row: number): EngineAlert | null;
    /** Changes a transformation's source table (Java: the hat's editSourceLink). */
    setSource(id: string, src: string): EngineAlert | null;
    /**
     * A Calculate column's expression (saved as in a file) for its dialog: the column's, or for one the
     * Calculate doesn't calculate, the source's column by name (Java: TransformationEdits.editColumn_Calc).
     * Null if there's no such Calculate.
     */
    calculateColumn(id: string, column: string): { readonly expression: string | null } | null;
    /**
     * Sets a Calculate's column (replacing oldColumn, if given) to the expression, saved as in a file
     * (Java: TableDisplay.addColumnBefore_Calc and TransformationEdits.editColumn_Calc).
     */
    setCalculateColumn(id: string, oldColumn: string | null, newColumn: string, expression: string, rename: RenameOnEditKind): EngineAlert | null;
    /**
     * Moves the expression of a Calculate's column being edited to a new Calculate from it (Java:
     * Calculate.makeEditor's moveExpressionToNewCalculation, a fix in the expression editor).
     */
    moveCalculateColumn(id: string, editingColumn: string, newColumn: string | null, expression: string): EngineAlert | null;
    /**
     * Sets an Aggregate's column (replacing oldColumn, if given; else added at the end) to the expression,
     * saved as in a file, and the columns it splits by (Java: TableDisplay.addColumnBefore_Agg,
     * TransformationEdits.editColumn_Agg, and editAfterCreation's).
     */
    setAggregateColumn(id: string, oldColumn: string | null, newColumn: string, expression: string, splitBy: readonly string[], rename: RenameOnEditKind): EngineAlert | null;
    /** Sets the columns an Aggregate splits by (Java: TransformationEdits.editAggregateSplitBy). */
    setAggregateSplitBy(id: string, splitBy: readonly string[], rename: RenameOnEditKind): EngineAlert | null;
    /**
     * The types a column could be transformed into, judged from a sample of its values (Java:
     * TableDisplay.transformType), or the error.  Null if the table has changed.
     */
    typeTransforms(id: string, version: number, column: string): { readonly transforms: readonly TypeTransformInfo[] } | EngineAlert | null;
    /**
     * Makes a Calculate of the table, to the right of the others, giving the column the expression (saved
     * as in a file; Java: TableDisplay.transformType's, once the type is picked).
     */
    createTypeTransform(id: string, column: string, expression: string): EngineAlert | null;
    /**
     * After the GUI's "Create edit transformation?" (a transformationEditPrompt event) is answered Yes:
     * a Manual Edit of the table, to the right of the others, with the edit made (Java:
     * TableDisplay.promptForTransformationEdit).  Null if the prompt is no longer known.
     */
    createManualEditFromPrompt(prompt: number): { readonly id: string } | EngineAlert | null;
    /**
     * Sets the column which identifies a Manual Edit's rows (null for the row number): just made (Java:
     * TableHat.editManualEdit; error "Error editing manual edit"), or from its hat (error "Error changing
     * edit transformation").
     */
    setManualEditIdentifier(id: string, column: string | null, rename: RenameOnEditKind, from: "creation" | "hat"): EngineAlert | null;
    /**
     * Keeps those of a Manual Edit's entries (by their indexes in its details) not deleted in its entries
     * dialog (Java: TableHat's editList), and if one was clicked (its index), where it is in the Manual
     * Edit: its data row and column.
     */
    /**
     * A table's explanation (Java: View.showExplanationDisplay's, for a Check's result or a cell's "Why?"),
     * with the table its locations are relative to; null if there is none.
     */
    explanation(id: string, target: ExplanationTarget): { readonly srcTable: string, readonly info: ExplanationInfo } | null;
    setManualEditEntries(id: string, keep: readonly number[], jumpTo: number | null): { readonly jumpTo: { readonly row: number, readonly column: string } | null } | EngineAlert | null;
    /**
     * Changes a data table's column: its name, type and default value (Java:
     * TransformationEdits.editColumn_IDS); the tables that use it are updated to its new name.
     */
    editColumn(id: string, version: number, column: string, details: NewColumnDetails): EngineAlert | null;
    /**
     * Sets which columns are shown (Java: TableDisplay.setDisplay), any version, with the columns a CUSTOM
     * display hides (null keeps the list it has).
     */
    setDisplay(id: string, display: TableDisplayMode, hidden: readonly string[] | null): void;
    /** Makes a transformation from a column (Java: the column menu's recipes). */
    recipe(id: string, version: number, column: string, recipe: ColumnRecipe): EngineAlert | null;
    /**
     * The clipboard content for all the table's values, all its columns (Java: the table menu's
     * "Copy values"); an alert if they couldn't be got; null if the table has been replaced.
     */
    copyAllValues(id: string, version: number): Promise<{ readonly content: Readonly<Record<string, string>> } | { readonly alert: EngineAlert } | null>;
    /** Every table, as in the "tables" event (for callers which need them on demand, such as the AI tools). */
    tableList(): readonly TableInfo[];
    /** The exporters (Java: ExporterManager's registered exporters). */
    exporters(): readonly ExporterInfo[];
    /** Exports a table with an exporter (by its index): the file's content, or an alert (any version). */
    exportTable(id: string, exporter: number): { readonly data: Uint8Array } | { readonly alert: EngineAlert };
    /**
     * The table's length, or null if the table has been replaced.  (Worked out after any rows waiting, and
     * one at a time, so that rows asked for meanwhile come first: the grid asks for every table's length,
     * and only for the rows in view)
     */
    length(id: string, version: number): Promise<number | null>;
    /**
     * The cells of rows firstRow (incl) to lastRowExcl, or null if the table has been replaced, or if the
     * engine skipped the request because newer ones for the same table were waiting (it only does the
     * newest few, so that scrolling quickly doesn't leave it computing rows no longer in view).
     */
    rows(id: string, version: number, firstRow: number, lastRowExcl: number): Promise<readonly (readonly CellContent[])[] | null>;
    /**
     * Pastes the clipboard's content (Columnal's format, else text with a line per row and tabs between
     * columns) over a data table's cells, from the given shown column and row.  A single value fills the
     * selection, which is columnCount by rowCount.  If more rows are needed, nothing is done unless
     * addRows is true, and the number needed is the answer.  (Not in Java, where it was a TODO.)
     */
    pasteCells(id: string, version: number, column: number, row: number, columnCount: number, rowCount: number, records: string | null, text: string | null, addRows: boolean): PasteCellsResult;
    /**
     * The clipboard content for the cells of columns firstColumn to lastColumnIncl, and rows firstRow to
     * lastRowIncl, or all the rows for null (Java: TableDisplay.doCopy): a map from MIME type to text.
     * Null if the table has been replaced, or there is nothing to copy.
     */
    copy(id: string, version: number, firstColumn: number, lastColumnIncl: number, rows: { readonly firstRow: number, readonly lastRowIncl: number } | null): Promise<Readonly<Record<string, string>> | null>;
    /**
     * Records where the table is on the grid (Java: its TableDisplay's position, which saving uses),
     * after the GUI moves it.  Any version of the table: a re-run keeps the position.
     */
    setPosition(id: string, column: number, row: number): void;
    /**
     * Whether the cell's row can be edited (Java: EditableStatus.checkEditable, which the cell's
     * RecogniserDocument asks when it gains the focus; a ManualEdit refuses rows whose identifier is
     * an error).  False if the table has been replaced.
     */
    canEdit(id: string, version: number, column: number, row: number): boolean;
    /**
     * Stores text typed into a cell (Java: RecogniserDocument.recognise, then the Saver): the column's
     * recogniser reads it, and the value is stored, or the text as an invalid value if it can't be
     * read.  Then the tables that depend on it are re-run (Java: TableDisplay's onModify).
     */
    edit(id: string, version: number, column: number, row: number, text: string): EditResult;
    /**
     * Sets the cells of columns firstColumn to lastColumnIncl, rows firstRow to lastRowIncl, to their
     * columns' default values (Java: DataDisplay.doDelete and TableDisplay.deleteValue), skipping
     * columns that can't be edited or have no default, then re-runs the dependent tables.  Gives the new
     * content of the changed cells in the rows shown (shownFirstRow to shownLastRowExcl, the rows the GUI
     * has on the page), from shownFirst on; or null if the table has been replaced.
     */
    deleteCells(id: string, version: number, firstColumn: number, lastColumnIncl: number, firstRow: number, lastRowIncl: number, shownFirstRow: number, shownLastRowExcl: number): { readonly shownFirst: number, readonly cells: readonly (readonly CellContent[])[], readonly alert: EngineAlert | null } | null;
    /** The engine's tasks, running then waiting, in order (Java: Workers.getTaskList). */
    tasks(): readonly TaskInfo[];
    /** Answers once the engine has no work waiting (after everything requested before it). */
    idle(): Promise<void>;
}

export type EngineMethod = keyof EngineApi;
// (The engine only answers these, whatever a message names)
export const ENGINE_METHODS: ReadonlySet<string> = new Set<EngineMethod>(["load", "save", "typeInfo", "setTypeInfo", "addComment", "setCommentContent", "setCommentBottomRight", "removeComment", "createDataTable", "pasteTable", "importers", "importFile", "importChoice", "importSource", "importDest", "importClose", "htmlTablePicked", "rTablesPicked", "importerPicked", "addColumn", "appendRows", "insertRows", "deleteRows", "renameTable", "deleteTable", "deleteColumn", "columnDetails", "columnLookup", "createTransformation", "transformationDetails", "setSort", "setJoin", "setConcatenate", "setR", "toggleConcatenateMarker", "setHiddenColumns", "setFilterExpression", "fixExpression", "reevaluate", "setCheck", "createCheck", "setSource", "calculateColumn", "setCalculateColumn", "moveCalculateColumn", "setAggregateColumn", "setAggregateSplitBy", "typeTransforms", "createTypeTransform", "createManualEditFromPrompt", "setManualEditIdentifier", "setManualEditEntries", "explanation", "editColumn", "setDisplay", "recipe", "copyAllValues", "tableList", "exporters", "exportTable", "length", "rows", "copy", "pasteCells", "checkColumnRename", "renameColumnThrough", "setPosition", "canEdit", "edit", "deleteCells", "tasks", "idle"]);

export type EngineEvent =
    // The list of tables changed, or a table in it was replaced:
    | { readonly kind: "tables", readonly tables: readonly TableInfo[], readonly comments: readonly CommentInfo[] }
    // An error after a change, from re-running the tables that depend on a table (Java: an alert):
    | { readonly kind: "alert", readonly alert: EngineAlert }
    // A transformation's cell was edited: the GUI asks whether to make a Manual Edit with the edit (Java:
    // TableDisplay.promptForTransformationEdit; the edit itself is cancelled), answering with
    // createManualEditFromPrompt:
    | { readonly kind: "transformationEditPrompt", readonly prompt: number }
    // An importer shows the import dialog (Java: ImportChoicesDialog), for the session, with the table's
    // suggested name and the choices; the GUI asks for the source and previews, and closes it with
    // importClose:
    | { readonly kind: "importChoices", readonly session: number, readonly suggestedName: string, readonly choices: readonly ImportChoiceInfo[] }
    // An importer asks for another dialog, answered with htmlTablePicked, rTablesPicked or importerPicked:
    | { readonly kind: "importDialog", readonly request: number, readonly dialog: ImportDialogRequest }
    // A table made by pasting text (through the text importer) was recorded, to be selected (Java:
    // pasteIntoEmpty's selectAfter), at the column pasted into:
    | { readonly kind: "tableImported", readonly id: string, readonly column: number }
    // Something saved in the file changed (Java: what called View.modified, or saved), so it should be
    // saved:
    | { readonly kind: "modified" }
    // R (webR) started, so its files are wanted offline (not in Java):
    | { readonly kind: "rStarted" };

export type ToEngine =
    { readonly kind: "request", readonly requestId: number, readonly method: EngineMethod, readonly args: readonly unknown[] };

export type FromEngine =
    | { readonly kind: "reply", readonly requestId: number, readonly ok: true, readonly value: unknown }
    | { readonly kind: "reply", readonly requestId: number, readonly ok: false, readonly error: EngineError }
    | { readonly kind: "event", readonly event: EngineEvent };

/** An exception thrown by the engine while answering a request. */
export interface EngineError
{
    readonly name: string;
    readonly message: string;
    readonly stack: string | null;
}
