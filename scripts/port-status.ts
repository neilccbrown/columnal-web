// Generates docs/PORT-STATUS.md: how much of the Java original has been ported.
//   npm run fetch-reference   (once, to get reference/columnal)
//   npm run port-status
//
// Mapping from Java to TypeScript (see docs/CONVENTIONS.md):
//   <module>/src/main/java/xyz/columnal/<path>/X.java  -> src/engine/<module>/<path>/X.ts      (engine modules)
//                                                       -> src/gui-logic/<module>/<path>/X.ts   (GUI modules: logic only)
//   tests-x/src/test/java/test/<path>/X.java            -> test/engine/tests-x/<path>/X.test.ts (engine test modules)
//                                                       -> test/gui/tests-x/<path>/X.test.ts    (GUI test modules,
//                                                          except ENGINE_TESTS_IN_GUI_MODULES and GUI_LOGIC_TESTS_IN_GUI_MODULES)
//   tests-x/src/testFixtures/java/(test|xyz/columnal)/<path>/X.java -> test/(engine|gui)/tests-x/fixtures/<path>/X.ts
//   except GUI tests and helpers ported elsewhere (GUI_TEST_PORTS), such as test/gui/grid/ and test/gui/base/.
// Test methods (@Test/@Property) count as ported when a TS test file has a test with the same name, or
// one whose name gives it in brackets ("does this (testX, testY)").
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const reference = join(root, "reference", "columnal");

const ENGINE_MODULES = ["utility-error", "utility-functional", "utility-adt", "parsers", "identifiers", "utility", "types", "data",
    "expressions", "functions", "r-interop", "transformations", "importers", "exporters"];
const GUI_MODULES = ["utility-gui", "lex-editor-completion", "stf", "lex-editor", "table-gui", "dialogs-non-expression", "app"];
const ENGINE_TEST_MODULES = ["tests-basic", "tests-functions", "tests-tables"];

interface FileStatus
{
    javaPath: string;
    tsPath: string;
    lines: number;
    ported: boolean;
    // Ported, but with parts marked PORT-DEFERRED (to be done in a later phase)
    deferred?: boolean;
    // Deliberately not ported, with the reason
    skipped?: string;
    testMethods?: { total: string[]; ported: string[] };
}

// Tests (and their fixtures) in GUI test modules that don't use the GUI, which are ported as Vitest engine tests
// (test/engine/tests-gui-x/<path>/X.test.ts) rather than Playwright specs:
const ENGINE_TESTS_IN_GUI_MODULES = new Set([
    "tests-gui-central/src/test/java/test/expressions/TestFromDoc.java",
    "tests-gui-central/src/test/java/test/PropInsertRemoveRows.java",
    "tests-gui-central/src/test/java/test/PropStorageSet.java",
    "tests-gui-central/src/test/java/test/gen/GenEditableColumn.java",
    "tests-gui-central/src/test/java/test/gen/GenDateTime.java",
    "tests-gui-central/src/test/java/test/gen/GenDateTimeZoned.java",
    "tests-gui-central/src/test/java/test/gen/GenOffsetTime.java",
    "tests-gui-central/src/test/java/test/gen/GenTime.java",
    "tests-gui-central/src/test/java/test/gen/GenYearMonth.java",
    "tests-gui-central/src/test/java/test/expressions/TestLoadSaveExpression.java",
    "tests-gui-central/src/test/java/test/expressions/PropReplaceExpression.java",
    "tests-gui-central/src/test/java/test/expressions/TestDisambiguate.java",
    "tests-gui-central/src/test/java/test/expressions/TestExpressionExplanation.java",
    "tests-gui-r/src/test/java/test/importExport/TestRLoadSave.java",
    "tests-gui-r/src/test/java/test/importExport/TestRExecution.java",
    "tests-gui-r/src/test/java/test/importExport/GenRCompatibleRecordSet.java",
    "tests-gui-format/src/test/java/test/TestFormat.java",
    "tests-gui-format/src/testFixtures/java/test/gen/GenFormat.java",
    "tests-gui-format/src/testFixtures/java/test/gen/GenFormattedData.java",
]);

// Tests (and their helpers) in GUI test modules that only use the logic ported into src/gui-logic,
// which are ported as Vitest tests (test/gui-logic/tests-gui-x/<path>/X.test.ts).  (Some others were
// ported so too, and since also as GUI tests, which are what GUI_TEST_PORTS counts.)
const GUI_LOGIC_TESTS_IN_GUI_MODULES = new Set([
    "tests-gui-grid/src/test/java/test/gui/PropGridOverlap.java",
    "tests-gui-grid/src/test/java/test/gen/GenGridAreaList.java",
    "tests-gui-type-editor/src/test/java/test/gui/expressionEditor/TestTypeEditorError.java",
    "tests-gui-type-editor/src/test/java/test/gui/expressionEditor/TestTypeQuickFix.java",
    "tests-gui-central/src/test/java/test/expressions/PropLoadSaveExpression.java",
]);

// GUI tests and test helpers whose ports are not where the mapping above puts them (the GUI tests are
// grouped by what they test), with the TS files they are in:
const GUI_TEST_PORTS = new Map<string, readonly string[]>([
    ["tests-gui-grid/src/test/java/test/gui/TestKeyboardMovement.java", ["test/gui/grid/KeyboardMovement.test.ts"]],
    ["tests-gui-grid/src/test/java/test/gui/TestVirtualGridLayout.java", ["test/gui/grid/GridLayout.test.ts", "test/gui-logic/stf/Grid.test.ts"]],
    ["tests-gui-numbers/src/test/java/test/gui/TestNumberColumnDisplay.java", ["test/gui/grid/NumberColumnDisplay.test.ts"]],
    ["tests-gui-cell-rw/src/test/java/test/gui/TestCellReadWrite.java", ["test/gui/grid/CellReadWrite.test.ts"]],
    ["tests-gui-dtf/src/test/java/test/gui/stf/TestDocumentTextField.java", ["test/gui/components/DocumentTextField.test.ts"]],
    ["tests-gui-central/src/test/java/test/gui/TestInitialWindow.java", ["test/gui/windows/InitialWindow.test.ts"]],
    ["tests-gui-central/src/test/java/test/gui/TestBlankMainWindow.java", ["test/gui/windows/BlankMainWindow.test.ts"]],
    ["tests-gui-central/src/test/java/test/gui/TestExplanationDisplay.java", ["test/gui/tables/ExplanationDisplay.test.ts"]],
    ["tests-gui-central/src/test/java/test/gui/TestExportToCSV.java", ["test/gui/tables/ExportToCSV.test.ts"]],
    ["tests-gui-format/src/test/java/test/gui/PropFormat.java", ["test/gui/importing/PropFormat.test.ts"]],
    ["tests-gui-central/src/test/java/test/gui/TestVirtualGridScrollCoordinates.java", ["test/gui/grid/ScrollCoordinates.test.ts"]],
    ["tests-gui-tables/src/test/java/test/gui/table/TestTableEdits.java", ["test/gui/tables/TableEdits.test.ts"]],
    ["tests-gui-side/src/test/java/test/gui/TestTypeEdit.java", ["test/gui/windows/TypeEdit.test.ts"]],
    ["tests-gui-side/src/test/java/test/gui/TestUnitEdit.java", ["test/gui/windows/UnitEdit.test.ts"]],
    ["tests-gui-expression-editor-further/src/test/java/test/gui/expressionEditor/TestExpressionEditorInvalid.java", ["test/gui/expressions/ExpressionEditorInvalid.test.ts"]],
    ["tests-gui-expression-editor-further/src/test/java/test/gui/expressionEditor/TestExpressionEditorResolution.java", ["test/gui/expressions/ExpressionEditorResolution.test.ts"]],
    ["tests-gui-expression-editor-further/src/test/java/test/gui/expressionEditor/PropExpressionEditor.java", ["test/gui/expressions/PropExpressionEditor.test.ts"]],
    ["tests-gui-expression-editor/src/test/java/test/gui/expressionEditor/TestExpressionEditor.java", ["test/gui/expressions/ExpressionEditor.test.ts"]],
    ["tests-gui-expression-editor-delete/src/test/java/test/gui/expressionEditor/TestExpressionEditorDelete.java", ["test/gui/expressions/ExpressionEditorDelete.test.ts"]],
    ["tests-gui-expression-editor-position/src/test/java/test/gui/expressionEditor/TestExpressionEditorPosition.java", ["test/gui/expressions/ExpressionEditorPosition.test.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/EnterExpressionTrait.java", ["test/gui/base/enterExpression.ts"]],
    ["tests-gui-expression-editor-further/src/test/java/test/gen/GenInvalidExpressionSource.java", ["test/gui/expressions/GenInvalidExpressionSource.ts"]],
    ["tests-gui-type-editor/src/test/java/test/gui/expressionEditor/TestTypeEditorCompletion.java", ["test/gui/expressions/TypeEditorCompletion.test.ts"]],
    ["tests-gui-type-editor/src/test/java/test/gui/expressionEditor/TestExpressionQuickFixType.java", ["test/gui/expressions/ExpressionQuickFixType.test.ts"]],
    ["tests-gui-expression-editor-further/src/test/java/test/gui/expressionEditor/TestExpressionEditorSyntaxError.java", ["test/gui/expressions/ExpressionEditorSyntaxError.test.ts"]],
    ["tests-gui-expression-editor-further/src/test/java/test/gui/expressionEditor/TestExpressionEditorTypeError.java", ["test/gui/expressions/ExpressionEditorTypeError.test.ts"]],
    ["tests-gui-expression-editor-further/src/test/java/test/gui/expressionEditor/TestExpressionQuickFixSyntax.java", ["test/gui/expressions/ExpressionQuickFixSyntax.test.ts"]],
    ["tests-gui-expression-editor-further/src/test/java/test/gui/expressionEditor/TestExpressionEditorCompletion.java", ["test/gui/expressions/ExpressionEditorCompletion.test.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/expressionEditor/BaseTestEditorCompletion.java", ["test/gui/base/editorCompletion.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/AutoCompleteTrait.java", ["test/gui/base/autoComplete.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/expressionEditor/BaseTestExpressionEditorError.java", ["test/gui/base/expressionEditorError.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/expressionEditor/BaseTestQuickFix.java", ["test/gui/base/quickFix.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/expressionEditor/BaseTestExpressionEditorEntry.java", ["test/gui/base/expressionEditorEntry.ts"]],
    ["tests-gui-tables/src/test/java/test/gui/table/TestRowOps.java", ["test/gui/tables/RowOps.test.ts"]],
    ["tests-gui-tables/src/test/java/test/gui/table/TestTableUpdate.java", ["test/gui/tables/TableUpdate.test.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/ClickTableLocationTrait.java", ["test/gui/base/clickTableLocation.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/ClickOnTableHeaderTrait.java", ["test/gui/base/clickOnTableHeader.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/CheckCSVTrait.java", ["test/gui/base/checkCSV.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/ClipboardTrait.java", ["test/gui/base/clipboard.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/ComboUtilTrait.java", ["test/gui/base/comboUtil.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/EnterTypeTrait.java", ["test/gui/base/enterType.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/EnterStructuredValueTrait.java", ["test/gui-logic/stf/fixtures/textToType.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/FocusOwnerTrait.java", ["test/gui/base/focusOwner.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/ListUtilTrait.java", ["test/gui/base/listUtil.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/PopupTrait.java", ["test/gui/base/popup.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/ScrollToTrait.java", ["test/gui/base/scrollTo.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/TextFieldTrait.java", ["test/gui/base/textField.ts"]],
    ["tests-gui-transformations/src/test/java/test/gui/transformation/TestCalculate.java", ["test/gui/transformations/Calculate.test.ts"]],
    ["tests-gui-transformations/src/test/java/test/gui/transformation/TestFilter.java", ["test/gui/transformations/Filter.test.ts"]],
    ["tests-gui-transformations/src/test/java/test/gui/transformation/TestSort.java", ["test/gui/transformations/Sort.test.ts"]],
    ["tests-gui-transformations/src/test/java/test/gui/transformation/TestColumnRecipes.java", ["test/gui/transformations/ColumnRecipes.test.ts"]],
    ["tests-gui-transformations/src/test/java/test/gui/transformation/TestManualEdit.java", ["test/gui/transformations/ManualEdit.test.ts"]],
    ["tests-gui-transformations/src/test/java/test/gen/GenDataAndTransforms.java", ["test/gui/transformations/GenDataAndTransforms.ts"]],
    ["tests-gui-transformations/src/test/java/test/gui/transformation/TestJoin.java", ["test/gui/transformations/Join.test.ts"]],
    ["tests-gui-transformations/src/test/java/test/gui/transformation/TestHideColumns.java", ["test/gui/transformations/HideColumns.test.ts"]],
    ["tests-gui-transformations-create-edit/src/test/java/test/gui/transformation/TestCreateEditTransformation.java", ["test/gui/transformations/CreateEditTransformation.test.ts"]],
    ["tests-gui-r/src/test/java/test/gui/transformation/TestRTransformation.java", ["test/gui/r/RTransformation.test.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/CreateDataTableTrait.java", ["test/gui/base/createDataTable.ts"]],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/EnterColumnDetailsTrait.java", ["test/gui/base/enterColumnDetails.ts"]],
]);

// The kind of TS test (engine, gui-logic or gui) a Java test file in a test module becomes:
function testKind(javaPath: string, moduleKind: string): string
{
    if (ENGINE_TESTS_IN_GUI_MODULES.has(javaPath))
        return "engine";
    if (GUI_LOGIC_TESTS_IN_GUI_MODULES.has(javaPath))
        return "gui-logic";
    return moduleKind;
}

// Java files that are deliberately not ported (paths relative to reference/columnal):
const SKIPPED = new Map<string, string>([
    ["utility/src/main/java/xyz/columnal/utility/ResourceUtility.java", "loads classpath resources; resources are bundled by Vite instead"],
    ["importers/src/main/java/xyz/columnal/importers/gui/ImportChoicesDialog.java", "the import dialog, rebuilt in the GUI (src/gui/windows/import/ImportChoicesDialog.vue); the importers show it through ImporterDialogs"],
    ["app/src/main/java/xyz/columnal/gui/settings/EditSettingsDialog.java", "Edit's Settings, dropped in Phase 12: its settings (the R executable, and Columnal's R libraries) mean nothing with webR (docs/gui-spec/projects.md)"],
    ["stf/src/main/java/xyz/columnal/gui/stable/RowSelection.java", "entirely commented out in Java"],
    ["stf/src/main/java/xyz/columnal/gui/stable/ColumnSelection.java", "entirely commented out in Java"],
    ["tests-gui-central/src/test/java/test/MatcherUtil.java", "Hamcrest matchers over JavaFX nodes' style classes; BlankMainWindow.test.ts checks the elements' classes itself"],
    ["tests-gui-central/src/test/java/test/TestInfrastructure.java", "checks Java runs on JDK 17 (for junit-quickcheck's random numbers)"],
    // TestFX's infrastructure, which Vitest's browser mode replaces:
    ["tests-gui-base/src/testFixtures/java/test/gui/util/FXApplicationTest.java", "TestFX's base class (a JavaFX stage, screenshots on failure, FxRobot's push); Vitest's browser mode, test/gui/fixtures/app.ts and test/gui/base/keyboard.ts"],
    ["tests-gui-base/src/testFixtures/java/test/gui/TAppUtil.java", "opens data in a JavaFX MainWindow; test/gui/fixtures/app.ts (renderApp with a saved file)"],
    ["tests-gui-base/src/testFixtures/java/test/gui/TFXUtil.java", "runs code on the JavaFX and simulation threads; there is one thread (test/gui/base/util.ts has sleep)"],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/QueryTrait.java", "TestFX node queries; the tests use the DOM's querySelector"],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/ScreenshotTrait.java", "TestFX screenshots; Vitest's browser mode takes one on failure"],
    ["tests-gui-base/src/testFixtures/java/test/gui/trait/CheckWindowBoundsTrait.java", "checks a JavaFX window is within the screen; dialogs are in the page"],
]);

function withStatus(f: FileStatus): FileStatus
{
    const skipped = SKIPPED.get(f.javaPath);
    if (skipped !== undefined)
        return { ...f, skipped, ported: true };
    if (f.ported && f.tsPath.split(", ").some(p => readFileSync(join(root, p), "utf8").includes("PORT-DEFERRED")))
        return { ...f, deferred: true };
    return f;
}

function walk(dir: string, ext: string): string[]
{
    if (!existsSync(dir))
        return [];
    const result: string[] = [];
    for (const entry of readdirSync(dir))
    {
        const full = join(dir, entry);
        if (statSync(full).isDirectory())
            result.push(...walk(full, ext));
        else if (entry.endsWith(ext))
            result.push(full);
    }
    return result.sort();
}

function lineCount(file: string): number
{
    return readFileSync(file, "utf8").split("\n").length;
}

function stripPackageRoot(rel: string): string
{
    return rel.replace(/^xyz\/columnal\//, "").replace(/^test\//, "");
}

const isIgnoredJava = (f: string) => f.endsWith("module-info.java") || f.endsWith("package-info.java");

function mainFiles(module: string, tsRoot: string): FileStatus[]
{
    const javaRoot = join(reference, module, "src", "main", "java");
    return walk(javaRoot, ".java").filter(f => !isIgnoredJava(f)).map(f =>
    {
        const rel = stripPackageRoot(relative(javaRoot, f)).replace(/\.java$/, ".ts");
        const tsPath = join(tsRoot, module, rel);
        return withStatus({ javaPath: relative(reference, f), tsPath: relative(root, tsPath), lines: lineCount(f), ported: existsSync(tsPath) });
    });
}

function javaTestMethods(file: string): string[]
{
    // Test methods that are commented out don't count:
    const src = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const names: string[] = [];
    const re = /@(?:Test|Property)\b(?:\([^)]*\))?[\s\S]*?(?:public\s+)?(?:static\s+)?void\s+(\w+)\s*\(/g;
    for (let m = re.exec(src); m !== null; m = re.exec(src))
        names.push(m[1]!);
    return names;
}

function tsTestNames(file: string): Set<string>
{
    const names = new Set<string>();
    if (!existsSync(file))
        return names;
    const src = readFileSync(file, "utf8");
    const re = /\b(?:test|it|propertyTest)(?:\.\w+)?\(\s*(["'`])((?:(?!\1)[^\\]|\\.)+)\1/g;
    for (let m = re.exec(src); m !== null; m = re.exec(src))
    {
        names.add(m[2]!);
        // Java's method names given in brackets at the end, "does this (testX, testY)":
        for (const javaName of m[2]!.match(/\(([\w, ]+)\)$/)?.[1]!.split(/,\s*/) ?? [])
            names.add(javaName);
    }
    return names;
}

function testModuleFiles(module: string): FileStatus[]
{
    const kind = ENGINE_TEST_MODULES.includes(module) ? "engine" : "gui";
    const result: FileStatus[] = [];
    const testsRoot = join(reference, module, "src", "test", "java");
    for (const f of walk(testsRoot, ".java").filter(f => !isIgnoredJava(f)))
    {
        const fileKind = testKind(relative(reference, f), kind);
        const methods = javaTestMethods(f);
        // A helper class with no test methods (such as a generator) is a plain module, not a test file:
        const rel = stripPackageRoot(relative(testsRoot, f)).replace(/\.java$/, methods.length === 0 ? ".ts" : ".test.ts");
        const tsPaths = GUI_TEST_PORTS.get(relative(reference, f))?.map(p => join(root, p)) ?? [join(root, "test", fileKind, module, rel)];
        const tsNames = new Set(tsPaths.flatMap(p => [...tsTestNames(p)]));
        result.push(withStatus({
            javaPath: relative(reference, f), tsPath: tsPaths.map(p => relative(root, p)).join(", "), lines: lineCount(f),
            ported: tsPaths.every(p => existsSync(p)) && methods.every(m => tsNames.has(m)),
            testMethods: { total: methods, ported: methods.filter(m => tsNames.has(m)) },
        }));
    }
    const fixturesRoot = join(reference, module, "src", "testFixtures", "java");
    for (const f of walk(fixturesRoot, ".java").filter(f => !isIgnoredJava(f)))
    {
        const rel = stripPackageRoot(relative(fixturesRoot, f)).replace(/\.java$/, ".ts");
        const fixtureKind = testKind(relative(reference, f), kind);
        const tsPath = GUI_TEST_PORTS.get(relative(reference, f))?.[0] ?? relative(root, join(root, "test", fixtureKind, module, "fixtures", rel));
        result.push(withStatus({ javaPath: relative(reference, f), tsPath, lines: lineCount(f), ported: existsSync(join(root, tsPath)) }));
    }
    return result;
}

function grammarFiles(): FileStatus[]
{
    const dir = join(reference, "parsers", "src", "main", "antlr");
    return walk(dir, ".g4").map(f =>
    {
        const tsPath = join(root, "src", "engine", "parsers", "antlr", relative(dir, f));
        return { javaPath: relative(reference, f), tsPath: relative(root, tsPath), lines: lineCount(f), ported: existsSync(tsPath) };
    });
}

function pct(n: number, total: number): string
{
    return total === 0 ? "–" : `${Math.round(100 * n / total)}%`;
}

function summarise(files: FileStatus[]): { files: string; lines: string; methods: string; done: boolean }
{
    const ported = files.filter(f => f.ported);
    const lines = files.reduce((s, f) => s + f.lines, 0);
    const portedLines = ported.reduce((s, f) => s + f.lines, 0);
    const methods = files.reduce((s, f) => s + (f.testMethods?.total.length ?? 0), 0);
    const portedMethods = files.reduce((s, f) => s + (f.testMethods?.ported.length ?? 0), 0);
    return {
        files: `${ported.length} / ${files.length}`,
        lines: `${portedLines} / ${lines} (${pct(portedLines, lines)})`,
        methods: methods === 0 ? "" : `${portedMethods} / ${methods} (${pct(portedMethods, methods)})`,
        done: files.length > 0 && ported.length === files.length,
    };
}

function section(title: string, groups: [string, FileStatus[]][], showMethods: boolean): string
{
    let out = `## ${title}\n\n| Module | Files | Lines${showMethods ? " | Test methods" : ""} |\n|---|---|---${showMethods ? "|---" : ""}|\n`;
    for (const [name, files] of groups)
    {
        const s = summarise(files);
        out += `| ${s.done ? "✅ " : ""}${name} | ${s.files} | ${s.lines}${showMethods ? ` | ${s.methods}` : ""} |\n`;
    }
    out += "\n";
    for (const [name, files] of groups)
    {
        if (files.length === 0)
            continue;
        out += `<details><summary>${name}</summary>\n\n| Java | TypeScript | Lines | Status |\n|---|---|---|---|\n`;
        for (const f of files)
        {
            const methods = f.testMethods && f.testMethods.total.length > 0 ? ` (${f.testMethods.ported.length}/${f.testMethods.total.length} tests)` : "";
            const status = f.skipped !== undefined ? `skipped: ${f.skipped}` : f.deferred ? "✅ (parts deferred)" : f.ported ? "✅" : "–";
            out += `| \`${f.javaPath}\` | \`${f.tsPath}\` | ${f.lines} | ${status}${methods} |\n`;
        }
        out += "\n</details>\n\n";
    }
    return out;
}

if (!existsSync(reference))
{
    console.error("reference/columnal is missing: run `npm run fetch-reference` first.");
    process.exit(1);
}

const commit = readFileSync(join(root, "scripts", "fetch-reference.sh"), "utf8").match(/COMMIT=(\w+)/)?.[1] ?? "unknown";

let doc = `# Port status\n\nGenerated by \`npm run port-status\` against the Java original at commit \`${commit.substring(0, 9)}\`. Do not edit by hand.\n\n`;
doc += "\"Parts deferred\" means the file is ported apart from members marked `PORT-DEFERRED` in the TypeScript (usually ones that need a later phase).\n\n";
doc += "Lines are lines of Java, including licence headers. GUI modules are rebuilt rather than ported, so their table only counts the logic ported into `src/gui-logic`; progress on the rebuilt GUI is tracked through the GUI test methods.\n\n";
doc += section("Engine", [["grammars (parsers/*.g4)", grammarFiles()], ...ENGINE_MODULES.map(m => [m, mainFiles(m, join(root, "src", "engine"))] as [string, FileStatus[]])], false);
doc += section("GUI logic (ported into src/gui-logic)", GUI_MODULES.map(m => [m, mainFiles(m, join(root, "src", "gui-logic"))] as [string, FileStatus[]]), false);
const testModules = readdirSync(reference).filter(d => d.startsWith("tests-")).sort();
doc += section("Tests", testModules.map(m => [m, testModuleFiles(m)] as [string, FileStatus[]]), true);

writeFileSync(join(root, "docs", "PORT-STATUS.md"), doc);
console.log("Wrote docs/PORT-STATUS.md");
