# Columnal → TypeScript/Web: overall plan

Source: https://github.com/neilccbrown/columnal (surveyed at commit `a11c9ff`).
Goal: a purely client-side TypeScript web app that has the same semantics, look and
behaviour as the JavaFX original, and includes every original test.

**Guiding principle: port the semantics, rebuild the GUI.**
- The **engine** (types, values, expressions, functions, transformations, file format,
  import/export) is ported faithfully, class by class, so it gives identical results.
- The **GUI** is rebuilt natively in HTML/CSS to the same effect: what the user sees, the
  keyboard and mouse behaviour, and the workflows. It does not copy the JavaFX code line
  by line or widget by widget. JavaFX workarounds such as VirtualGrid's custom scrolling
  and node recycling are replaced by what the browser does natively wherever possible.
- **Logic inside the GUI modules is still ported faithfully.** Examples are the
  recognisers that parse typed cell input, number display formatting, the expression
  lexers and savers, and completion ranking. That code moves into framework-free TS
  modules with Vitest tests. Only the presentation is rebuilt.

## 1. What we are porting

About 103k lines of main Java in 21 modules, plus about 35k lines of tests in 20 test
modules. Line counts include the 20-line licence header that every file has.
Build-only modules (`anns`, `checkers`, `threadchecker`, `anns-threadchecker`, `buildSrc`)
are Checker Framework plumbing and are **not ported**. TypeScript's strict mode and a few
branded types replace them.

Module layering, bottom to top, from the Gradle dependencies:

| Layer | Java modules | ~Lines | Treatment |
|---|---|---|---|
| L0 | `utility-error`, `utility-functional`, `utility-adt`, `parsers` (25 ANTLR grammars) | 2.6k + 933 grammar | Port |
| L1 | `identifiers`, `utility` | 4.6k | Port (numeric helpers, BigDecimal/Rational, strings) |
| L2 | `types` | 9.6k | Port (DataType, units, TypeExp unification, TypeManager) |
| L3 | `data` | 8.1k | Port (column storage, RecordSet, TableManager, save/load) |
| L4 | `expressions`, `functions` | 20.2k | Port (AST, type checking, evaluation, about 65 functions) |
| L5 | `transformations`, `r-interop` | 9.1k | Port (11 transformations, RDS read/write); R execution moves to webR |
| L6 | `importers`, `exporters` | 5.2k | Port the engines; rebuild the import dialogs |
| G0 | `utility-gui`, `lex-editor-completion` | 8.1k | Rebuild; port completion ranking |
| G1 | `stf` (VirtualGrid 2.5k, DocumentTextField, cell editors) | 9.4k | Rebuild; port recognisers, NumberColumnFormatter and value display rules |
| G2 | `lex-editor` | 8.2k | Rebuild the editor UI; port the lexers, savers, error recording and quick fixes |
| G3 | `table-gui`, `dialogs-non-expression` | 4.2k | Rebuild |
| G4 | `app` (MainWindow, View, TableDisplay, TableHat, dialogs) | 13.4k | Rebuild; port any embedded logic (table placement, text describing transformations, explanations) |

VirtualGrid column widths apply to the whole grid column. Tables placed in the same grid
column share widths, and the web layout must keep this.

Non-code assets:
- `xml/src/main/funcdoc/*.xml` holds the function documentation. XSLT 2.0 turns it into
  HTML help **and into tests**: 237 `<example>`s become `.test` files.
- `xml/src/main/help/*.xml` holds the dialog help.
- `app/src/main/scss/*.scss` holds the styling. It's JavaFX CSS, so it serves as a
  **visual reference and source of design tokens** (colours, fonts, spacing), not as
  something to translate rule by rule.
- `app/src/main/resources/*.properties` holds the UI strings. There are also fonts (OFL),
  preview images, and `data/src/main/resources/builtin_units.txt`.
- `book/` (AsciiDoc) and `tutorials/` are optional. Port them last.

Tests:
- Non-GUI tests are in `tests-basic`, `tests-functions` and `tests-tables`. Most are
  property-based (junit-quickcheck) with a large set of custom generators: `Gen*`,
  `Backwards*` expression makers and `GenNonsense*` transformations. These are **ported
  faithfully**.
- GUI tests are in the 16 `tests-gui-*` modules. They use testjavafx (FxRobot-style
  `clickOn`, `write`, `push(KeyCode…)` and CSS lookups) plus traits from
  `tests-gui-base`, and many inspect TableManager directly. These are **ported at the
  behaviour level**. Each Java test method gets a TS test that runs the same scenario and
  makes the same assertions. The steps are written against the new UI through page
  objects.

## 2. Key technology decisions (recommendations)

### 2a. Engine and infrastructure

| Concern | Java original | Web replacement | Notes |
|---|---|---|---|
| Build/dev | Gradle | **Vite** + npm, TypeScript `strict` | ES modules, `target: es2022` |
| Engine tests | JUnit 4 | **Vitest** (Node) | Decided. |
| Property tests | junit-quickcheck | **fast-check**, plus a `SourceOfRandomness` shim | Generators are imperative (`gen(random, status)`), so we port them almost line by line behind `fc.integer().map(seed => gen(new SourceOfRandomness(seed)))`. Shrinking is lost, which is the same as now since the custom generators don't shrink either. |
| Parsers | ANTLR 4 (Java target) | **antlr-ng** tool + **antlr4ng** runtime | Pure TypeScript, no Java needed at build time. Embedded Java actions and predicates (for example in `MainLexer2`/`MainParser2`) must be rewritten in TS. |
| Numbers | `Long` or `BigDecimal` (which keeps its scale), `MathContext.DECIMAL128` | **Canonical decimals**: one `Decimal` type (decimal.js configured as DECIMAL128), with no significant trailing zeros | Decided in Phase 1. Java's scale only showed in how some computed results displayed (`2.50`); values, equality, ordering and files are unaffected. Java's `pow` algorithm is ported exactly, as is big-math's `log` (Phase 4). See CONVENTIONS.md "Numbers". |
| Rationals | javaSMT `Rational` (only use of javaSMT) | port of that `Rational` over `bigint` | Used for unit exponents. Done in Phase 1. |
| Dates/times | `java.time` | **js-joda** (a port of java.time), wrapped in `src/engine/java/time/JavaTime.ts` | Decided in Phase 2, instead of the originally planned Temporal: js-joda has java.time's classes, `DateTimeFormatterBuilder` and parse/resolve behaviour, so the date code ports line by line. Where it differs from Java (zone-name parsing, some printing), `JavaTime.ts` corrects it using tables extracted from the JDK, checked by golden tests. |
| Immutable collections, equality | Guava `ImmutableList`/`Map`, `equals`/`hashCode` | arrays, JS `Map`/`Set` for primitive keys, and `HashMap`/`HashSet` (keyed by `equals`/`hashCode`) for object keys | JS `Map` uses identity, so any Java map keyed by values, identifiers or types needs `HashMap`. It iterates in insertion order, not Java's hash order: decided in Phase 1, with a check at each ported `HashMap` site for whether the order is observable. Where it is, `HashMap.javaOrder()` simulates Java's table to iterate in Java's order (Phase 2). |
| Threading | FX thread + Simulation thread (758 `@OnThread(Simulation)`) | Single main thread with a **serial task queue** (`Workers.onWorkerThread` → time-sliced queue) | Keep the same boundaries in the API so the engine could move to a Web Worker later. |
| Files | `java.io.File`, native dialogs, autosave | **File System Access API** (Chromium) with upload/download fallback; autosave and recent files in **OPFS/IndexedDB** | Asynchronous; kept behind a `FileService` interface. The engine stays synchronous: it reads a `JavaFile`, whose contents the GUI reads in advance (Phase 3). Charsets are the ones `TextDecoder` supports, under their Java names. |
| Clipboard | AWT/FX clipboard | async Clipboard API | Asynchronous. Copying HTML and plain text both work. |
| Excel | Apache POI | **SheetJS** (`xlsx`, Apache-2.0) | Decided in Phase 6: version 0.20.3, installed from SheetJS's own CDN, since the npm registry's copy is years out of date. The exporter reproduces POI's date arithmetic. |
| HTML import | jsoup | `DOMParser` | Decided in Phase 6: the jsoup behaviour the importer relies on (`text()`, `wholeText()`, charset detection) is in `src/engine/java/Jsoup.ts`. Node tests use jsdom's `DOMParser`. |
| R | runs the `R` executable; RDS parsing is pure Java | Pure Java RDS code is ported directly; **webR** (R compiled to WASM) runs R transformations | webR is a large download, so load it lazily. |
| Function docs/help | XSLT 2.0 (Saxon) at build time | Node build script (XML → JSON), rendered by the app; also **extracts the doc example tests** | Avoids depending on Saxon; browsers only support XSLT 1.0. |
| i18n | `.properties` + ResourceBundle | Load `.properties` at build time into typed lookups | Same keys and strings. |
| Licence | GPLv3 | GPLv3 | This is a derivative work. |

### 2b. GUI

Since we're not copying the JavaFX structure, the framework only has to be good for the
app itself. That app is a keyboard-heavy desktop-style tool: a canvas of tables, a
structured expression editor, about 20 to 30 dialogs, and many popups, menus and
completion lists.

| Concern | JavaFX original | Web replacement (recommended) | Why |
|---|---|---|---|
| UI framework | JavaFX + ControlsFX + WellBehavedFX | **Vue 3** (Composition API, `<script setup lang="ts">`) with **Reka UI** or **Ark UI** headless components | Decided. The project owner knows Vue best, which matters because they'll review all the GUI code and behaviour drift is the main GUI risk. Vue's fine-grained reactivity suits "the engine changed, so update exactly the affected cells". Reka UI and Ark UI provide accessible dialogs, menus, context menus, popovers, combo boxes and tooltips, which is most of what ControlsFX and WellBehavedFX did. Ark UI is built on Zag.js state machines, which also support React and Solid. Reka UI was chosen in Phase 7. **Fallback:** Solid, if the Phase 7 grid prototype shows Vue can't keep up with very large tables. |
| Engine → UI updates | FX properties and listeners | A small **store adapter**: engine listeners increment a per-table or per-column version held in a `shallowRef`, and components read it in a `computed` | The engine stays mutable and framework-free. **Rule:** engine objects are never made reactive (no `reactive()` or deep `ref()` around them; use `markRaw`/`shallowRef`). Vue's Proxies would break `#private` fields and change object identity. A lint rule enforces this where it can. |
| Table canvas (VirtualGrid) | Custom virtualised grid with its own scrolling and floating layers | **One native scroll container.** Tables are absolutely positioned on a shared logical grid of rows and columns (widths shared per grid column). Headers and row labels use `position: sticky`. Each table only renders the rows currently visible (TanStack Virtual or a hand-rolled version). Cells are real DOM, not canvas. | Native scrolling, sticky positioning and the browser's layout replace `SmoothScroller`, `ScrollGroup` and the floating suppliers. Real DOM cells keep accessibility and test selectors. The logical grid model (cell positions, table placement, selection) is ported as pure TS. |
| Cell editing (DocumentTextField) | Custom document and text field per cell | **One active editor overlaid on the cell being edited**, built on an `<input>` or a lightweight CodeMirror instance. It uses the **ported recognisers** for parsing and error highlighting. | Same behaviour, and far less code. |
| Expression/type/unit editor (lex-editor) | Custom token display, caret and completion | **CodeMirror 6** using the ported lexers: tokens become decorations, the completion source uses the ported ranking, savers produce diagnostics, and quick fixes become CodeMirror actions | CodeMirror already handles editing, selection, undo, IME, completion popups and tooltips. |
| Styling | JavaFX CSS from SCSS | Fresh CSS (SCSS or CSS modules), built on design tokens taken from the original SCSS | Matches the look, not the rule structure. |
| GUI tests | testjavafx (FxRobot) | **Vitest browser mode** (Chromium through Playwright) | Decided in Phase 7, after writing the same tests in Playwright Test (which needed a `window.__test` bridge for every check on the engine). Tests mount components and read the engine's objects directly, and the ported generators run in the page. Elements are found by ARIA role or `data-testid`, not by CSS classes copied from JavaFX. |

## 3. Working approach

### 3a. Engine: faithful port
1. **Keep the Java structure.** Each `Foo.java` becomes `Foo.ts` in the matching module
   directory, keeping class and method names, so review is a side-by-side diff. Refactor
   after it works, not during the port.
2. **Layout.** `src/engine/<module>/…` mirrors the Gradle modules, and
   `test/engine/<test-module>/…` mirrors the test modules, with `fixtures/` for the
   `testFixtures` code. dependency-cruiser enforces the Gradle layering, and the engine
   may never import from `src/gui`.
3. **Fixed mapping conventions,** written up in `docs/CONVENTIONS.md`:
   - checked exceptions → `UserException`/`InternalException` classes
   - `@Nullable` → `| null`
   - `Optional` → `T | null`, or an `Optional` class where null is a valid value
   - overloaded methods → distinct names or union arguments
   - Java `switch` over enums → union types with exhaustiveness checks
   - Visitor interfaces → TS interfaces, unchanged
4. **Finish each phase with its tests passing.** A phase is done when the original tests
   for those modules are ported and green. Bugs found in the Java are noted and kept,
   unless the project owner decides to fix them.

### 3b. GUI: rebuild to the same behaviour
1. **The spec is the Java app, its GUI code and its GUI tests.** Before building each GUI
   area, write a short behaviour inventory in `docs/gui-spec/<area>.md` covering:
   - what is shown, and the states it can be in
   - keyboard shortcuts and focus movement
   - mouse interactions and context menus
   - validation and error display
   - edge cases worth noting from the Java code

   Add reference screenshots taken from the Java app.
2. **Pull the logic out first.** Port any non-presentational logic from the GUI module
   into `src/gui-logic/…` (pure TS, faithful port, Vitest-tested), then build the UI in
   `src/gui/…` on top of it.
3. **Port GUI tests per test method.** Keep the Java test names, run the same scenario
   and make the same assertions. Any dropped or changed assertion is justified in
   `PORT-STATUS.md`.
4. **Track progress with a script.** `scripts/port-status.ts` writes
   `docs/PORT-STATUS.md`. It lists engine and gui-logic code per Java file, and GUI code
   per area and per Java test method.

## 4. Phases

Each phase lists what gets built and the original tests that should pass at the end of it.

### Phase 0: Project foundations (done)
- Replace the current scaffold with:
  - Vite + TS (`strict`, ES2022, `moduleResolution: bundler`)
  - Vitest (Node) for engine tests
  - Playwright Test for GUI tests, with a placeholder smoke test that loads the dev server
  - fast-check, ESLint, dependency-cruiser layer rules
  - GitHub Actions CI, including Playwright browser install
- Add an antlr-ng codegen script (`npm run gen:parsers`). Port the grammars, translating
  their Java actions to TypeScript, together with `GrammarUtility` and `Versions`, which the
  grammars need.
- Copy in the `.properties` files, `builtin_units.txt` and funcdoc/help XML, with a record of
  their origin. Fonts, images and SCSS move to Phase 7, which only needs them for the GUI.
  The fonts' OFL licence texts must be added with them.
- Add `scripts/fetch-reference.sh`, which checks out the Java original at the pinned commit
  into `reference/` (gitignored) for side-by-side work, `port-status` and golden values.
- Write `CONVENTIONS.md` and `port-status.ts`.
- Build the test shims:
  - `SourceOfRandomness`, `GenerationStatus`, the `Generator` base class (including
    `doShrink`), and a quickcheck→fast-check adapter
  - JUnit- and hamcrest-style assertions with Java `equals` semantics
  - a bit-for-bit port of `java.util.Random` (`JavaRandom`), which the main code also uses
- Add `scripts/golden/`, which generates expected test values by running Java code on the
  JVM.

**Exit:** CI runs both the Vitest suite and the Playwright smoke test, and the generated
parsers compile.

### Phase 1: Core utilities (L0–L1) (done)
- Port `utility-error`, `utility-functional`, `utility-adt`, `identifiers` and `utility`.
- Build the numeric core: canonical `Decimal` numbers with DECIMAL128 arithmetic, Java's
  `BigDecimal.pow` algorithm and parsing rules, and every `Utility` number helper.
- Write the `equals`/`hashCode`/`compareTo` protocol, `HashMap`/`HashSet`, `Rational`, `Damerau`,
  `JavaProperties` (for the translation files), and the `java.lang` helpers whose behaviour
  differs from JavaScript (strings, doubles, characters, case mapping, Unicode digits).
- Write the serial task queue that replaces `Workers`.
- Check the ports against the JVM with golden tests, including the original number methods on
  4,000 inputs (the only differences are documented `PORT-NOTE`s and Java's platform-dependent
  `Math.pow`, which differs by up to 1 ulp).
- Deferred (marked `PORT-DEFERRED`): `Utility`'s file and storage methods (Phases 6 and 9).

**Tests:** all of `tests-basic`'s test classes (`PropUtility`, `TestIdentifier`, `TestCompare`,
`TestCompleteStringPool`, `PropDAG`) and its number, string and graph generators. `GenDate`,
`GenZoneId`, `GenUnit` and the date/value parts of `TBasicUtil` move to Phase 2, which they need.

### Phase 2: Type system (L2, `types`) (done)
- Port the whole `types` module: DataType, DataTypeUtility, DataTypeValue, TypeExp/TypeCons
  unification, UnitManager/Unit/UnitExp (loading `builtin_units.txt`), TypeManager,
  TaggedTypeDefinition, JellyType/JellyUnit and OutputBuilder.
- Dates and times use js-joda (a port of java.time) through `JavaTime.ts`, which makes zone parsing
  and printing match Java's, using zone tables extracted from the JDK.
- Add `TreeMap`/`TreeSet`, and a Java-order mode for `HashMap`/`HashSet` that simulates Java's
  hash table, for the places where Java's iteration order is observable (saved units, record
  field order, type lookups).
- Build the original Java engine modules on the JVM (`scripts/golden/build-columnal-jvm.sh`) and
  check the port against them: units, unit and type inference (800 seeded cases), type parsing and
  saving, value printing, flexible date parsing and OutputBuilder (`TypesGolden.test.ts`), the date
  formatters, and Java's HashMap order.
- Deferred (marked `PORT-DEFERRED`): `TestUnit`'s `testAs`/`testAsFail` and function values in
  `GenValueBase` (Phase 4, which has `ValueFunction` and `AsUnit`). `GenValueBaseE` and
  `GenValueList` (tests-functions fixtures that need expressions) move to Phase 4.

**Tests:** `PropUnit`, `TestUnit`, `TestGenDataType`, and the type, unit and value
generators, plus the rest of `tests-basic`: `GenDate`, `GenZoneId`, `GenUnit` and the
date/value parts of `TBasicUtil`.

### Phase 3: Data model and file format (L3, `data`) (done)
- Port the column storages, Column/RecordSet/EditableRecordSet,
  Table/DataSource/ImmediateDataSource, CalculatedColumn and TableManager.
- Load and save the `.rec` format, byte for byte the same as Java. Files must
  round-trip between the Java and web versions.
- Done: the whole `data` module.
  - `NumericColumnStorage` keeps two tiers (whole numbers in a `Float64Array`, other numbers as
    decimals) instead of Java's byte/short/int/long/BigDecimal tiers, which were only a memory
    optimisation.
  - Files are in-memory `JavaFile`s (path plus contents, read in advance), and charsets decode
    with `TextDecoder` under their Java names (`JavaCharset.ts`), so the engine stays synchronous.
  - `Platform.runLater` (the FX thread) runs callbacks in a later task.
  - Fixed an antlr4ng difference from Java's ANTLR: a lexer action setting a token's text to `""`
    was ignored, so an empty string literal or a blank line in a saved file's detail block
    loaded wrongly. Every generated lexer now extends `JavaLexer`, which fixes this.
  - `GraphUtility.lineariseDAG` now uses Java's hash order, which decides the order of tables in a
    saved file.
- Cross-compatibility (`scripts/golden/data.sh`, `test/engine/data/DataGolden.test.ts`): the
  original Java `TableManager`, built on the JVM, loads 16 random files saved by the port, plus
  hand-written edge cases, and saves them again. The port saves every file byte for byte as Java did,
  reads Java's files, and fails as Java does on an invalid file.
- Deferred (marked `PORT-DEFERRED`): loading transformations in the tests' `DummyManager` (Phase 5),
  storing `TableManager`'s settings (Phase 9), and the parts of `TFunctionUtil` that need
  expressions (Phase 4).

**Tests:** `PropLoadSaveData`, `PropNumericStorage`, `TestSetValue`, `TestTextFileColumn`
and `PropFiles`, plus a cross-compatibility check that loads `.rec` files saved by the
Java app.

### Phase 4: Expressions and functions (L4), the semantic core (done)
- Port the Expression AST (about 75 classes), parser glue, the saver/loader, TypeState
  and type checking with error recording and quick-fix suggestions, evaluation, and
  ExpressionUtil.
- Port all the built-in functions.
- Write the funcdoc build script: XML → JSON for the in-app docs and completions, and the
  **example extractor that generates tests**.
- Done: the whole `expressions` and `functions` modules.
  - The expression, unit-expression and type-expression hierarchies load through barrel modules
    (`Expressions.ts`, `UnitExpressions.ts`, `type/TypeExpressions.ts`).
  - The function documentation is processed by `scripts/funcdoc/funcdoc.mjs`, a port of the two
    XSLT stylesheets the Java build ran with Saxon. It generates the function details (types,
    synonyms, parameter names) that `FunctionDefinition` loads, and extracts the example tests.
    Its output is identical to Saxon's (`scripts/golden/funcdoc.sh`, `Funcdoc.test.ts`).
  - The logarithm functions use big-math's `log`, which is not correctly rounded, so it is ported
    exactly (`src/engine/java/BigDecimalMath.ts`, MIT licence, notice in the file).
- Checked against the JVM (`scripts/golden/functions.sh`, `FunctionsGolden.test.ts`): 900
  logarithms, digit for digit, and about 600 expressions (every function, the operators, type
  errors, parse errors and random arithmetic), parsed, saved, type checked and evaluated by the
  original classes. The only differences are the bug fixes listed in the test.
- Fixed Java bugs, at the project owner's request (each marked with a `PORT-NOTE`):
  `AddSubtractExpression.constantFold` used the wrong operators and threw
  `IndexOutOfBoundsException` (so `3{m} ^ (1 + 2)` failed to type check), and
  `CallExpression.check` threw `ClassCastException` for a call target that wasn't an identifier.
  `years between` (from 29 February into a non-leap year), `time from hms`, `dateym from ym` and
  `datetimezoned from dtz` let a `DateTimeException` through for invalid input, which crashed
  the evaluation; they now give the user an error. `FunctionDefinition` ignored the type
  requirements in the function documentation (such as Comparable for `maximum`), so a list of
  functions type checked and then failed at run time; they are now applied. `round decimal`
  returned a whole number held as a Java `Long` unchanged, whatever the number of places, but
  rounded one held as a `BigDecimal`; it now rounds every number (`round decimal(15, -1)` is 20).
  Also fixed: an off-by-one condition in `StringWithinIndex`, which is not in use.
- Deferred to Phase 5: `PropRunExpression` (in `tests-tables`).

**Tests:** all of `tests-functions` (`PropTypecheck`, `PropTypecheckIndividual`, the function
tests, `TestUnit`'s `testAs`/`testAsFail`), including the `Backwards*` and `GenExpressionValue*`
generators, and `TestFromDoc` (all the funcdoc examples).

**Milestone:** the expression engine matches Java on every original property and
example test.

### Phase 5: Transformations (L5) (done)
- Port Calculate, Filter, Sort, Aggregate, Join, Concatenate, HideColumns, Check,
  ManualEdit, MultipleTableLookup and RTransformation (R execution stubbed until
  Phase 12).
- Port TransformationManager, saving/loading, and the dependency DAG and recalculation.
- Port the RDS/RData readers and writers (`RRead`, `RWrite`, `ConvertFromR`,
  `ConvertToR`).
- Done: the whole `transformations` and `r-interop` modules.
  - `RExecution` is a stub that fails with a UserException (as Java does without R installed) until
    webR in Phase 12 (`PORT-DEFERRED`).
  - Gzipped R files are decompressed with fflate (synchronous, so the engine stays synchronous).
    `RWrite.writeRData` returns the file's bytes rather than writing a file.
  - Java's `FXUtility.alertOnError_` (from the GUI module `utility-gui`) is `ErrorHandler.alertOnError_`.
  - New Java equivalents in `src/engine/java/`: `BitSet`, `DataStreams` (`DataInputStream` and
    `DataOutputStream` over byte arrays), `javaDoubleToInt`, `javaUtf8Bytes` and `immutableMapBuilderPut`.
- Checked against the JVM (`scripts/golden/transformations.sh`, `TransformationsGolden.test.ts`): the
  original `TableManager` and `TransformationManager` load 32 files generated by the port (data tables,
  then about 120 transformations of every kind, many chained, plus nonsense ones), save them, and write
  the contents of every table.  The port saves every file as Java did and computes the same values,
  errors and error messages (about 10,000 cells).  Real R (where installed) reads the files `RWrite`
  writes, and `RRead` reads R's own (gzipped) files.
- Fixed Java bug, agreed with the project owner: `Utility.compareNumbers` with `EpsilonType.RELATIVE`
  (used only by `PropRunExpression`) said every pair of numbers was equal.  With the fix,
  `PropRunExpression` passes its 2,000 trials, so the bug was not hiding any failures.
- Fixed Java bugs, agreed with the project owner (tested in `test/engine/transformations/BugFixes.test.ts`
  and `test/engine/r-interop/BugFixes.test.ts`): `Check.transformationEquals` compared only the
  expression, so Checks with different check types or source tables were equal (which weakened
  `PropLoadSaveTransformation`); `Join` saved its column names without applying
  renames (so renaming a source column broke the join), and its suggested name used the primary column
  twice; `ConvertFromR.getTaggedTypeForFactors` tried the same type name 100 times, so a factor couldn't
  be imported if that name was taken; `RUtility.dateVector` put a time before 1970 with a fraction of a
  second late by twice the fraction; `TestRLoadSave.testRoundTrip` quoted R's expression as if for a
  shell, so R never rewrote the file (it now does, and the round trip passes).
- `TestRLoadSave` (in `tests-gui-r`) doesn't use the GUI, so it is a Vitest engine test, with its fixtures
  in `test/engine/tests-gui-r/importExport/resources/`.  Its round trip through the R executable only
  runs where R is installed (`PORT-DEFERRED` until Phase 12).

**Tests:** all of `tests-tables` (`PropLoadSaveTransformation`, `PropRunTransformation`,
`PropRunExpression` and the nonsense-transformation generators), and `TestRLoadSave` (RDS parsing
against the `.rds`/`.Rdata` fixtures, and the R round trip).

Carried over from Phase 5:
- Java quirk, matched by the port: a column reference in an Aggregate or Check expression alternates
  between having its table name and not each time the file is saved and loaded.
- `TestRExecution` and the rest of `tests-gui-r` need R, in Phase 12.
- Still open from Phase 4: offers to the project owner, not yet answered: make `years between` from
  29 February into a non-leap year give an answer (treating it as 28 February) rather than the current
  error; and add the full MIT licence notice to `src/engine/java/Damerau.ts` (it only names the licence).
- Still open from Phase 4 (minor): `javaClassName` gives an empty class name for anonymous classes, so an
  internal error such as "Uncomparable types" shows `class ` where Java shows the class name.
- Still open from Phase 4: some `tests-gui-central` tests may be engine-level, like `TestFromDoc` (for
  example parts of `TestExpressionExplanation` and `TestLoadSaveExpression`). Check each when its phase
  comes; a test that doesn't use the GUI goes in `ENGINE_TESTS_IN_GUI_MODULES` in `scripts/port-status.ts`.

### Phase 6: Import/export engines and GUI logic (L6 and gui-logic) (done)
- Port GuessFormat, TextImporter, HTMLImporter (`DOMParser`), ExcelImporter (SheetJS),
  RImporter, and the CSV, HTML, Excel and R exporters.
- Port the non-presentational logic from the GUI modules into `src/gui-logic`:
  - the recognisers (cell input parsing)
  - NumberColumnFormatter and value display rules
  - the expression, type and unit lexers and savers, plus EditorLocationAndErrorRecorder
    and TextQuickFix
  - completion ranking
  - logic for the grid layout model and table placement
- Find and extract any other logic embedded in `app` while doing this.

- Done: the whole `importers` and `exporters` modules, apart from the import dialogs.
  - The importers show their dialogs through the callback interface `ImporterDialogs` (the import
    choices, picking an HTML table, R tables or an importer), which the GUI implements in Phase 11.
    `GuessFormat`'s preview GUI and `ImporterManager`'s file choosers are `PORT-DEFERRED`.
    `ImportChoicesDialog` and `ImporterGUI` are not ported (rebuilt in Phase 11).
  - The exporters return the file's bytes (`exportData(table): Uint8Array`) rather than writing a file.
  - New Java equivalents in `src/engine/java/`: `JavaFXBeans`, `Jsoup`, `StringEscapeUtils`,
    `javaSystemDefaultZone` and `javaCompareToIgnoreCase`.
- Done: the logic of the GUI modules, in `src/gui-logic` (see "GUI logic" in CONVENTIONS.md):
  - `stf`: the recognisers, documents, `NumberColumnFormatter` and `TableDisplayUtility`'s display
    rules; and the grid model: `VirtualGrid`'s layout (moving overlapping tables apart), selection,
    keyboard actions and column widths, `GridArea`, `RectangleBounds` and the cell selections.
  - `lex-editor` and `lex-editor-completion`: the expression, type and unit lexers and savers,
    `EditorLocationAndErrorRecorder`, `TextQuickFix`, `EditorContent` (text, caret, re-lexing, undo),
    the key handling and completion choosing of `EditorDisplay`, and the completion list's ranking
    and selection (`LexCompletionList`, `LexAutoCompleteWindow`, `LexAutoComplete`).
  - `app`: `AppUtility.valueToExpression`. Table placement (`TableManager.getNextInsertPosition`) was
    already in the engine. The rest of `app` is GUI, except its `UndoManager` (backups of saved files),
    which goes with the file handling in Phase 9.
  - Smaller pieces: `utility-gui`'s `Clickable`, and `table-gui`'s `EntireTableSelection`.
- Checked against the JVM (`scripts/golden/importers.sh`, `ImportersGolden.test.ts`): the original
  importers and exporters (with POI, jsoup and commons-text) run on text, HTML and Excel files and
  saved files that the port generates, and the port guesses the same formats and imports, and exports,
  the same (89 cases). Known differences: Excel date-times after 2499 (js-joda's time-zone data has no
  daylight saving after 2499), and class names in some messages (`class X` where Java has
  `class xyz.columnal...X`).
- Milestone: `npm run cli -- <file.rec> <dir>` (`scripts/cli/columnal-cli.ts`) loads a saved file in
  Node, recomputes every table and writes it saved again, the contents of every table and each table
  exported as CSV, HTML, Excel and R. `scripts/compare-with-java.sh <file.rec>...` runs it and the
  original engine (`scripts/golden/java/CliHarness.java`) on any files and compares everything they
  write. On the golden saved files, everything was the same apart from the two known differences
  listed in the script (before the bug fixes below, which add the differences the script also lists).
- New circular imports, as in Java, checked by `test/gui-logic/ModuleLoading.test.ts`: each lexer and
  its saver, and `LexAutoComplete` with `LexAutoCompleteWindow`.
- Fixed Java bugs, agreed with the project owner (tested in `test/engine/importers/BugFixes.test.ts`,
  `test/gui-logic/lex-editor/BugFixes.test.ts` and `test/gui-logic/app/BugFixes.test.ts`; the importer
  golden test lists the inputs they change, with the port's reviewed output in `golden/port-*.txt`):
  1. `Utility.countLines` counted a last line without a newline twice, so a text file that didn't end
     in a newline failed to import (silently).
  2. `TextImporter.makeRecordSet` had no case for a boolean column, so a text file with one failed to
     import (silently). The port adds `TextFileColumn.booleanColumn`.
  3. An HTML or Excel table with two columns of the same name failed to import ("Duplicate column
     names found"); now a repeated name gets a number, as in text files.
  4. `CSVExporter` tripled quotes instead of doubling them, so every text value (written in quotes)
     was read back with two quotes each side.
  5. The CSV and HTML exporters failed on a table with an invalid value; now it is exported as entered.
  6. `ExcelImporter`'s column names after Z were wrong (Z was followed by BA, and names repeated after
     676 columns); now they are Excel's.
  7. `.xls` files were offered for import but couldn't be read (an uncaught exception); SheetJS now
     reads them, and a file that isn't a spreadsheet is ignored like a broken one.
  8. `ExcelExporter` shifted date-times by the system's offset from UTC, and wrote dates before 1900
     (which Excel can't show) as -1; now they are written as they are, and dates before 1900 as text.
  9. `GuessFormat` tested `isDigit(length - 1)` where it meant the last character, so a number column
     where some values lacked the common suffix (such as `%`) was imported as text.
  10. Excel import formatted numbers with `%f`: six decimal places, losing any beyond and adding
      trailing zeros (so the column was guessed to show six). Now numbers are written in full.
  11. The expression editor's `UndoManager` kept undone states after a new edit, and counted undo and
      redo as edits, so redo after an edit brought back undone text.
  12. `AppUtility.valueToExpression` gave a tagged value of a type with type variables (such as
      Optional) "as type" with a list of its type, so unwrapping an Optional column whose inner type
      was such a type, with a default value, made a Calculate with a type error.
  13. Expression completions offered a tag name shared by an even number of types without its type
      name, where it is ambiguous; now only a tag name of one type is offered without it.
  14. Test only: `GenFormattedData` escaped U+2329 and U+232A as HTML 4's `&lang;` and `&rang;`, which
      HTML5 (and jsoup) read as other characters. With 1 and 14 fixed, `PropFormatNoGUI` runs.
  15. `GuessFormat.guessTrim`, which guesses where a text file's header is, counted "%" (and quote
      marks left on values) as punctuation, so in a number column with a "%" suffix on some values,
      or a quoted value, it took a row of data for the header: for "Amount", "5%", "6%", "7", "12%"
      it named the column `C6` and left out "Amount" and "5%". Now "%" counts as part of a number
      (as currency symbols already did) and quote marks are ignored. Of the importer golden files,
      five text files change, each now keeping all its rows and, where it has one, finding its header.
  16. A column with a currency symbol or "%" and a blank such as "N/A" was guessed to be text, as the
      blank lacks the symbol; now it is a number or blank, as a column of plain numbers would be. (So
      one other word among amounts, as in "$5", "blockafter", "1,234", is also taken as the blank.)
  17. A text file's blank with spaces around it (" N/A ") was an invalid value, though guessing and the
      other importers ignore the spaces.

**Tests:** the non-GUI halves of the format tests (`TestFormat`, and `PropFormat` as
`PropFormatNoGUI`), and new Vitest unit tests for each gui-logic module, derived from the GUI tests
that exercise it: `TestNumberColumnDisplay`, `TestCellReadWrite` and `TestDocumentTextField` (in
`test/gui-logic/stf/`), `TestVirtualGridLayout`, `TestKeyboardMovement` and `PropGridOverlap`. These GUI
tests are ported whole, with the editor in place of the screen: all of `tests-gui-type-editor`, and
`TestExpressionEditorSyntaxError`, `…TypeError`, `…Completion` and `TestExpressionQuickFixSyntax` from
`tests-gui-expression-editor-further`. In all, 259 gui-logic tests and 118 importer and format tests.

**Milestone:** the engine is complete and headless. A Node CLI can load a `.rec` file,
recompute everything and export it, and the results can be compared against Java
outputs on real-world files.

Carried over from Phase 6:
- For the GUI phases: what `src/gui-logic` and the engine leave for the GUI to provide (see "GUI
  logic" in CONVENTIONS.md):
  - Hooks to set: `NumberColumnFormatter.measureDigitSizes` (from the real font's digit widths;
    the tests use `DigitSizes(9.6, 8, 4)`), `RecogniserDocument.showErrorAlert`, `DocWindow.setShow`,
    `EditorDisplay.setOpenFurtherDetails` and `ExpressionLexer.getStylesheet`.
  - Interfaces to implement: `VirtualGrid.Display` (Phase 8: the grid's layout, selection, keyboard
    actions and column widths are already in `stf/gui/grid/VirtualGrid.ts`) and `ImporterDialogs`
    (Phase 11: the import choices, and picking an HTML table, R tables or an importer).
  - Phase 10: the editor logic is ready for CodeMirror to sit on: `EditorContent` (text, caret,
    re-lexing, undo), `EditorDisplay.keyTyped`/`keyPressed`/`showCompletions`/`focusChanged`, and the
    completion list's model (`LexAutoComplete`, `LexAutoCompleteWindow`, `LexCompletionList`).
    `TopLevelEditor`'s caret listener (show the completions at the caret unless the move was a
    forced save; gather the errors touching the caret and their fixes) is reproduced in
    `test/gui-logic/lex-editor/EditorHarness.ts` and `typeAndApplyFix`.
  - `app`'s `UndoManager` (backups of each saved file, for undoing a save) isn't ported; it goes with
    saving files (Phase 9, in OPFS/IndexedDB).
- GUI tests already ported at the logic level (in `test/gui-logic/`): all of `tests-gui-type-editor`,
  `PropGridOverlap`, and four test classes of `tests-gui-expression-editor-further`; parts of
  `TestNumberColumnDisplay`, `TestCellReadWrite`, `TestDocumentTextField`, `TestVirtualGridLayout` and
  `TestKeyboardMovement` are in `test/gui-logic/stf/`. Their screen checks (popups, positions,
  rendering) are still to do as Playwright specs in their phases; port-status counts the four
  ported classes and `tests-gui-type-editor` as done.
- Test data for the Phase 7 grid prototype: `test/engine/transformations/golden/input-01.rec` has a
  join of 190,512 rows (`npm run cli -- --max-rows 20 <file> <dir>` loads and exports any saved file
  in Node, with `register-resources.mjs` letting Node run engine code outside Vite).
- The rest of the expression editor tests, which need typing a generated expression
  (`EnterExpressionTrait`), the clipboard or the screen, are left for Phase 10: `TestExpressionEditor`,
  `…Delete`, `…Position`, `…Resolution`, `…Invalid` and `PropExpressionEditor`. The ported editor tests
  also leave their screen checks (popups, underlines, positions) to Phase 10.
- Java order, matched where it is deterministic: Concatenate's "differing types" error lists the
  types in an order that varies between Java runs (a `HashMap` keyed by `DataType`, whose hash
  includes an enum's identity hash); the port uses the order of the golden files.
- Still open from Phase 4: the offers about `years between` from 29 February and the MIT notice in
  `Damerau.ts`; `javaClassName` for anonymous classes; and checking each remaining `tests-gui-central`
  test for engine-level parts when its phase comes.

### Phase 7: GUI foundations, grid prototype, test harness (done)
- **Grid prototype first.** This is the biggest GUI risk. Build a throwaway table canvas
  in Vue using the native-scroll design, fed with real data:
  - several tables, one with 100k+ rows
  - shared column widths and sticky headers
  - keyboard navigation between cells and between tables
  - live updates through the engine store adapter

  Measure scrolling and editing performance. If Vue can't keep up, discuss switching to
  Solid with the project owner.
- App shell: Vue 3 + Reka UI or Ark UI (pick one after building a couple of real
  components in each), the engine store adapter, i18n, fonts and design tokens,
  rendering of help and function docs.
- Copy in the fonts (with their OFL licence texts), images and the original SCSS (for
  reference), and record their origin in `resources/ORIGIN.md`.
- Shared components rebuilt for the web:
  - a dialog frame with the same look as LightDialog
  - a text field that shows errors
  - a list editor that does what FancyList did
  - help boxes, context menus and tooltips
- Test harness on Playwright Test:
  - page objects
  - the `window.__test` bridge
  - fast-check property runs driven from Node
  - behaviour-level replacements for the `tests-gui-base` traits
    (`CreateDataTableTrait`, `EnterTypeTrait`, `FocusOwnerTrait`, …)
- **Compare test approaches.** Write 2–3 representative GUI tests in both Playwright and
  Vitest browser mode, for example one cell-entry test and one property-based test that
  checks values. Compare effort and debugging experience, then confirm or revise the
  choice with the project owner.
- **Decide on browser-reserved shortcuts** (Ctrl/Cmd+N/W/T/Q cannot be captured) and
  record the remappings.

Part A (the evidence for the decisions) is done, and the project owner decided (§6): stay with Vue, use Reka
UI and Vitest browser mode, accept the proposed shortcut remappings (CONVENTIONS.md "GUI"), and look at
running the engine off the main thread soon (before the production grid in Phase 8). The GUI tests now run in
Vitest browser mode (`npm run test:gui`, `test/gui/`); Playwright's test runner and the prototype's
`window.__test` bridge were removed, and at the start of Part B so were Ark UI and the Ark half of the
component prototype. The prototypes were throwaway, in `src/gui/prototype/` (grid, components) with their
scripts in `scripts/prototype/`; they were deleted in Phase 8 step 5 (they are in git history, at
`aa26c28`, with the measuring scripts). Kept from Part A: the fonts, images and SCSS (`resources/gui/`, with
OFL licence files), the design tokens and font faces (`src/gui/styles/`), and the store adapter
(`src/gui/store/EngineStore.ts`).

Part B, in steps (each a checkpoint with the project owner):
1. Remove Ark UI (done).
2. Engine worker (done): `src/gui/engine/`, the worker that owns the TableManager (`EngineHost`), a typed
   request/reply protocol with events (`protocol.ts`; for now: load, save, length, rows, idle, and a
   "tables" event), and the GUI's client (`EngineClient`, with `EngineTablesStore` for Vue). Two transports
   with the same messages: the Web Worker, and an in-page one for GUI tests (messages still go through
   `structuredClone`), so tests can read the engine's objects directly as Java's tests did. Tested in
   `test/gui/engine/`. Left for later phases: editing (Phase 8), the copy of the type information for
   editors (Phases 8 and 10), and the HTML importer, which needs `DOMParser` (not in workers) and so must
   parse on the main thread or without the DOM (Phase 11). The prototypes keep their own engine code.
3. App shell (done): `App.vue` starts the engine (`provideEngine`; components call `useEngine()`), with
   `styles/global.css`; `i18n.ts` (`t()`, and `label()` for menu items: text, mnemonic and shortcut);
   `shortcuts.ts` (Java's accelerators through the ported `FXUtility.getStringAndShortcut`, the remappings,
   matching key events with Cmd on macOS and Ctrl elsewhere, display text, `useShortcut`). The build puts the
   OFL texts and the GPL in `dist/licences/`. Left for Phase 9: what the main window shows, and whether menus
   show mnemonics (the labels keep the index). Left for Phase 13: the main bundle and the worker's each hold
   the whole engine (about 1.3 MB gzipped each).
4. Help and function docs (done): generate the help (Java: `make-help-*.xsl`) and function-doc HTML
   (`funcdoc-*-html.xsl`) at build time, as `gen-funcdoc` does for the function details; a help box and
   a function-doc view.
   - Help (done): `scripts/funcdoc/help.mjs` ports `make-help-indiv.xsl`'s .properties output (checked
     against Saxon's by `scripts/golden/funcdoc.sh`; its HTML pages weren't used by the app), `gen-funcdoc`
     writes them to `src/gui-logic/utility-gui/generated/help/`, `Help.ts` ports `Help.java`, and
     `src/gui/components/HelpBox.vue` rebuilds `HelpBox` (`docs/gui-spec/help-box.md`).
   - Function docs (done): `scripts/funcdoc/funcdocHtml.mjs` ports `funcdoc-indiv-html.xsl` and
     `funcdoc-joined-html.xsl` (all 120 pages checked against Saxon's, ignoring whitespace that HTML
     ignores), `gen-funcdoc` writes them to `src/gui/generated/funcdoc-pages.json` (48 KB gzipped, loaded
     when first shown), and `src/gui/components/FuncdocView.vue` shows them (`docs/gui-spec/funcdoc-view.md`).
     Left for Phase 10: the completion popup and `DocWindow` that use it, and the column and table pages
     that `ExpressionLexer` makes on the fly (`htmlForColumn`, `htmlForTable`).
5. Shared components (done), each with a `docs/gui-spec/` inventory: LightDialog (with ErrorableLightDialog and
   DoubleOKLightDialog), ErrorableTextField, FancyList, context menus and tooltips, built from the Reka
   prototypes, which are then deleted.
   - Dialogs (done): `src/gui/components/dialogs/` (`LightDialog`, `ErrorableLightDialog`,
     `DoubleOKLightDialog`, `ErrorLabel`; `docs/gui-spec/light-dialog.md`).
   - ErrorableTextField (done): the conversion ported to `gui-logic/.../ErrorableTextField.ts`, the field
     in `src/gui/components/ErrorableTextField.vue`, with `StyledText.vue` for StyledStrings
     (`docs/gui-spec/errorable-text-field.md`).
   - FancyList (done): `src/gui/components/FancyList.vue` (`docs/gui-spec/fancy-list.md`), with a Java bug
     fixed (the selection was kept by position across a delete).
   - Context menus and tooltips (done): `src/gui/components/menus/` (menus as data, as `GUI.menuItem`
     etc. make them, and `ContextMenu.vue`), `HoverTooltip.vue`, `AbbrevLabel.vue`
     (`docs/gui-spec/menus-and-tooltips.md`). Left for the phases that need them: menus opened from a
     button (JavaFX `ContextMenu.show(node, …)`) and the menu bar (Phase 9).
   - The component prototypes are deleted.
6. Test helpers (done) in `test/gui/base/` for the generic traits (`FocusOwnerTrait`, `PopupTrait`,
   `TextFieldTrait`, `ListUtilTrait`, `ComboUtilTrait`, `ClipboardTrait`, `ScrollToTrait`). The traits that
   drive tables, types and expressions (`CreateDataTableTrait`, `EnterTypeTrait`, `EnterExpressionTrait`, …)
   come with the phase that builds what they drive (8–10).
   - One module per trait (`focusOwner.ts`, `popup.ts`, `textField.ts`, `listUtil.ts`, `comboUtil.ts`,
     `clipboard.ts`, `scrollTo.ts`), checked by `Helpers.test.ts` against small components. They work
     through the DOM and ARIA roles: a ListView is a `listbox` whose arrow keys move the selection
     (`aria-selected`), a ComboBox a `combobox` whose `aria-controls` list has the items, a dialog an
     element with the `dialog` role. The list and combo components of later phases should behave so.
   - Left for Phase 8: `ScrollToTrait.keyboardMoveTo`, which drives the grid (and F11, the grid's other
     copy key, which `copyToClipboard` presses by default).
   Also: the grid prototype's tests failed now and then when the test files ran in parallel (they share
   the browser's keyboard focus), so `vitest.browser.config.ts` runs them one at a time (also much faster:
   about 10 s, not 3 minutes). `propEnterNumbers` finds cells by their text with `userEvent.click`, which
   can still be ambiguous while a row is re-shown; the helpers should locate cells by their position.

- **Grid prototype** (`/src/gui/prototype/grid/` on the dev server; `?big=N` adds an N-row data table). Vue,
  one native scroll container, tables absolutely placed by the ported `VirtualGrid` (which also does the
  selection and keyboard), rows and columns windowed in blocks of 16, column names and row labels sticky
  (CSS `position: sticky`), widths shared per grid column, a cell editor using the ported recognisers, and
  edits re-running dependents (`TableManager.reRun`) through the store adapter. Measured in Chromium with
  `scripts/prototype/measure-grid.mjs` and `profile-grid.mjs`, on input-01.rec (a 190,512-row join) plus a
  200,000-row data table:
  - Scrolling at 100 px a frame: 60 fps over both tables (at 4× CPU slowdown: mean 22 ms a frame over the join).
    Flinging at 2,000 px a frame: 60 fps over the data table, mean 25 ms over the join. About 1,200 DOM nodes
    whatever the table size.
  - Where the time goes in the worst case (the join, 2,000 px a frame): engine (computing values) 2.6 s, browser
    style and layout 3.5 s, garbage collection 0.8 s, Vue (with its DOM operations) about 1 s, so Vue is about
    12%. **Vue is not the bottleneck; Solid would not help.**
  - Keyboard: 2 ms to handle a key, median 24 ms from key down to paint.
  - An edit that re-runs the join blocks the page for about 270 ms (two long frames), as the engine runs on the
    main thread (Java ran it on a worker thread).
  - Loading a 200,000-row file takes 8.7 s (Java: 1.8 s warm, 2.8 s cold). The profile shows engine costs:
    about 1.1 s constructing `NumberFormatException`s (stack traces), 2–3 s in ANTLR's lexer ATN simulation
    (suggesting its DFA cache is not reused), and about 1.2 s creating a `CharStream` per line.
  - Native scrolling is limited by the browser's maximum element height: 33.5 M px in Chromium (1.4 M rows of
    24 px); Firefox's is lower (about 17.9 M px, 745 k rows). Larger tables would need a scaled-scroll fallback.
- **Worker spike** (`/src/gui/prototype/grid/?worker`, code in `src/gui/prototype/worker/`): the same grid
  with the engine in a Web Worker, which owns the TableManager. The engine ran there unchanged (only the HTML
  importer needs the DOM: `DOMParser` doesn't exist in workers). The GUI sees tables' shapes (`TableInfo`:
  name, position, column names and types) and asks for a table's length and for blocks of 64 rows of cell
  text, which show empty until they arrive (Java showed "Loading..."); edits are sent as text and parsed in the
  worker; a replaced table gets a new version and keeps its place. The worker skips all but the newest two
  fetches per table, so a fling doesn't leave it computing rows out of view. The grid view is shared with the
  synchronous version through `GridTableModel`. Measured with `measure-grid.mjs 200000 1 worker`:
  - Every frame stays at 60 fps in every test, including flinging over the join (before: mean 25 ms) and
    edits that re-run the join (before: two frames of about 130 ms).
  - Rows arrive a mean of 35 ms after being asked for while flinging over the join (15 ms over the data table).
  - Loading the 200,000-row file takes as long (9.6 s) but the page stays responsive (longest frame 33 ms);
    it shows nothing until the whole file is loaded.
  - (Chrome's CPU slowdown applies only to the main thread, so 4× runs don't slow the worker.)
  - What it means for the GUI: every engine call from the GUI becomes a message, so the GUI code can't hold
    engine objects (tables, columns, values, types). The gui-logic that needs engine types (recognisers,
    expression lexers and completion, which use the TypeManager) would either run in the worker, behind
    messages, or keep a copy of the type information on the main thread. The GUI tests could no longer read
    the engine's objects directly, and would need queries sent to the worker.
- **Reka UI vs Ark UI** (`/src/gui/prototype/components/`, removed in Part B step 5 once the shared components
  were built; the table-picking combo box is in git history for Phase 9's PickTablePane): a LightDialog frame (modal, draggable), a column
  context menu with a submenu, a tooltip shown when a label is cut short, and a combo box for picking a table,
  in each. A script (removed with the Ark half in Part B) ran the same 11 keyboard, mouse and ARIA checks on both,
  and both pass all of them (focus trap and return, Escape, staying open on an outside click as Java's
  window-modal dialogs did, typeahead, disabled items, submenus, accent-insensitive filtering). Differences:
  Reka adds 45 KB gzipped for the four, Ark 64 KB; Reka's combo box filters by itself, Ark's needs a collection
  and filter wired up; Ark focuses and positions menus a frame or two after opening (tests must wait) and keeps
  closed submenus in the DOM; Ark needs an explicit Teleport and Positioner per popup. Ark has more components
  (date picker, tree view, splitter, floating panel). The code is the same size (191 and 205 lines).
- **Playwright vs Vitest browser mode** (Playwright's version since removed): the same three tests of the grid prototype (entering a number and
  checking the dependent Calculate, keyboard movement between tables and empty cells, and a fast-check property
  entering 20 random decimals) in `test/gui/prototype/` (Playwright, with a page object and the `window.__test`
  bridge in `src/gui/prototype/grid/testBridge.ts`) and `test/gui-vitest/prototype/` (`npm run test:gui-vitest`,
  `vitest.browser.config.ts`, `tsconfig.browser-tests.json`). Both pass reliably (3 runs each); Vitest takes
  about 4.8 s, Playwright 6 s. Vitest's tests mount the component and read the engine's objects directly (no
  bridge, values compared with `javaEquals`), but share module state (the engine's singletons) between the tests
  in a file, need their own tsconfig, and `userEvent.click(element)` turns the element into a selector by its
  text, which became ambiguous when a dependent table re-rendered the same number (the property test needed a
  wait). Playwright gives each test a fresh page and has CSS locators, but every check on the engine goes
  through the bridge as text. Both record Playwright traces. Only two test helpers use Node APIs
  (`GenFile.ts`, `test/support/charsets.ts`), so the ported generators could run in the browser.
- **Browser-reserved shortcuts.** The Java app's accelerators (`resources/i18n/main_en.properties`): New
  project Ctrl/Cmd+N, Open Ctrl/Cmd+O, Save as Ctrl/Cmd+Alt+S, Close project Ctrl/Cmd+W, Exit Ctrl/Cmd+Q, Undo
  Ctrl/Cmd+Z, Find Ctrl/Cmd+F, Task Manager Shift+Esc; and the grid copies with F11 as well as Ctrl/Cmd+C.
  A page can't capture Ctrl/Cmd+N, W, Q (or T, Tab); F11 is full screen; and Shift+Esc opens Chrome's task
  manager on Windows and Linux.

### Phase 8: Table canvas and cell editing (rebuilds `stf` and `table-gui`) (done)
- Build the production table canvas from the prototype:
  - the logical grid (from gui-logic), native scrolling, sticky headers and row labels
  - row windowing per table, and grid lines
  - table borders and the "hat" area
- Selection: single cell, rectangular, entire table and column. Keyboard navigation
  inside a table, between tables and into empty space, plus actions on empty cells.
- Cell display, using the ported NumberColumnFormatter and display rules.
- The cell editor overlay, using the ported recognisers, with the same caret, commit,
  cancel and error behaviour.

**Tests:** `tests-gui-grid`, `tests-gui-dtf`, `tests-gui-numbers` and
`tests-gui-cell-rw`.

How it fits the engine worker (Phase 7): the grid's logic (the ported `VirtualGrid`, its selection and
keyboard) and the tables' displays (`DataDisplay`, `HeadedDisplay`, `RowLabelSupplier`, `DataCellSupplier`)
run on the main thread, from the worker's "tables" event (each table's position, size, columns and
version) and the rows they ask for. The worker sends each cell as display data: numbers as their digits,
which the main thread lays out with the ported `NumberColumnFormatter` (it depends on the column's width
and the font's digit widths), and other values as their display text and styles (`TableDisplayUtility`'s
`stfStylesFor`). Editing a cell: on commit the editor sends the text, and the worker recognises it (one
source of truth), stores it, and re-runs the dependent tables. (Planned as option B, with a copy of the
column's type on the main thread so the recognisers could run as the user types; but Java's only ran when
the cell lost the focus, so no copy is needed for cells: see step 4.) An edit to a table that has changed
since (a stale version) is refused, and the editor says so.

Steps (each a checkpoint with the project owner):
1. The grid canvas (done) (`src/gui/grid/`), from the prototype: the `VirtualGrid.Display`, native scrolling with
   sticky column headers and row labels, row windowing, grid lines (`VirtualGridLineSupplier`), table
   borders, headers and the "hat" (`HeadedDisplay`: the table name, column names and types, read-only for
   now), row labels (`RowLabelSupplier`, the numbers only; their menus come in Phase 9), and column widths
   (resizing, `calcPrefColumnWidth`). Tests: `TestVirtualGridLayout`.
   - Done: `EngineGrid.vue` (a `GridTableDisplay` per table in the engine's "tables" event), `TableGrid.vue`
     (scrolling, grid lines, Java's resizable column bar with double-click fitting), `GridTable.vue`, and
     `gridWindow.ts` (which rows and columns are on the page); rows are fetched in runs of 16-row blocks and
     kept. `docs/gui-spec/grid.md`; `test/gui/grid/`. The GUI tests now load the global styles
     (`test/gui/setup.ts`). Moved: the table's "hat" and renaming to Phase 9 (they are `TableDisplay`'s, in
     `app`), and moving a table by dragging its header to step 2.
2. Selection and keyboard (done): the selection overlay (`RectangleOverlayItem`), cell, rectangle, column and
   entire-table selections, the keyboard actions (already in `VirtualGrid`), smooth scrolling into view,
   clicking and dragging to select, and actions on empty cells; `keyboardMoveTo` in `test/gui/base/`.
   Tests: `TestKeyboardMovement`.
   - Done: in `TableGrid.vue`, Java's keys, clicks (selecting on a click, as Java did, not by dragging),
     the selection outline, focus loss, and moving tables by dragging their name row (with snapping and
     nudge scrolling); a `setPosition` request tells the engine where tables are (also when the grid moves
     them apart). `keyboardMoveTo` and `keyboardMoveToTableCell` in `test/gui/base/scrollTo.ts` (its
     "Goto row" menu variant is left for Phase 9). Tests: `KeyboardMovement.test.ts` (the port) and
     `GridSelection.test.ts`. Left for Phase 9: what activating empty cells, column headers and row labels
     does (the main window's menus), and "Goto row".
3. Cell display (done): the cell protocol above, the cells (`DataCellSupplier`, the display half of
   `EditorKitCache` and `DocumentTextField`), "Loading..." and error cells, numbers through
   `NumberColumnFormatter` with the real font's digit widths (`measureDigitSizes`), and copying (F11,
   Ctrl/Cmd+C). Tests: `TestNumberColumnDisplay`.
   - Done: the engine sends each cell's text (or an invalid value's text and error position, or the error),
     and each column's editability, number-ness and style classes; `src/gui/grid/cellDisplay.ts` makes the
     cells' documents as `EditorKitCache` did and runs `NumberColumnFormatter` on number columns, with
     digit widths measured from the fonts (`measureDigitSizes`); a `copy` request gives the clipboard
     content (`src/gui/clipboard.ts` writes it). Java showed nothing while loading (its "Loading..." was
     commented out), so neither does this. Tests: `NumberColumnDisplay.test.ts` (the port, less its
     editing half, which is step 4's) and `CellDisplay.test.ts`.
4. The cell editor (done): `DocumentTextField` (caret, selection, keyboard, mouse, scrolling within the cell, the
   error state) on the ported `RecogniserDocument`, the type copy and edit messages above, commit (Enter,
   Tab, clicking away), cancel (Escape), and the dependent tables updating. Tests: `TestDocumentTextField`,
   `TestCellReadWrite`.
   - Done: `src/gui/components/DocumentTextField.vue` (a native textarea with Java's keys on top; expanded to
     350 × 110 while a cell is edited), `src/gui/grid/CellEditDocument.ts`, editing in `TableGrid.vue`, and
     the engine's `canEdit`, `edit` and `deleteCells` requests; errors show in an alert (`alerts.ts`).
     `docs/gui-spec/cell-editor.md`. No type copy after all: Java's `RecogniserDocument` only ran its
     recogniser when the cell lost the focus, so the engine recognises the text when it stores it (the
     copy of the type information moves to Phase 10, for the expression editor). Two Java bugs fixed (in their own
     commit): deleting cells only changed those on screen, and Escape, Enter and Tab didn't end editing a
     read-only cell. Tests: `DocumentTextField.test.ts`, `CellReadWrite.test.ts` and
     `CellEditing.test.ts`, and the editing half of `NumberColumnDisplay.test.ts`; the typing in
     `EnterStructuredValueTrait` is shared from `test/gui-logic/stf/fixtures/textToType.ts`, and
     `keyboardMoveTo` now waits for scrolling to stop (and, for a table cell, its content). Left for Phase
     9: offering a Manual Edit when a transformation's cell is edited (the edit is cancelled meanwhile),
     the "=" guidance, the cells' menu items and hover text, and marking the file as modified.
5. Tidy up (done): delete the grid and worker prototypes (their tests become the production grid's), refresh
   PORT-STATUS, and a `docs/gui-spec/` inventory for each part.
   - Done: `src/gui/prototype/`, `scripts/prototype/` and `test/gui/prototype/` deleted (the prototype's tests
     are covered by `CellReadWrite.test.ts` and `KeyboardMovement.test.ts`), with the store adapter's
     `TableManagerStore` (only the prototype's in-page engine used it). `scripts/port-status.ts` now knows
     where the GUI tests and test helpers are (`GUI_TEST_PORTS`; Vitest `.test.ts` files, and Java method
     names given in brackets in a test's name): `tests-gui-grid`, `tests-gui-numbers`, `tests-gui-cell-rw`
     and `tests-gui-dtf` are all ported, and 8 of `tests-gui-base`'s helpers. The inventories are
     `docs/gui-spec/grid.md` (layout, scrolling, cells, column widths, selection, keys, moving tables) and
     `cell-editor.md`.

### Phase 9: Main window and tables (core of `app`) (done)
- Main window, menus, initial screen, the project file flow (new/open/save/save-as,
  autosave, recent files), data table creation, and adding and removing rows and
  columns.
- The type and unit editors (TypesDialog/UnitsDialog equivalents), comments and table
  highlights.

**Tests:** `tests-gui-tables`, `tests-gui-side`, `tests-gui-type-editor`, and the parts
of `tests-gui-central` that do not need expressions.

Carried over from Phase 8 (each is marked `PORT-DEFERRED` or listed in `docs/gui-spec/grid.md` and
`cell-editor.md`): `TableDisplay`'s parts of the grid (the table's "hat", renaming a table from its name row,
the table and column header menus, row label menus, deleting a table, "Goto row" and flashing the header);
what activating empty cells does; offering a Manual Edit when a transformation's cell is edited; the
guidance when a data cell's text starts with "="; the cells' extra menu items and hover text for cut-off
values; and marking the file as modified after an edit.

**Milestone:** a usable data-entry app in the browser.

Decided by the project owner at the start of the phase:
- Projects live in the browser's storage (IndexedDB), autosaved as Java autosaved its file. Open lists the
  stored projects; a `.clmnl` file comes in by upload and goes out by download. Java's `UndoManager`
  (undo restores the previous save) keeps its backups there too. Saving to real files (the File System
  Access API, Chrome and Edge only) is not planned.
- Adding a column and the Types and Units dialogs need Java's lex type and unit editors, so the CodeMirror
  spike (planned for Phase 10) comes first, and the type and unit editors are built in this phase. Phase 10
  is left with the expression editor.

Steps (each a checkpoint with the project owner):
1. The CodeMirror spike: a throwaway editor over the ported `EditorContent`/`EditorDisplay` and a lexer,
   checking it can match the lex editor's behaviours: its own key handling over CodeMirror's (as
   `EditorDisplay.keyTyped`/`keyPressed`), automatically matched brackets, inline prompts, errors that
   depend on where the caret is (underlines and the error popup), the completion list with a
   documentation side panel, and quick fixes. Then a decision with the project owner: CodeMirror,
   CodeMirror with custom extensions, or a custom editor (risk 7).
   - Done: the project owner chose CodeMirror, as the spike used it, and to fix the Java bug it found. The
     spike (throwaway, deleted in step 2) put CodeMirror over the ported `EditorContent` and `EditorDisplay`:
     the lexer's display text differs from the content (`1+2` shows as `1 + 2`, `@if` gets line breaks and
     indents, the caret can't go inside a keyword), so, as in Java, the content is the model and CodeMirror
     shows its display; every edit and caret move goes to the content. Its 11 tests checked the display,
     matched brackets, caret snapping, Up and Down, word selection, errors and fixes, completions with
     their documentation, paste, undo and an input method (through Chrome's DevTools protocol). Only
     `@codemirror/state` and `@codemirror/view` are needed (82 KB gzipped); CodeMirror's language,
     completion and lint packages aren't, since the ported model does those.
2. The type and unit editors (`TopLevelEditor` with `TypeLexer` and `UnitLexer`; Java: `TypeEditor`,
   `UnitEditor`, `TypeEditorDisplay`), with the screen checks of the ported `tests-gui-type-editor`, and
   `EnterTypeTrait`/`EnterUnitTrait` in `test/gui/base/`.
   - Done: `src/gui/lexeditor/` (`TopLevelEditor.vue` on CodeMirror, with the information popup;
     `LexAutoCompleteWindow.vue`, the completions with the selected one's documentation beside them;
     `TypeEditor.vue`, `UnitEditor.vue`), and `src/gui/components/FixList.vue` (Java's `FixList`, now also
     used by `ErrorableTextField`). The popups are Reka popovers, so they work over a modal dialog. Every
     key stays in the editor except Enter and Tab without completions, as Java consumed them. `docs/gui-spec/lex-editor.md`.
     Java bug fixed (agreed, in its own commit): clicks, and Up and Down (a click 8 px below or above the
     caret), went to the caret position nearest in the text to the point, which could be on another line
     (a click in a multi-line `@if`'s indent went to the end of the line above, and Down from after `@if`
     stayed on the first line); now the nearest on screen. Changed from Java (agreed, in the same commit):
     Tab without completions moves the focus on (Java's did nothing in these editors). Tests:
     `test/gui/lexeditor/TopLevelEditor.test.ts` (18) and
     `EnterType.test.ts` (typing generated types with `test/gui/base/enterType.ts`, the port of
     `EnterTypeTrait`; Java has no `EnterUnitTrait`, `enterUnit` is in it); `write` and `push` are in
     `test/gui/base/keyboard.ts`. Moved to step 4: the screen checks of `tests-gui-type-editor`, whose
     Java tests type into the new-column dialog's type editor. Left for Phase 10: the information popup's
     fade and the middle click hiding the popups, clicks ignored for 400 ms after the completions hide, the
     completion list's group layout (`minCollapsed`), and fixes that are actions.
3. Projects and the windows: the initial screen (`InitialWindow`: new, open, recent), the main window with
   its menu bar (`MainWindow`: Project, Edit, View, Help; remapped shortcuts), the project store
   (IndexedDB: autosave after each change, as `View.save` after `modified()`; the file's column widths;
   `TableManager`'s settings; recent projects; upload and download), undo of the last save
   (`UndoManager`), Close, Save As, Save Copy, About, and marking the project modified after an edit.
   Tests: `TestInitialWindow`, `TestBlankMainWindow`'s `testStartState`, `testNewClick` and
   `testCloseMenu`.
   - Done: `src/gui/App.vue` (a tab shows the initial window, or one project, by `#project=<id>`),
     `src/gui/windows/` (`InitialWindow`, `MainWindow`, the Open, Save As and About dialogs),
     `src/gui/project/` (`ProjectStore` on IndexedDB, `ProjectSession`: View's loading, saving after each
     change, undo, Save As and Save a Copy; `projectLock`: a Web Lock per open project), the port of
     `UndoManager` (`src/gui-logic/app/gui/`), `MenuBar.vue` (Reka's menubar; `MenuEntries` now serves both
     kinds of menu), and `AlertHost.vue` (the alerts, moved out of the grid). The engine's `load` gives the
     file's column widths and `save` takes them, and a `modified` event says when to save. Web-only text is
     in `resources/i18n/web_en.properties`. Decided with the project owner: New and Open from a project
     open another tab (Java: another window), a project open in another tab opens read-only, and Open
     lists the stored projects, with upload and delete; Save As saves under a new name in the storage,
     Save a Copy downloads. Java's Exit is left out (Phase 7), menus show no mnemonics, and menu shortcuts
     don't act while a dialog is open. `docs/gui-spec/projects.md`. Java bugs: fixed (agreed, in its own
     commit), Undo with nothing to undo left writing off, so nothing more was saved; changed (agreed),
     Undo on a project read-only after a loading error made it writable (here Undo does nothing while
     read-only). Tests:
     `test/gui/windows/` (`InitialWindow.test.ts`, `BlankMainWindow.test.ts`: TestInitialWindow and three of
     TestBlankMainWindow's; `Projects.test.ts`), `test/gui-logic/app/UndoManager.test.ts`. Left for later:
     Edit's Settings with `TableManager`'s settings (global, for R: Phase 12), the View menu (steps 5 and 6,
     Phase 11), the checks status bar (Phase 11),
     and Java's file hashes, which ban R in files not saved by Columnal (Phase 12).
4. Creating data tables and columns: activating empty cells (`View`'s new-table menu: a data table here;
   the others, import, transformations, check and comment, as Phase 11 and step 6 add them), the column
   dialog (`EditImmediateColumnDialog`: name, type, default value), `CreateDataTableTrait` and
   `EnterColumnDetailsTrait`, adding rows (the append row), and undo of these. Tests: the rest of
   `TestBlankMainWindow` (new entry table, undo, add column, default value, enter column).
   - Done: the "New…" button in a selected empty cell (`TableGrid.vue`), `NewTableDialog.vue` (only Data
     Entry enabled until the others are built), `EditImmediateColumnDialog.vue` (with the name fields'
     conversions ported to gui-logic), the add-row and add-column arrows of data tables (`GridTable.vue`;
     the table's area includes them, as Java's), and the engine's `typeInfo`, `createDataTable`,
     `addColumn` and `appendRows`, with Java's record-set listener (a structural change re-runs the
     dependent tables, gives the table a new version, and saves; re-run errors come as an `alert` event).
     The dialogs use a copy of the project's types and units on the main thread
     (`src/gui/project/typeCopy.ts`, from `typeInfo`), as planned in §6; the column's type goes to the
     engine as its saved text, and its default value as display text. LightDialog gained
     `closeOnEscape` (Java: `preventCloseOnEscape`), and now decides whether a click was in a control when
     it is pressed (a lex editor re-renders as it gains the focus, so a click on it stole the focus for
     OK). `docs/gui-spec/tables.md`. Java bug fixed (agreed, in its own commit): the warning for a table
     name differing only in case quoted the name twice (`""Foo""`). Tests: all of `TestBlankMainWindow` (its test ignored in Java,
     skipped), and the screen checks of `TestTypeEditorError` and `TestTypeQuickFix`
     (`test/gui/windows/TypeEditorErrorScreen.test.ts`, `TypeQuickFixScreen.test.ts`). Left for later:
     the add-column arrows of Calculate and Aggregate (Phases 10 and 11), pasting into an empty cell to make
     a table (Phase 11, with importing), and the blur over the grid behind the new-table dialog.
5. `TableDisplay`'s parts of the grid: the table's name row (renaming, its menu: delete, and the
   transformations' entries greyed until Phase 11), the column header menus (rename, delete, add
   before/after, change type, sort), row label menus (insert and delete rows), "Goto row" (with
   `keyboardMoveTo`'s variant), flashing the header, the "hat" of transformations (`TableHat`, its text; its
   clickable parts open Phase 11's dialogs), offering a Manual Edit when a transformation's cell is edited
   (if the Manual Edit transformation can be made without Phase 11's dialogs; otherwise deferred to
   Phase 11), the "=" guidance, and the cells' extra menu items and hover text. Tests: `TestTableEdits`,
   `TestRowOps`, `TestTableUpdate`, `PropInsertRemoveRows`, `PropStorageSet`,
   `TestVirtualGridScrollCoordinates`.
   - Done: the table name field (renaming), the table menu (columns shown: collapsed, all, altered, with
     the header's middle click; copy values; export, with Java's exporter list, downloading the file;
     delete), column headers (clicking a data table's column name or type edits it: `editColumn_IDS`, with
     the column dialog's edit mode) and their menu (add before/after, delete, and the recipes: sum,
     average, frequency, sort), row label menus (insert above/below, delete), deleting by key (entire
     table, or a column's name), Goto row (View menu, `GotoRowDialog.vue`), flashing the header,
     reselecting where a deleted selected table was, the hat (`TableHatView.vue`, with Java's placement and
     collapsing; its text ported as `src/gui-logic/app/gui/table/app/TableHat.ts`, made in the engine), Enter
     on the header rows, and hover text for cut-off cells. The engine has the requests for these (`protocol.ts`),
     sends the shown columns only (column indexes are of those shown), and shows the engine's
     `ErrorHandler` errors as alerts. One context menu serves the grid (`tableMenus.ts`); the grid is its
     own stacking context (the hats and row labels were drawn over dialogs). `docs/gui-spec/tables.md`.
     Tests: `test/gui/tables/` (`TableEdits`, `RowOps`, `TableUpdate`: the ports; `TableMenus`: the rest),
     `test/gui/grid/ScrollCoordinates.test.ts` (TestVirtualGridScrollCoordinates, as checks of the native
     scrolling), `test/engine/tests-gui-central/` (PropInsertRemoveRows, PropStorageSet),
     `test/gui-logic/app/TableHat.test.ts`; test helpers `clickTableLocation.ts`, `clickOnTableHeader.ts`,
     `checkCSV.ts`, and the app fixture's `savedFile`. Java bug fixed (agreed, in its own commit): editing a
     column showed the type's default value, not the column's, so OK reset a changed default. Java test
     quirks, ported as they are: `scrollXYBy`'s second loop scrolls sideways with the vertical amounts;
     `TestRowOps`'s `checkVisibleRowData` found no cells (a lookup of `.tableDisplay`), so it only checks the
     row label. Left for later: offering a Manual Edit when a transformation's cell is edited
     (`PickManualEditIdentifierDialog`) and the "=" guidance (it walks through making a Calculate): Phase 11;
     the table menu's Transform and Custom columns, the "Transform type" recipe, and what clicking a hat's
     parts does: Phase 11 (their dialogs); editing Calculate's and Aggregate's columns from their headers:
     Phases 10 and 11; a cell's "Why?" item: Phases 10 and 11 (explanations); highlighting a hat's source
     table while hovered: step 6 (table highlights); R's "Re-evaluate": Phase 12.
6. The Types and Units dialogs (`TypesDialog`, `UnitsDialog`, and their edit dialogs), comments
   (`GridCommentDisplay`), table highlights (`TableHighlights`), and the View menu's other items (find,
   settings). Tests: `TestTypeEdit`, `TestUnitEdit`.
   - Done: the Types and Units dialogs (`src/gui/windows/types/`, their logic ported as
     `src/gui-logic/app/gui/TypesDialog.ts` and `UnitsDialog.ts`), on the View menu: they edit a copy of
     the project's types and units, sent to the engine (`setTypeInfo`, replacing the declared ones) when
     they close. Comments (`GridCommentDisplay.ts`, `CommentView.vue`; the engine's comment requests, the
     comments coming with the "tables" event): made from the new-table dialog, edited, resized from the
     corner, selected, deleted, copied and pasted. Table highlights (`highlights.ts`: Java's
     `TableHighlights`), for now a hat's source table while its name is hovered (SOURCE); SELECT waits for
     Phase 11's table picking. `docs/gui-spec/types-and-units.md`, `comments.md`. Tests:
     `test/gui/windows/TypeEdit.test.ts`, `UnitEdit.test.ts` (TestTypeEdit and TestUnitEdit),
     `test/gui/tables/Comments.test.ts`. `GenUnitDefinition` now only uses letters the unit lexer accepts
     (the browser's Unicode data is newer than the generated lexer's, so it made units that couldn't be
     loaded). Java bugs found and fixed (a separate commit): typing into a comment never reached the comment
     (only pasting set its text), so typed text wasn't saved; and changing a comment's text or size didn't
     mark the project modified. The View menu's Find is commented out in Java; Edit's Settings waits for Phase 12.
     Left for later: picking tables by highlighting (SELECT), Phase 11.
7. Tidy up: PORT-STATUS, the `docs/gui-spec/` inventories, and carry-overs to Phase 10 and 11 here.
   - Done: PORT-STATUS regenerated (`tests-gui-tables`, `tests-gui-side` and `tests-gui-type-editor` are
     all ported, as are the Phase 9 tests of `tests-gui-central`); the `docs/gui-spec/` pages brought up to
     date (`projects.md`, `tables.md`, `types-and-units.md`, `comments.md` are this phase's); what was left
     for later is under Phases 10 to 13 below. `CreateDataTableTrait` and `EnterColumnDetailsTrait`, named
     in step 4, weren't needed: Java uses them only in `TestCreateEditTransformation` and tests of
     `TestTableEdits` that are ignored, so they move to Phase 11.

### Phase 10: Expression editor (done)
- Build the expression editor on the editor from Phase 9 (steps 1 and 2): `ExpressionLexer`'s
  completions with the function documentation side panel (`DocWindow`, and the column and table pages
  `ExpressionLexer` makes), quick fixes, and the function documentation popups.
- From Phase 9 (step 2, `docs/gui-spec/lex-editor.md`): the information popup's fade and the middle click
  hiding the popups, clicks ignored for 400 ms after the completions hide, the completion list's group
  layout (`minCollapsed`), and the error popup's fixes that are actions.

**Tests:** `tests-gui-expression-editor`, `…-delete`, `…-further` and `…-position`.

Already ported headless (in `test/gui-logic/tests-gui-expression-editor-further/`): the logic of
`TestExpressionEditorCompletion`, `…SyntaxError`, `…TypeError` and `TestExpressionQuickFixSyntax`, against
`ExpressionLexer`. Their GUI parts (the underlines and popups showing, clicking fixes and completions) are
left, with the other test classes, which need the GUI throughout.

Decided by the project owner at the start of the phase:
- Java's expression editor tests all reach the editor through the app: New → Transform → Calculate, pick
  the source table, then the column dialog (`EditColumnExpressionDialog`), or by clicking a Calculate's
  column header. So the Calculate path (with picking tables by highlighting, `TableHighlights`' SELECT)
  moves here from Phase 11, and the tests are ported as written, rather than built over a test-only host.
- The editor runs on the main thread, but the tables are in the engine's worker, and `ExpressionLexer`
  checks each edit synchronously against a `ColumnLookup` (the columns and tables it can refer to, their
  types, and suggestions for unknown names). As with the types and units (Phase 9 step 4), the engine
  sends what the editor needs for one column (`MultipleTableLookup`'s answers for it: available columns
  and tables with their types, and its fixes) and the main thread serves the lookup from that.
  Step 1 checks this is enough before the rest is built on it.

Steps (each a checkpoint with the project owner):
1. The expression editor: `ExpressionEditor` (port, and `ExpressionEditor.vue` on `TopLevelEditor`), the
   main-thread `ColumnLookup` from the engine's snapshot, `DocWindow` (the function documentation window
   opened from the completions), and what Phase 9 left in the lex editor (above). Tests:
   `TestExpressionEditorInvalid` (it makes the editor directly), and component tests of the editor over the
   snapshot lookup. Then a checkpoint on the lookup approach.
   - Done: `ExpressionEditor.vue`, over `ColumnLookupCopy` (`src/gui/project/columnLookupCopy.ts`, from the
     engine's `columnLookup` request, `src/gui/engine/columnLookupInfo.ts`): it answers as
     `MultipleTableLookup` does, checked by comparing every answer for each table, source and column
     being edited over tables which recalculate and add columns, depend on each other, or have errors
     (`test/gui/engine/ColumnLookupCopy.test.ts`); the headless editor tests also all pass over it. The
     documentation windows (`docWindows.ts`, `DocWindowHost.vue`), opened by the guide fixes and by guide
     completions (Java opened those in the browser). From Phase 9: fixes which are actions (declaring a
     unit, which the new-column dialog now sends to the engine; showing a guide; moving a Calculate's
     expression, through the dialog's `forceCloseDialog`), the popup's middle click, clicks ignored for
     400 ms after choosing a completion, and the completion list's pinned groups (`LexCompletionList`'s
     scrolling, ported). Port bugs fixed: choosing a completion didn't hide the completions (Java's
     `hide(true)` was left out), and `DocWindow.show` and `EditorDisplay.openFurtherDetails` were never set
     (a namespace's exported variable isn't updated by an assignment inside it, once transpiled). Not
     ported: Java's popup fade (it couldn't happen) and the completion groups' scrolling animation (the
     browser's scrolling is smooth). `docs/gui-spec/expression-editor.md`. Tests:
     `test/gui/lexeditor/ExpressionEditor.test.ts`, `test/gui/expressions/ExpressionEditorInvalid.test.ts`
     (TestExpressionEditorInvalid, ignored in Java, skipped), and a Create unit case in
     `TypeQuickFixScreen.test.ts`. Java bug fixed (agreed, in its own commit): a function's parameter prompt
     (with "show doc") never showed, as it needed the function resolved, which happens after the call is
     built; now each prompt looks the function up when it is shown.
2. The Calculate path: the new-table dialog's Transform (`PickTransformationDialog`: Calculate enabled, the
   others greyed until Phase 11), picking the source table (`PickTableDialog`/`PickTablePane`: typing a
   name, or clicking a table in the grid, with `TableHighlights`' SELECT), the column dialog
   (`EditColumnExpressionDialog`: `DoubleOKLightDialog`, the column name, picking a column by clicking it
   in the grid), the engine's requests to create a Calculate and add, edit or remove its columns
   (`TransformationEdits`), `editAfterCreation`, Calculate's add-column arrow, and editing a Calculate's
   column from its header. Tests: `EnterExpressionTrait`, `BaseTestExpressionEditorEntry`,
   `PropExpressionEditor`, `TestExpressionEditorResolution`.
   - Done: `PickTransformationDialog.vue` (only Calculate enabled), `PickTableDialog.vue` (with Java's
     `AutoComplete`, ported: its logic in `src/gui-logic/dialogs-non-expression/gui/dialog/AutoComplete.ts`,
     the field in `src/gui/components/autoComplete.ts`, `AutoCompleteField.vue`, and on
     `ErrorableTextField`), the grid's picking modes (`src/gui/grid/picking.ts`: tables or columns, with
     the SELECT highlight and its arrow to the dialog), `EditColumnExpressionDialog.vue` (without the side
     pane and recipes, which wait for Aggregate in Phase 11), and the engine's `createTransformation`,
     `calculateColumn`, `setCalculateColumn` and `moveCalculateColumn`; a Calculate's add-column arrows and
     header clicks open the dialog. LightDialog can be non-modal and without a default button (Java's
     `Modality.NONE` and `setDefaultButton(false)`); the grid is now isolated as a whole (its pick pane
     covered the dialogs). The dialog checks the expression it is given, so its names are resolved as the
     Calculate's were (Java's dialog had the Calculate's own expression; here the engine's is loaded from
     its saved text). `docs/gui-spec/transformations.md`, `autocomplete.md`. Tests:
     `test/gui/expressions/` (`ExpressionEditorResolution.test.ts`, the first three of TestExpressionEditor
     in `ExpressionEditor.test.ts`, `PropExpressionEditor.test.ts`, ignored in Java, skipped;
     `CalculatePath.test.ts`), `test/gui-logic/dialogs-non-expression/AutoComplete.test.ts`, and the test
     helpers `enterExpression.ts` (`EnterExpressionTrait`), `expressionEditorEntry.ts`
     (`BaseTestExpressionEditorEntry`) and `doubleOk.ts` (`TFXUtil.doubleOk`).
3. `TestExpressionEditor` (68 tests) and `TestExpressionEditorDelete` (20).
   - Done: `test/gui/expressions/ExpressionEditor.test.ts` (all of TestExpressionEditor; its ignored test
     skipped) and `ExpressionEditorDelete.test.ts` (TestExpressionEditorDelete, each trial in a fresh
     window, as Java's `@Before` ran for each trial). Nothing in the editor needed changing. Fixed on the
     way: the app closed its project storage as it unmounted, under a save still going, which reported a
     save error (only in the tests, which unmount the app; the next test's window showed it); it now closes
     the storage after the project's last save, and the tests' `closeApp` waits for it too.
4. `TestExpressionEditorPosition` (34: caret positions, clicks and double clicks over the display).
   - Done: `test/gui/expressions/ExpressionEditorPosition.test.ts` (its two ignored tests skipped; caret
     centres from CodeMirror's coordinates, and Java's faked double click as a mousedown with a click count
     of 2). From Java, missed in Phase 9: a middle click on the completions hides them (the tests'
     `moveAndDismissPopupsAtPos` relies on it). Java bug fixed (agreed, in its own commit): an invalid type
     or unit in a literal (`type{Optional(Number{m},Text)}`, `type{Number{}}`, `unit{2*m}`) was saved in a
     form its loader couldn't read (`@invalidtypeops` items with commas, which the type grammar didn't
     allow, and whose items Java's loader dropped; a unit's `@INVALIDOPS (…)`, `@unfinished "…"`, whole
     numbers other than 1 and general powers, which the unit grammar lacked), so after saving, the literal
     came back as its saved text (testPos8 and testPos9, which check the display after reopening, failed
     on it). The grammars now have those forms (only `UnitExpression` loads the new unit ones; unit files
     and saved types reject them as before), and an `@INCOMPLETE` type that isn't an identifier loads as
     an invalid one rather than an `IdentTypeExpression`.
5. The GUI parts of the tests ported headless: `BaseTestEditorCompletion` and `AutoCompleteTrait` (the
   completion window), `BaseTestExpressionEditorError` (underlines, the error popup, and `has-error` cells),
   `BaseTestQuickFix` (clicking a fix). The GUI and headless ports both stay; PORT-STATUS counts the GUI one.
   - Done: the bases in `test/gui/base` (`editorCompletion.ts`, `autoComplete.ts`, `expressionEditorError.ts`,
     `quickFix.ts`, with `editorDisplay.ts` for finding the editor), and `ExpressionEditorCompletion`,
     `TypeEditorCompletion`, `ExpressionEditorSyntaxError`, `ExpressionEditorTypeError`,
     `ExpressionQuickFixSyntax` and `ExpressionQuickFixType` in `test/gui/expressions`, their cases taken from
     the headless ports (which share their expected errors and fix classes). Port fix: the completion list's
     rows are inside its 1px border (Java's padding), and the list is placed so their text lines up with the
     completed text (it was 2px left; `checkPosition` allows 1). Java bug fixed (agreed, in its own commit):
     a call with no arguments (`element()`) was saved as `@call function\\list\element()`, which the
     expression grammars (which needed at least one argument) couldn't load; Java only met it when a project
     was reopened, but here the editor's expression goes to the engine as saved text, so the column wasn't
     added (an alert said so), and testFunctionError3b failed on it.
6. Tidy up: PORT-STATUS, `docs/gui-spec/expression-editor.md` (and the other pages), and carry-overs to
   Phase 11 here (Phase 11 then has the other transformations' dialogs, Aggregate's columns, and "Why?").
   - Done: PORT-STATUS regenerated: `tests-gui-expression-editor`, `…-delete`, `…-further` and `…-position`
     are all ported, with `GenInvalidExpressionSource` (`test/gui/expressions/`) and the body of
     TestExpressionEditorInvalid, which stays skipped as Java ignores it ("TODO restore"), though it passes
     here. The `docs/gui-spec/` pages brought up to date (`expression-editor.md`, `lex-editor.md`,
     `transformations.md` and `autocomplete.md` are this phase's). Left for Phase 11 (below): the column
     dialog's side pane and recipes (with Aggregate), and clicking a Calculate's column in its hat (which
     opens the column's dialog, now built), with the hat's other parts.

### Phase 11: Transformation dialogs and the rest of the app (done)
- From Phase 10 (`docs/gui-spec/transformations.md`): the transformation picker's other transformations,
  and the column dialog's side pane and recipes (Aggregate's split-by and recipe buttons).
- Rebuild the dialogs for creating and editing every transformation (sort,
  filter, aggregate/split-by, join, concatenate, hide columns, check, R), plus
  CheckDisplay, ExplanationDisplay, and the import dialogs with their live preview.
- Wire up clipboard import/export.
- From Phase 9 (`docs/gui-spec/tables.md`, `cell-editor.md`, `projects.md`):
  - the new-table dialog's Import File, Import URL, the other transformations and Check, and pasting into an empty cell
    to make a table;
  - offering a Manual Edit when a transformation's cell is edited (`PickManualEditIdentifierDialog`; the
    edit is cancelled meanwhile), and the "=" guidance (`GuidanceWindow`, making a Calculate);
  - the table menu's Transform and Custom columns, the "Transform type" recipe, and clicking a hat's
    parts (their dialogs; a Calculate's columns open the column dialog, built in Phase 10);
  - Aggregate's add-column arrows and editing its columns from the headers (Calculate's are Phase 10's),
    and a cell's "Why?" (explanations);
  - the View menu's Task Manager and the checks pane, and the checks status bar;
  - the test helpers `CreateDataTableTrait` and `EnterColumnDetailsTrait`.

**Tests:** `tests-gui-transformations`, `tests-gui-transformations-create-edit`,
`tests-gui-format`, and the rest of `tests-gui-central`.

Each dialog's transformation is already in the engine (Phase 5), and its edits go to the engine as
Calculate's do (Phase 10 step 2: `createTransformation`, and an edit request per transformation), so the
dialogs edit what the engine sends them and send back the result.

Decided by the project owner at the start of the phase:
- Import URL stays, though a browser can only fetch from servers that allow it (CORS): when one doesn't,
  the error says so.
- The Task Manager stays, listing the engine's queued tasks (`Workers`, in the engine's worker).

Steps (each a checkpoint with the project owner):
1. The headless tests left in `tests-gui-central`: `TestLoadSaveExpression`, `PropLoadSaveExpression`
   (over `ExpressionEditor`), `PropReplaceExpression`, `TestDisambiguate` and `TestExpressionExplanation`,
   with the date and time generators there. They check the engine (and the editor's loading and saving),
   so any Java bugs they find are fixed before the dialogs are built on it. `TestInfrastructure` (it checks
   the JDK's version) is not ported.
   - Done: `test/engine/tests-gui-central/expressions/` (`TestLoadSaveExpression`, `PropReplaceExpression`,
     `TestDisambiguate`, `TestExpressionExplanation`) and `test/engine/tests-gui-central/gen/` (the five
     date and time generators, which no Java test uses); `PropLoadSaveExpression` in
     `test/gui-logic/tests-gui-central/expressions/`, its editing tests loading the expression's editor
     text into an `EditorContent` with an `ExpressionLexer`, as `ExpressionEditor.vue` does. All passed as
     ported: no bugs found. Not ported (marked so in PORT-STATUS): `TestInfrastructure`, and `MatcherUtil`
     (Hamcrest matchers over JavaFX nodes, which `BlankMainWindow.test.ts` does without).
2. Filter and Check, the dialogs of one expression: `EditExpressionDialog`, `EditCheckExpressionDialog`,
   enabling them in the transformation picker, the table menu's Transform (`View.createTransform`), and
   clicking a hat's parts (the source table's `PickTableDialog`, a Calculate's columns, and the expression
   of a Filter or Check). Check's display (`CheckDisplay`), the View menu's checks pane and the checks status
   bar (`CheckSummaryLabel`), and the new-table dialog's Check. Tests: `TestCalculate`, `TestFilter`.
   - Notes from the survey: Check's column lookup is `Check.getColumnLookup` (only the source's columns,
     none for `STANDALONE`, changing with the check type), not `MultipleTableLookup`, so it gets its own
     copy beside `ColumnLookupCopy` (Filter uses that copy as it is). The hat's edit links don't say which
     part was clicked (which Calculate column, say), so each gets a part, for all the transformations,
     though this step handles only the source, Filter's and Check's expressions and Calculate's columns.
     `MainWindow.vue` holds the whole Calculate path; the transformation dialogs move to a component of
     their own rather than adding Filter and Check there.
   - Done: `TransformationDialogs.vue` (the pickers, and Calculate's, Filter's and Check's dialogs, moved
     out of `MainWindow.vue`), `EditExpressionDialog.vue`, `EditCheckExpressionDialog.vue` (and
     `expressionDialogs.ts`, which they share with `EditColumnExpressionDialog.vue`), `CheckLookupCopy`
     (tested against `Check.getColumnLookup`), `ChecksPane.vue`, the status bar, and a Check's display in
     `GridTable.vue`/`GridTableDisplay.ts`. The hat's edit links name their part (`HatEditPart`); the
     engine has `expressionDetails`, `setFilterExpression`, `setCheck`, `createCheck` and `setSource`, and
     `createTransformation` takes Filter and a null position (below the source). Tests:
     `test/gui/transformations/` (`Calculate.test.ts` and `Filter.test.ts`, the ports, and
     `FilterAndCheck.test.ts`).
   - Port gaps fixed on the way: the engine's table displays gave their top left as their bottom right, so
     `getNextInsertPosition` (recipes, Calculate's "make a new calculation" fix, Transform) put the new
     table over the old one; and in the column dialog a Tab in the name moved to the expression before
     the name's completions could take it.
   - Java bugs found and fixed (in their own commit, tests in `test/engine/transformations/BugFixes.test.ts`):
     in `Check.getColumnLookup`, `getPossibleColumnReferences` filtered on the references' table, which is
     always null, so clicking a column in the grid put nothing into a Check's expression; and `getColumn`
     said a column's table could be omitted only when the reference named the source table, so a
     reference by name alone was saved with the table's name (`T\A`), and a Check whose source then
     changed still read the old source.
   - Carried over: clicking a Check's result to show why it failed (step 7, `ExplanationDisplay`); the
     other hat parts' dialogs (steps 3 to 5, R in Phase 12).
3. Sort, Join, Concatenate and Hide columns: `EditSortDialog`, `EditJoinDialog`, `TableListDialog`,
   `HideColumnsDialog`/`HideColumnsPanel`, `SelectColumnDialog`, and the table menu's Custom columns
   (`CustomColumnDisplayDialog`, on the hide-columns panel). Tests: `TestSort`, `TestJoin`,
   `TestHideColumns`.
   - Done: `EditSortDialog.vue` (with `SortPane.vue` and `sortDirection.ts`), `EditJoinDialog.vue`,
     `TableListDialog.vue`, `HideColumnsDialog.vue` (also for Custom columns), and the components
     `PickTablePane.vue` (now also `PickTableDialog`'s), `HideColumnsPanel.vue` and `ListView.vue`; all
     four in the picker and from the table menu's Transform (Join and Concatenate made of no table), and
     their hat parts (Concatenate's toggle, and its tables highlighted while hovered). The grid's picking
     has a `tableOrColumn` kind (for Join). The engine has `transformationDetails` (was
     `expressionDetails`), `setSort`, `setJoin`, `setConcatenate`, `toggleConcatenateMarker` and
     `setHiddenColumns`; `setDisplay` takes the custom list, and `TableInfo` has it (`hiddenColumns`).
     Tests: `test/gui/transformations/` (`Sort.test.ts`, `Join.test.ts`, `HideColumns.test.ts`, the ports,
     and `SortJoinConcatenateHide.test.ts`).
   - Moved to step 4: `SelectColumnDialog`, which only Aggregate's recipes use.
   - Port gap fixed: the table menu's display items didn't clear the custom list of hidden columns (Java's
     do; the header's middle click keeps it).
   - Java bugs fixed (approved; tests in `test/gui/transformations/BugFixes.test.ts`):
     `HideColumnsPanel.addAllItemsToHidden` sorted by the position in the remaining list as it was before
     (not the source's), so columns hidden earlier went first, by name; `EditJoinDialog.pick` took the field
     focused earliest in the last 500 ms, so a column clicked just after leaving a table field went into that
     table field; `TableListDialog` only took a table that was picked, so a name typed without choosing it
     was an error ("Invalid table name") on OK.
   - Port gap fixed: a dialog which opened as another closed returned the focus to nothing when it closed
     (Java's window kept its focus owner, the grid); now the grid has it (`provideDialogReturnFocus`).
   - Port gap fixed: with the grid focused, a menu shortcut which types a character (Alt+Shift+N on macOS)
     started editing instead (Java's accelerators act on KEY_PRESSED, the grid types on KEY_TYPED); now
     the grid gives way to the menu bars' shortcuts (`isMenuShortcut`).
   - Found (not this step's, to investigate): `BlankMainWindow.test.ts`'s `propEnterColumn` fails with seed
     -1024209383 (also before this step): two Decimal zeros compare as different ("comparing "0" against
     "0" result: 58173").
   - Carried over: a table's error's "Edit expression" fix (Java: `TableDisplay.fixExpressionLink`, an
     `EditExpressionDialog` for the expression in error), not yet in the plan: to step 9.
4. Aggregate: `EditAggregateSplitByDialog` and `AggregateSplitByPane`, the column dialog's side pane and
   recipes (`ExpressionRecipe`), Aggregate's add-column arrows and editing its columns from the headers
   (`TransformationEdits.editColumn_Agg`), and the "Transform type" recipe (`PickTypeTransformDialog`).
   Tests: `TestColumnRecipes`.
   - Done: `EditColumnExpressionDialog.vue` has Aggregate's side pane (`AggregateSplitByPane.vue`) and
     recipe bar, whose Sum, Lowest and Highest ask with `SelectColumnDialog.vue` (moved from step 3; grid
     clicks go to it, Java's sub-picker); `EditAggregateSplitByDialog.vue` (the hat's split);
     `PickTypeTransformDialog.vue` and `EnterValueDialog.vue` (unwrapping an Optional). Aggregate is in the
     picker and the table menu's Transform (cancelling its first column removes it); its calculated
     columns' headers, add-column arrows and column menu edit and add columns. The GUI's
     `AggregateLookupCopy` follows `Aggregate.getColumnLookup`. The engine has `setAggregateColumn`,
     `setAggregateSplitBy`, `typeTransforms` (`src/gui/engine/typeTransforms.ts`, from
     `TableDisplay.transformType`) and `createTypeTransform`; `TableInfo.aggregate`. `LightDialog` has
     `okDisabled`. Tests: `test/gui/transformations/ColumnRecipes.test.ts` (the port) and
     `Aggregate.test.ts`.
   - Dropped: `editAggregateSplitBy`'s example split (`calculateExampleSplit`, half a second's search for a
     column with few values), as `AggregateSplitByPane` only used it in a footer that was commented out.
   - Java bugs fixed (approved; tests in `test/gui/transformations/BugFixes.test.ts`): choosing "Whole
     table" in `AggregateSplitByPane` only hid the list, so `getItems` still gave its columns (a split
     Aggregate couldn't go back to the whole table; a blank column left there stopped OK);
     `addColumnBefore_Agg` named the Aggregate (if its name was automatic) after its old split, not the one
     chosen in the dialog; `SelectColumnDialog` copied the compare column into the result column whatever it
     held (its comment says only if blank); `TimedFocusable.getRecentlyFocused` took the field focused
     earliest in the last 250 ms (as `EditJoinDialog.pick` did), so in the column dialog a column clicked
     just after moving to the expression went into the name (the port had always taken the one focused
     last).
5. Manual Edit: `ManualEditEntriesDialog`, offering one when a transformation's cell is edited
   (`PickManualEditIdentifierDialog`), and the "=" guidance (`GuidanceWindow`, making a Calculate). Tests:
   `TestManualEdit`.
   - Done: `PickManualEditIdentifierDialog.vue`, `ManualEditEntriesDialog.vue` (the hat's parts, and
     Edit in the picker and the table menu's Transform, removed if its first dialog is cancelled); the
     "Create edit transformation?" question when a transformation's cell is edited (the engine's
     `transformationEditPrompt` event, alerts with Yes and Cancel: `Alert.onYes`, `DialogButton` "yes");
     the "=" guidance (`GuidanceWindow.vue`, `guidance.ts`, `formulaGuidance.ts`, from the grid's cell
     editor via `TableActions.formulaTyped`). The engine has `createManualEditFromPrompt`,
     `setManualEditIdentifier`, `setManualEditEntries` (`manualEditEntries.ts`), and Manual Edit's
     `transformationDetails`. `LightDialog` has `buttonsCentred`; `AutoCompleteField` has `disabled`; the
     empty cell's button has Java's `id-create-table`. Tests: `test/gui/transformations/ManualEdit.test.ts`
     (the port, with `GenDataAndTransforms.ts`, moved here from step 6) and `ManualEditDialogs.test.ts`.
   - Step 4's fixed: the engine's extent of an Aggregate (`EngineHost.bottomRight`) left out its add-column
     arrows, so a table made to its right could be put on them.
   - Java bugs fixed (approved; tests in `test/gui/transformations/BugFixes.test.ts`): the entries
     dialog's links only went to the entry when an entry was also deleted (the jump was inside `editList`'s
     check for a change); the guidance's "click on an empty cell" step (`EmptyCellSelectedCondition`) went
     on when any single cell was selected; the identifier dialog took a column clicked in any table whose
     name is one of the columns (now only the source's or the Manual Edit's); and `TestManualEdit` gave up
     when the Manual Edit was by row number (it only listed unique keys for a key column), so that case was
     never tested past making it (it now lists every row).
6. `TestCreateEditTransformation` (Aggregate and Check, made and edited through the GUI), with
   `GenDataAndTransforms` (ported in step 5) and the test helpers `CreateDataTableTrait` and `EnterColumnDetailsTrait`.
   - Done: `test/gui/transformations/CreateEditTransformation.test.ts` (the port), with
     `test/gui/base/createDataTable.ts` and `enterColumnDetails.ts` (tested in `Helpers.test.ts`, since
     Java only uses it in ignored tests). Brought forward from step 8, as `CreateDataTableTrait` pastes:
     pasting Columnal's values into an empty cell makes a data table (`MainWindow.vue`'s `pasteIntoEmpty`,
     `EngineHost.pasteTable`, `clipboard.ts`'s `readClipboardRecords`). The split radio buttons have Java's
     `id-agg-split-*` classes. Keys on a focused grid button (an arrow, or "New…") other than Enter and
     Space now go on to the grid, as in Java (they were ignored, so after adding a column by its arrow
     the keyboard did nothing until the grid was clicked).
   - Java test bugs fixed (approved; PORT-NOTEs in the port): `testAggregate` clicked the split list's
     Add after choosing "Each unique value of", which already adds a blank column, so the dialog couldn't
     be OKed; `testCheck` picked from ALL_ROWS, NO_ROWS, ALL_ROWS, so ANY_ROW was never tested (now
     ALL_ROWS, NO_ROWS, ANY_ROW).
   - Found (not this step's, to investigate; it fails the same at step 5's commit):
     `BlankMainWindow.test.ts`'s `propEnterColumn` fails with seed -2117298089: a text value typed onto
     a selected cell (typing starts the edit) loses a character ("󹡒t𘭺e" entered as "t𘭺e", the first
     character outside the Basic Multilingual Plane), perhaps a key arriving before the editor is ready.
   - For step 7: `testCheck`'s last part (clicking a failing Check's result, or Enter on it, shows its
     explanation, `.explanation-flow`) is PORT-DEFERRED in the port.
7. Explanations: `ExplanationDisplay` and a cell's "Why?". Tests: `TestExplanationDisplay` (and the end of
   `TestCreateEditTransformation.testCheck`, step 6).
   - Done: the engine works out an explanation's lines (`src/gui/engine/explanations.ts`: Java's
     `makeString`, `hyperlinkLocation` and `HighlightExpression`, sent as `ExplanationInfo`;
     `EngineHost.explanation`); `src/gui/grid/ExplanationDisplay.vue` shows it in the grid (MainWindow
     holds the one showing). A Check's result is clickable (and Enter on it) when it has an explanation
     (`CheckResultInfo.explainable`), and no longer selects its cell when clicked (as Java's). A data
     cell's context menu has "Why?" (`TableInfo.columnExplainable`, `tableMenus.dataCellMenu`). Tests:
     `test/gui/tables/ExplanationDisplay.test.ts` (the port), `Explanations.test.ts`, and the end of
     `CreateEditTransformation.test.ts`'s `testCheck`.
   - Java bugs fixed (approved; tests in `test/gui/tables/BugFixes.test.ts`): a data cell's menu's Cut
     and Copy did nothing on a cell not being edited (no selection), and Paste showed text it never
     saved (now Copy copies the cell, Cut copies it then sets it to its default, and Paste stores the
     clipboard's text, as an edit; Cut and Paste need an editable column); and only a Check's
     explanation went when its table was removed or changed (a cell's "Why?" stayed after its table was
     deleted).
8. Importing: the import dialog with its live preview (`ImportChoicesDialog`, `ImporterGUI`, rebuilt), the
   new-table dialog's Import File and Import URL, and the rest of clipboard import and export (pasting
   into an empty cell was done in step 6). Tests: `PropFormat`, `TestExportToCSV`.
   - Done: `src/gui/windows/import/` (the import dialog, its grids and area, the URL, importer, HTML table
     and R tables dialogs, and `ImportDialogs.vue`, which shows them); the engine's side in
     `src/gui/engine/importSessions.ts` (registering the importers, as Java's Main; `ImporterDialogs`
     answered through events and methods), with `ImporterGUI.ts` (the choice rows' model) and the
     imports' `getChoices` (Java's `getGUI`). The page parses HTML files (the worker has no DOM, as decided):
     `HTMLImporter.prepareForPicking` and `readTable` run in `PickHTMLTableDialog`, and
     `ImporterDialogs.pickHTMLTable` takes the file and gives the table's cells. Pasting text into an empty
     cell imports it (step 6 had it do nothing). Tests: `test/gui/importing/ImportDialog.test.ts`,
     `test/engine/importers/ImporterGUI.test.ts`, `test/gui/tables/ExportToCSV.test.ts` (the port);
     `PropFormat` is ignored in Java (stubs in `test/gui/importing/PropFormat.test.ts`).
   - Java bugs fixed (approved; tests in `test/gui/importing/BugFixes.test.ts`): "Undo area" and "Reset
     area" didn't remake the preview, so OK then imported the old area; a choice that isn't one of the
     combo box's options showed as the first option, while the choice stayed (now "Other..." with its
     text); the area's left edge could be dragged onto the row numbers (now kept within the data); a
     file's importer was found by extension with case ("DATA.CSV" asked which), though guessing it ignored
     case; a URL's table was named after the temporary file it was downloaded to (now the link's file);
     and a newly loaded original's area was added to the undo chain twice, so the first "Undo area" after
     it did nothing.
   - Not yet (web differences to consider): dragging the area near the edge doesn't scroll; the split
     between the grids can't be moved.
9. Tidy up: the View menu's Task Manager (`TaskManagerWindow`, listing the engine's `Workers` tasks),
   PORT-STATUS, `docs/gui-spec/`, and carry-overs to Phase 12 or 13.
   - Done: `src/gui/windows/TaskManagerWindow.vue` (the View menu's Task Manager, Alt+Shift+Esc; the
     engine's `tasks`), and step 3's carry-over, a Filter's error's "Edit expression"
     (`TableDisplay.fixExpressionLink`: `TableInfo.errorFixable`, the engine's `fixExpression`, and the
     Filter's dialog without its header). PORT-STATUS: TestFX's infrastructure in `tests-gui-base`
     (`FXApplicationTest`, `TAppUtil`, `TFXUtil`, `QueryTrait`, `ScreenshotTrait`,
     `CheckWindowBoundsTrait`) is marked skipped, as Vitest's browser mode and `test/gui/fixtures` replace
     it. `docs/gui-spec/`: `projects.md` (the Task Manager), `tables.md` (a table's error, and stale "Not
     yet"s). Tests: `test/gui/windows/TaskManager.test.ts`, and `FilterAndCheck.test.ts`'s "Edit
     expression".
   - Port gap fixed: an error from counting a table's rows (e.g. a Filter whose expression is in error,
     which Java's Filter only throws once) was only an unhandled rejection in the page, so the table showed
     no rows and no error; now the engine keeps it and the table shows it (Java: `watchForError_`).
   - The two `propEnterColumn` failures found in steps 3 and 6 (seeds -1024209383 and -2117298089) were in
     the test helper `write`: a first character not on a US keyboard (a private-use one that shows as
     nothing, and one outside the BMP) was inserted as text, which does nothing on the grid (it isn't
     editable), so the edit started with the next character. It now sends such a character to the grid as
     the key pressed. Both seeds pass.
   - Carried over to Phase 13: in the import dialog, dragging the area near the grid's edge doesn't scroll
     it, and the split between the original and the preview can't be moved (step 8); the GUI tests seen to
     fail now and then and pass when rerun alone (`testPos11`, `propTestInsertRow`).

### Phase 12: R support via webR (done)
- Lazy-load webR. Replace `RExecution` with a webR backend that uses the ported
  ConvertToR/ConvertFromR code.
- From Phase 9 (`docs/gui-spec/projects.md`, `tables.md`): Edit's Settings (`TableManager`'s settings,
  global, for R), Java's file hashes (which ban R in files not saved by Columnal), and R's "Re-evaluate"
  in the table menu.
- From Phase 11 (`docs/gui-spec/transformations.md`, `tables.md`): the R transformation, disabled in the
  transformation picker, with its dialog and its hat parts' dialogs.

**Tests:** `tests-gui-r`.

Java runs R synchronously: `RTransformation`'s constructor calls `RExecution.runRExpression`, which starts
the `R` executable, passes it the source tables as RDS files (`ConvertToR`, `RWrite`), and reads the result
back (`RRead`, `ConvertFromR`). All of that is already ported except starting R. webR gives its answers
asynchronously, and the engine must stay synchronous (§5, risk 4).

Decided by the project owner at the start of the phase:
- Run, then re-evaluate. `RExecution.runRExpression` answers from results already worked out. When it has
  none, it records the request and fails with a message saying R is running, which the table shows. The
  engine's host (the async edge, as with files) runs the request in webR, stores the result (or R's
  error), and then re-evaluates the transformation as its Re-evaluate does. That run uses the result once,
  so R runs each time Java's would. Tables that depend on the R transformation briefly show an error
  until then. This needs no cross-origin isolation, and works with the GUI tests' in-page engine.
- webR is self-hosted: the `webr` npm package at a pinned version (0.6.1), served with the app and loaded
  only when an R transformation first runs. R packages come from repo.r-wasm.org at run time. Java's
  `RExecution` loads `tibble` first, and installs any package that isn't installed yet. This settles §6's
  open question on webR's download size.
- Edit's Settings is dropped (a web difference): its two settings, the R executable's path and "use
  Columnal's R libraries", mean nothing with webR. `TableManager.getSettings` stays as Java's defaults, and
  View's re-running of R transformations after a settings change goes with it.
- No ban on R in files not saved by Columnal (a web difference): Java's file hashes (`View.checkHashMatch`,
  `recordFileHash`) are not ported, as webR runs in the browser's sandbox. `setBanAllR` is never turned
  on, so `checkROKToRun` never fails. Re-evaluate still unbans and re-runs, as in Java.

Steps (each a checkpoint with the project owner):
1. The webR backend and the headless tests. Start with measurements for the owner: how long webR takes to
   load (cold, and from the browser's cache), how big the download is, and how long installing `tibble`
   takes. Then decide where webR runs: in the engine's worker, or in the page with the engine sending
   requests (also in Node, for the engine tests). Then replace `RExecution`'s PORT-DEFERRED with the
   results store and the list of waiting requests, plus a backend that does what Java's process did:
   - load `tibble` and the requested packages, installing missing ones;
   - write each table as RDS into webR's file system, and read it with `readRDS`;
   - wrap the last line in `saveRDS`, and read the output back with `RRead`;
   - after 300 seconds, give up with Java's "took too long" message, closing webR and starting it again
     (Java killed the process);
   - on an R error, give Java's message with R's output and errors.
   Java started a new R process each time (`--vanilla`), so nothing carried over between runs, but webR
   keeps one R session. Find out the cost of starting webR again for each run, against running in a new
   environment and detaching the packages loaded. Bring the numbers to the checkpoint. Installed packages
   are kept between page loads, in IndexedDB (in Node, in a cache directory), if webR allows it.
   Tests: `TestRExecution` (in Node; installing packages uses the network, as Java's did; `testTimeout`
   takes 5 minutes, as in Java), and `TestRLoadSave`'s third kind of `testRoundTrip` (PORT-DEFERRED until
   now, run where `R` is on the PATH), now through webR.
   - Measured (Chromium, served locally; webR 0.6.1, R 4.6.0): webR's files are 21.9 MB (`R.wasm` 18.7 MB),
     about 13.4 MB gzipped; `tibble` and its 9 dependencies are 5.2 MB from repo.r-wasm.org (`digest`
     0.2 MB, `stringr` 18.4 MB, mostly `stringi`'s ICU data). Starting webR takes 1.1–2.0 s in the page and
     1.8–3.1 s in a worker; installing `tibble` takes 1.3–2.1 s, and loading it 1.2–1.7 s: about 4–6 s before
     the first R transformation's result. In Node: 4 s, 7 s and 7 s. Packages installed into a library
     on IndexedDB load after a reload with no network. Keeping runs apart by detaching takes about
     0.01 s; restarting webR takes about 5 s, plus reloading `tibble`.
   - Decided by the project owner from these: webR runs with the engine (in the app, a worker started
     from the engine's worker; in GUI tests, the test page; in engine tests, Node); runs are kept apart by
     detaching the packages each attached, emptying the global environment, and putting back the options
     and working directory (the namespaces loaded stay loaded).
   - Done: `RExecution` (the stored results, used once, the waiting requests, `runWaiting`, and
     `runRExpressionNow` for tests, which waits for R as Java's did; `RunningException`, "Running R...");
     `WebRSession` (webR loaded with `import("webr")` when first needed; one run at a time; Java's R
     script, with `.columnal_install` for `install.packages`; the library at `/columnal-lib`, mounted on
     IndexedDB in the browser or a directory in Node; Java's 300-second timeout, closing webR; R's output
     and errors as R's console gives them when reading from stdin, as Java's process did: a line at a
     time, deferred warnings, "In addition:", "Calls:", long calls wrapped, syntax errors, "Execution
     halted"). `scripts/webrFiles.ts` serves webR's files at `<base>webr/`, untouched (Vite's transforms
     break webR's worker), in the dev server and the GUI tests, and copies them into the build (50 MB,
     only downloaded when R runs) with webR's licence (`licences/webR-LICENSE.md`; webR's binaries are
     GPLv3). Tests: `test/engine/tests-gui-r/importExport/TestRExecution.test.ts` (the port; with
     `fixtures/webR.ts`, keeping installed packages in `node_modules/.cache`), `TestRLoadSave`'s third kind
     of `testRoundTrip`, `test/engine/r-interop/RExecution.test.ts`, and `test/gui/r/WebR.test.ts` (webR
     served, and packages kept in IndexedDB, in Chromium).
   - Found in webR (not reported, as decided by the project owner): an integer literal too big for an
     integer, such as `4611686018427387904L`, gives the integer 2147483647, where R gives a double (with a
     warning); only the parser is wrong (`as.integer` is right). `testSimple4` writes its literal without
     the `L`, which gives the double Java's R gave (PORT-NOTE there). Its expected value is also changed,
     from 4611686018427387900 (Java's `Double.toString` before Java 19) to 4611686018427388000 (Java 19 on,
     which the port follows).
   - Differences from Java: on a timeout, the message has no output or errors (R's are only collected when
     it finishes); `captureR` fails in the browser and installing straight into IndexedDB fails, so neither
     is used.
   - For step 2: configuring `WebRSession` (the URL of webR's files, and the IndexedDB library) in the
     engine's worker and the in-page engine. For Phase 13's deployment: webR's binaries are GPLv3, so the
     site should say where their source is (webR's GitHub release).
2. Running R in the app. The engine host runs waiting R requests after each operation (load, edit,
   Re-evaluate), then re-evaluates the transformations that asked. The table shows that R is running, the
   Task Manager lists the run, and requests for a project that has since closed are dropped. Also R's
   "⭮ Re-evaluate" in the table's name row (Java: `HeadedDisplay`, `getReevaluateOperation`, "Re-evaluating
   <table>" at `FETCH` priority, alerting "error.evaluating.r" on failure). Check that the engine tests that
   make R transformations (`GenNonsenseRTransform`, the load and save properties) pass as before: R's
   result never affects what is saved. Tests: a project loaded with an R transformation (with sources, and
   one R transformation depending on another), editing a source table re-running R, Re-evaluate, and an R
   error shown in the table.
   - Done: `EngineHost` runs R when an R transformation is added waiting for it (`RTransformation.isWaitingForR`,
     a PORT-NOTE): after the operation, it runs the waiting requests (`RExecution.runWaiting`), then
     re-evaluates the R transformations waiting (their `getReevaluateOperation`), which re-runs what
     depends on them, until nothing is waiting. `RExecution.runWaiting` runs after any run already going,
     so an engine whose requests another took (GUI tests have several in one page) still gets their
     results; results never taken are dropped once there are 20 newer (replacing `discardResults`). The
     engine configures `WebRSession` (webR's files at `<base>webr/`, packages kept in IndexedDB).
     `TableInfo` has `rRunning` and `canReevaluate`; the engine has `reevaluate` ("Error evaluating R");
     the name row has "⭮ Re-evaluate", which the grid leaves to handle its own clicks; "Running R..."
     shows in the header's colours; the Task Manager lists "Running R for <table>" (FETCH) while R runs.
     The engine's `idle` doesn't wait for R (the expression editor waits for it before copying the
     types, and R can take minutes); tests use `EngineHost._test_whenRDone`. A project closed while R
     runs drops its requests with its worker. Tests: `test/gui/r/RunningR.test.ts`, and
     `test/gui/engine/EngineClient.test.ts`'s R in the worker (webR in a worker started by the engine's).
   - Port gap fixed: a table's error lost its line breaks (Java's `TextFlow` kept them).
   - Found: clicking a table's error showed it in a dialog (Java: `ErrorDetailsDialog`), which R's long
     errors need most (to step 3, as decided by the project owner).
   - Java bugs fixed (approved; in their own commit, tests in `test/engine/r-interop/BugFixes.test.ts`):
     `RRead` read R's compact ("ALTREP") vectors wrongly. It ignored their attributes, so a sorted Date
     vector (a wrapper with the class) came back as numbers, and a factor as numbers. It read a wrapped
     integer vector as its wrapper's whole state (a list), and a compact integer sequence as doubles. It
     read a deferred string (what `as.character` of numbers gives) as the text "Unsupported
     base#deferred_string", and didn't read `compact_realseq`, `wrap_logical` or `wrap_string` at all. A
     deferred string's text is now R's `as.character` (`RRead.realToString`: R's `scientific` and
     `formatReal`), checked against webR by `test/engine/r-interop/RAsCharacter.test.ts` with values from
     `scripts/golden/r-as-character.mjs`. The exception is below about 1e-290, where webR shows fewer
     digits and the port shows 15. R builds differ in the last digit here (native R works in long
     double, which on this Mac is a double; webR's is quad precision).
   - Found (not this step's, to investigate): in a full engine run, `PropLoadSaveExpression`'s
     `testLoadSaveReal` failed once (seed -1364263045) to parse a saved expression ("Unexpected (" after
     `@call function\\core\as type`), which parses on its own, and which the seed doesn't reproduce, in
     the test alone or its file; so something an earlier test leaves behind matters.
3. The R transformation's dialog: `EditRTransformationDialog` (the packages field, `.r-package-field`, with
   the prompt "None"; the list of tables, each a `PickTablePane` in a `FancyList`; the expression's text
   area, focused first, with the whole expression selected when asked; clicking a table or column in the
   grid inserts its R name into the expression, or picks it in a table field). Also: a table's error's
   details (Java: clicking it shows `ErrorDetailsDialog`, from step 2), enabling R in the
   transformation picker and the table menu's Transform, and the hat's "Run R expression <expression>"
   link (`TableHat.editR`, unbanning, renaming if the name was automatic, "error.editing.r.transformation").
   Tests: `TestRTransformation`, ported. Java uninstalled `digest` first, to check that installing works;
   here, the cached packages are cleared first. Plus the dialog's own tests.
   - Done: `src/gui/windows/EditRTransformationDialog.vue` (the R names to insert follow the tables' columns,
     from the engine's `columnLookup`, fetched again when the tables change; its links take the focus so
     that the dialog doesn't take a press on them as dragging it); R in the transformation picker and the
     table menu's Transform (made of no tables, as Java's), and the hat's link. The engine has R's
     `transformationDetails` and `setR` (unbanning, then the edit), and makes R (`createTransformation`'s
     "runr"). A table's error's details: `src/gui/windows/ErrorDetailsDialog.vue`, from clicking the error
     (`TableActions.errorDetails`); `LightDialog` has an `otherButtons` slot (JavaFX's ButtonData.OTHER, on
     the left), for its Copy. Tests: `test/gui/r/RTransformation.test.ts` (the port: `digest` is removed
     from Columnal's library first, as Java removed it from R's; R gives Java's hash) and
     `test/gui/r/EditRDialog.test.ts`.
   - Java bugs fixed (as Concatenate's table list's, approved in Phase 11; tests in `EditRDialog.test.ts`):
     the source tables' fields took only a table picked, so a name typed without choosing it was kept as
     the field's previous value; and the error for a table name that isn't valid showed "null" in place of
     the name.
   - Found (not this step's, to investigate; it fails the same without this step's changes):
     `CreateEditTransformation.test.ts`'s `testAggregate` fails with seed -797667080 (`{ seed: -797667080 }`
     reproduces it): the split values of an Aggregate split by two columns, one Boolean, come out in a
     different order from the test's ("Source 0 Split row 0 comparing ...").
   - Seen once, in a full GUI run: the browser's connection closed during `UnitEdit.test.ts` (which passes
     alone), and the run stopped after 18 files; the run after was complete.
4. Tidy up: `docs/gui-spec/` (the R dialog and hat parts in `transformations.md`; Re-evaluate and R's
   states in `tables.md`; Settings and file hashes as web differences in `projects.md`), PORT-STATUS
   (`EditSettingsDialog` and the hash functions marked skipped, the `tests-gui-r` ports), §6, and
   carry-overs to Phase 13.
   - Done: `projects.md`'s web differences have Edit ▸ Settings and the file hashes (what Java did, and
     why neither applies); `tables.md` no longer has R's hat parts as not yet done. PORT-STATUS has
     `EditSettingsDialog` skipped (`scripts/port-status.ts`), `tests-gui-r` complete, and `TableManager` and
     `TableHat` no longer with parts deferred (their PORT-DEFERREDs became PORT-NOTEs on the settings
     and `setBanAllR`, or went, as R's hat part is done). The hash functions are in `View.java`, which is
     rebuilt rather than ported, so PORT-STATUS has no line for them; `projects.md` records them. §6 has
     where webR runs and how runs are kept apart.

**Carried over to Phase 13** (listed there too): the GPLv3 notice for webR's binaries on the deployed
site; R in the cross-browser testing and in offline support; and the test failures found in this phase
(`testAggregate` with seed -797667080, `testLoadSaveReal` once in a full engine run, and the browser's
connection closing during a full GUI run).

### Phase 13: Polish and release
- Performance profiling on large tables (the engine already runs in a Web Worker, as decided after Phase 7's spike).
- From Phase 11 (`docs/gui-spec/importing.md`): in the import dialog, scrolling when the area is dragged
  near the grid's edge, and a movable split between the original and the preview.
- The GUI tests that fail now and then but pass when rerun alone (`testPos11`, `propTestInsertRow`).
- Accessibility audit, PWA/offline support, and cross-browser testing (Chrome, Firefox,
  Safari).
- Deploy as a static site (for example GitHub Pages).
- Port the book and tutorials.
- From Phase 9: the blur over the grid behind the new-table dialog.
- From Phase 12:
  - Deployment: webR's binaries (served with the app, `scripts/webrFiles.ts`) are GPLv3, so the site
    should say where their source is (webR's GitHub release, v0.6.1); `licences/webR-LICENSE.md` is
    copied into the build.
  - Cross-browser testing includes R: webR has only been run in Chromium (and Node). Check that a worker
    started from the engine's worker loads webR, and that packages are kept in IndexedDB, in Firefox and
    Safari.
  - Offline support: R needs webR's files (50 MB, `<base>webr/`) and the packages from repo.r-wasm.org.
    Packages already installed load from IndexedDB with no network; decide whether a PWA caches webR's
    files, or R stays online-only.
  - To investigate: `CreateEditTransformation.test.ts`'s `testAggregate` fails with seed -797667080 (the
    split values of an Aggregate split by two columns, one Boolean, come out in a different order from
    the test's); `PropLoadSaveExpression`'s `testLoadSaveReal` failed once in a full engine run (seed
    -1364263045, not reproduced alone: something an earlier test leaves behind matters); in one full GUI
    run, the browser's connection closed during `UnitEdit.test.ts` and the run stopped after 18 files.

**Tests:** the whole suite, in each supported browser.

Decided by the project owner at the start of the phase:
- Supported browsers: Chrome, Firefox and Safari. The GUI tests run in Chromium, Firefox and WebKit
  (Playwright's), and R is checked in each.
- Fully offline: the app is a PWA whose service worker caches the app's files and webR's, so it opens and
  runs R with no network. Only R packages not yet installed need the network (installed ones are kept in
  IndexedDB).
- The book and tutorials are ported (not only linked).
- Order: polish and test first, then the owner tries the production build locally, then it goes on
  GitHub Pages.

Steps (each a checkpoint with the project owner):
1. Test health. Investigate and fix the failures found in Phase 12 (`testAggregate` with seed
   -797667080, `testLoadSaveReal`'s failure in a full engine run, the browser's connection closing in a
   full GUI run) and the flaky tests (`testPos11`, `propTestInsertRow`). Java bugs found go to the owner,
   as before. Done when full engine and GUI runs pass twice in a row.
   - CI (found from the owner's report): every push since 8 November failed at `depcheck`, so CI skipped
     the engine tests, the build and the GUI tests (they last ran on 5 November). Five imports took
     classes of the expression hierarchies straight from their modules rather than through their barrels
     (`Expressions.ts`, `UnitExpressions.ts`, `TypeExpressions.ts`); fixed.
   - `testAggregate` with seed -797667080: a Java bug in `Aggregate`'s column lookup (fixed, approved by
     the owner; in its own commit, test in `test/engine/transformations/BugFixes.test.ts`). A split column
     named by the source table was taken from the source table, so each group got the source's row of
     the same number, not its split value. Java saves a grouped column named by the source table, so it
     happened in Java after saving an Aggregate with no split and then splitting by a column it used. Here
     it also happened from the column dialog: an expression entered before choosing the split is sent to
     the engine as text, which names the source table (where Java passed the editor's expression, with
     the names as typed). Now such a reference is the Aggregate's own split column.
   - `testLoadSaveReal`'s parse failures (in 3 of 3 full engine runs, never in 7 runs of its file alone,
     and not reproduced by its seed): antlr4ng's prediction cache, shared by all the parsers of a
     grammar, goes wrong, so a valid saved expression fails to parse (the parser takes `function` in
     `@call function\\list\element(...)` as an identifier with no namespace). The same text parses
     once the cache is cleared (`clearDFA`). The app's engine would meet it too, in a long session, as
     a project failing to load or an edit failing. antlr4ng 3.0.16 is the latest; its hashing has a
     fixed seed and nothing weakly held, so the cache's state depends only on the parses before, which
     weren't found. Worked around in `Utility.parseAsOne` (a PORT-NOTE): a failed parse is tried again
     with a cache of its own, and if that succeeds the shared cache is cleared (and it is logged); a
     genuine syntax error fails both times. Test: `test/engine/utility/ParseAsOne.test.ts`. The cause in
     antlr4ng is not found; reporting it upstream needs a reproduction, and the owner's go-ahead. No
     reproduction yet: each test file runs in its own process, and the cache's state comes from all the
     file's parses (`testLoadSaveNonsense`'s, whose seed is random, then `testLoadSaveReal`'s), so the
     seed printed doesn't reproduce it. Seen in 4 of 10 full runs (the 3 today while GUI tests also ran;
     none in the 5 after), and in none of 22 runs of the file alone with both seeds recorded.
   - Not seen again (so not investigated): `testPos11`, `propTestInsertRow`, and the browser's connection
     closing during a full GUI run. To watch for in later full runs; record the seed if one fails.
   - Result: five full engine runs in a row passed (2985 tests) after the safeguard, two full GUI runs
     in a row passed (640 tests, 34 minutes each), and CI passed on every step (45 minutes; first time
     since 5 November).
   - Later (2026-12-16, after step 7): CI's Node test job ran out of memory (4 GB) in
     `PropLoadSaveExpression`. The cause was the expression grammar's operator rules, as in Java: each
     began with its first operand, so choosing an operator (or none) meant ANTLR's prediction looked
     past the whole first operand, at every level of nesting, caching what it saw in the shared
     prediction cache, which only grew. `GenExpressionValueBackwards` makes expressions of up to 43,000
     characters: one took 3.9 s to parse, needed up to 330 MB while parsing, and left 89 MB in the cache
     (looking up to 5,904 tokens ahead). With the owner's go-ahead, first tests of what the grammar
     accepts and rejects (`test/engine/parsers/ExpressionGrammar.test.ts`, 1,075 cases: each pair of
     operators, each operator in each place, malformed text; checked against four broken grammars, one
     of which, `/` chaining, all 1,638 older expression and function tests passed), then the grammar
     left-factored (a port change, `ExpressionParser2.g4`): `topLevelExpression : expression
     operatorRest?`, each operator's rule holding what follows the first operand, compiled in
     `CompileExpression2.visitTop`. That expression now parses in 41 ms and leaves 3 MB, looking at
     most 3 tokens ahead (tested); `testLoadSaveReal` takes 1.9 s and 0.4 GB (was 10–16 s and up to
     1.6 GB). One golden output differs, in the token type a parse error gives (`FunctionsGolden`'s
     known differences). The old version's grammar (`ExpressionParser.g4`, for files saved by early
     Java versions) is unchanged. Left: `testEditNonsense` still peaks at about 1.2 GB, briefly, in the
     editor's lexer (`ExpressionLexer`, not ANTLR), and `Utility.parseAsOne`'s safeguard against the
     cache going wrong stays, though the cache is now far smaller.
   - Later (2026-12-22, asked by the owner): tests for what was untested or barely tested, found by a
     coverage run (V8 coverage of the engine and GUI runs, not kept). GUI: the Average, Frequency and
     Sort recipes; the expression editor's documentation window (dragged, closed) and its completion
     list's Page Up, Page Down and Up; each error of the unit and type dialogs; the grid's Home, End,
     Page Up and Page Down (with Shift), and Delete on a column's name (`GridKeys.test.ts`); export to
     HTML, Excel and R through the table's menu, reading each file back (`Export.test.ts`); a VERSION 1
     file opened, shown and saved as VERSION 3, and the keyboard in the project lists. Engine: files of
     the old versions (VERSION 1 and 2, with the old expression syntax, which no test loaded), written
     by hand in `test/engine/transformations/golden-handwritten/`, loaded, computed and saved as Java
     does (`scripts/golden/transformations.sh` runs Java on them); the Excel export of every
     importers golden table checked cell by cell against the stored export, which found those exports
     stale (from before Phase 6's bug fix 8, Excel's dates and times, in 3447ccc), so they were
     regenerated (with `TZ=Europe/London`); Optional columns, with missing
     values, to R and back (`test/engine/r-interop/OptionalColumns.test.ts`). Found: (1) the golden
     harnesses run Java 21, but Columnal targets Java 17, and Java 19 changed how a copied `HashMap`
     sizes its table, so the order of 3, 6, 12, … entries can differ (the port follows Java 17; the
     hand-written VERSION 1 file has four calculated columns to avoid it); building the reference for
     17 would settle it. (2) `scripts/golden/importers.sh` deletes the hand-reviewed `port-*.txt`
     files with the rest of its directory; restore them after running it. (3) The grid's Page Up within
     a page of the top, and Delete on a column's type, do nothing, as in Java.
   - Java bugs fixed (four approved; the fifth found while fixing the first, the same cause; in their own
     commit, tests in `test/engine/r-interop/BugFixes.test.ts`), all in sending a table to R (an R
     transformation, or an .rds export): (1) a factor (tags without values, such as iris's Species)
     had its "levels" attribute named by a string, not a symbol, and no class, so R had plain
     integers; (2) `RWrite` marked no vector as an object but a data frame, so R's built-in generics
     ignored a vector's class (`as.character` of a date or factor gave numbers, `[` dropped the class);
     (3) a date-time without a zone went as a Date of fractional days (R showed only the day, and it
     came back nanoseconds out), now a POSIXct in seconds with no time zone, and each R run starts
     with `TZ` set to UTC (not in Java, whose R had the computer's zone; webR has the browser's), the
     zone `ConvertFromR` already read such a POSIXct in; (4) in an Optional column, a date-time with a
     zone lost it (it went as a date-time without one); (5) a missing value in an Optional number,
     date or time went as NaN, not R's NA. An .rds export opened in R elsewhere shows a date-time
     without a zone in that R's zone. `scripts/compare-with-java.sh` lists these as known differences.
2. Cross-browser. Run the GUI tests in Firefox and WebKit too (Vitest's browser `instances`), and fix what
   differs: in the app, or in a test only where the browser's own behaviour differs (noted in the test).
   Includes R (webR in a worker started from the engine's worker, packages in IndexedDB), the clipboard,
   keyboard shortcuts (CONVENTIONS.md "GUI"), fonts and the grid's layout. Record in `docs/gui-spec/`
   anything that differs by browser on purpose. Playwright's WebKit is not Safari, so the owner checks
   Safari itself at step 8.
   - The GUI tests' browsers: `vitest.browser.config.ts` has the three as `instances`, each with its own
     clipboard set-up (Chromium's and WebKit's permissions, Firefox's testing preferences, which stop it
     asking before a paste); `--browser.name=firefox` (or `webkit`, `chromium`) runs one, and
     `npm run test:gui` runs all three. CI runs them as three jobs (`gui`, a matrix by browser) after the
     checks, engine tests and build (`check`).
   - Clipboard (app): Firefox and Safari have no "web " custom formats, so Columnal's own content didn't
     reach the clipboard, and copying between tables there gave only text. `src/gui/clipboard.ts` now
     keeps that content itself (in localStorage, for other tabs, and in memory), with the text it put on
     the clipboard, and uses it when that text is pasted. A read refused (Firefox without a gesture) falls
     back to `readText`. `ClipboardItem.supports` is checked for (it is recent in Firefox and Safari).
     Text alone is written with `writeText` (WebKit then refuses the page's reads of a `ClipboardItem` it
     wrote, though not of `writeText`'s text). The app's reads of the clipboard's text all go through
     `readClipboardText`.
   - WebKit in the tests: it refuses clipboard reads in Vitest's test frame, even with the permission (the
     page itself can read). So in WebKit the app's reader is replaced (`_test_setClipboardTextReader`,
     from `test/gui/setup.ts`) by a Vitest command that reads the clipboard in the page
     (`vitest.browser.config.ts`). Each test file's frame is also clicked first, as Firefox gives a frame
     the keyboard only when it is clicked (`EnterType` once lost its typing).
   - HTML import picker (app; a Safari bug): WebKit runs no event listeners (not even this page's) in
     the picker's sandboxed frame, which has no scripts, so clicking a table did nothing. A transparent
     layer over the frame now takes the pointer: a click picks the table under it (`elementFromPoint`
     in the frame), the one under the pointer is marked (in place of `:hover`), and the wheel scrolls
     the frame. `LightDialog` leaves presses on `[data-dialog-control]` (the layer) to them rather than
     dragging the dialog.
   - More tests: in WebKit, as Safari on a Mac, a clicked button isn't focused (`Helpers`); WebKit sends
     a pointer move from the real pointer when the grid scrolls under it, so nudge scrolling's test moves
     the real pointer too; `DocumentTextField` clicks and drags a pixel right of a caret position, not on
     the boundary, which WebKit can take as the position before; `TableMenus` focuses the table name
     field rather than clicking it (Vitest's locator made from the element finds nothing in WebKit).
     `testPos14` and `testBracket3` failed once each in WebKit and passed when rerun (to watch).
   - No file pickers (from the owner: they appeared on the desktop): Firefox and WebKit show the system's
     file picker even when headless, when a test's click reaches a file input (the import tests' Import
     from file). `test/gui/setup.ts` cancels clicks on file inputs, and has Playwright intercept any
     picker asked for anyway, failing the test file if there is one (`fileChoosersOpened`).
   - CI (from the owner): the GUI tests run there as a job per browser, WebKit on macOS (as Safari) and
     Chromium and Firefox on Linux; fixes are iterated on CI's results. Its first runs found:
     `PropLoadSaveExpression`'s property tests taking over a minute on CI (now 3 minutes allowed);
     `testAggregate`'s Java test bug (it took the first source column's first calculation, which can be
     missing; approved by the owner, fixed in its own commit); and, in Firefox on Linux only, text
     appearing in the expression editor ("7777777777", "SOURCESOURCE", a table's name) and completion
     lists left open over what the tests click (OK, lower lines). That was Linux's middle-click paste:
     the tests middle-click to dismiss popups (as Java's did), up to 10 times, and Firefox pasted the
     last selected text each time, whatever the page did with the events; it is turned off for the tests
     (`middlemouse.paste`, `clipboard.autocopy`). (Suspected first: Playwright gives navigation keys the
     number pad's key codes, Home being 36 as is Numpad7; `test/gui/base/Keys.test.ts` checks that each
     key the tests press reaches the page as pressed.) Also: C's add-column arrows in `CalculatePath`
     show after C does (the test now waits for them); the popup check missing a popup a pixel from the
     click (it now looks 3 px around, and middle-clicks inside the popup); the nudge test's timing. And
     a bug of the port's, in WebKit (`testBracket3`, every time once looked into): the expression editor
     let the browser put typed text in the page and CodeMirror read it back, and WebKit's change was read
     as other text ("." typed after the 1 of "1 + (1 " came back as a space before it, so "1.5" became
     15). Typed text is now taken from `beforeinput`, as Java's KEY_TYPED, before the page changes.
     The next run: Firefox down to 1 failure (`propManualEdit`, a click waited on for its whole 15
     minutes; watched); Chromium's job failed installing the browser's packages (network: now tried up
     to 3 times); WebKit's page closed again at `KeyboardMovement`, after 47 of 75 files (the first run's
     closed after it too), and refused the test frame's clipboard writes (now through the page, as its
     reads are: `setClipboardText`). Each browser's run is now split in two jobs (`--shard`), each half
     in its own browser and taking under half an hour. The run after failed in Node instead, in
     `PropFormatNoGUI`'s `testGuessFormat` (seed -1297788002): a Java test bug (approved by the owner,
     fixed in its own commit). `GenFormattedData` gives some Text columns one value in every row, and
     kept it from being blank or a number but not from being one of the guesser's Boolean words (t/f,
     true/false, y/n, yes/no): a column of "t"s is rightly guessed as Boolean. Those words are now
     replaced, as blanks are.
     Re-run, split: every job ran to the end (16 to 24 minutes; no page closed), with 5 failures left:
     `CalculatePath` still clicking T's add-column arrow (Vitest's click of an element finds it again by
     a selector, which every table's arrow matches: now clicked by its place in the grid);
     `propTestInsertRow` looking for a row label before the grid had made it (now waits up to 2 s); and
     `DocumentTextField` clicking a pixel right of a position, past the middle of a character under 2 px
     wide (now a quarter of the gap to the next position, at most a pixel).
     The Node tests now run in their own job beside the GUI jobs (`check` is 2 minutes, then the GUI
     jobs start; the Node tests take about 6). The next runs passed in Chromium and Firefox; WebKit
     failed on waits of waitUntil's default second (a cell's value after moving to it, a project's save:
     now 5 s) and on `testDeleteColumn` picking a column of a table with no rows (a Filter keeping none,
     or a table with an error), where it waited for a first row's cell: it now moves to where that row
     would be. GitHub cancelled some WebKit jobs that got no macOS machine ("not acquired by Runner ...
     after multiple attempts", with a notice that macOS arm64 machines are short): re-run those.
     Then everything passed but 2 in one WebKit job: `clampTest`, as WebKit reports the end of the scroll
     range as a fraction (8789.73) and settles a scroll there at 8788 (tolerance now 2 px); and the R
     tests' closing, which waits for the last save and so for R starting or running, over a hook's 30 s
     (now R's 2 minutes). The next run: one failure, `testKeyboardMovement` in WebKit, the smooth scroll to
     the selection taking more than its 2 s (now 5). And the next, another wait of the default second
     (`FilterAndCheck`'s column highlight).
   - Waits (decided by the owner): `vi.waitUntil` (752 in the GUI tests, about 500 with the default) and
     `expect.poll` now give up after 5 s, not Vitest's 1 s (`test/gui/setup.ts`, and
     `vitest.browser.config.ts` for `expect.poll`), rather than raising each as CI finds it. They poll
     a condition (an element, the focus, the editor's text) and return as soon as it holds, so a passing
     test is no slower; only a failure takes longer to report. `Helpers.test.ts` checks the defaults.
     The better route, waiting for the change's cause, is step 3's carry-over. With them, Chromium and
     Firefox passed; WebKit's jobs (re-run, after GitHub found no macOS machine for them) failed on
     `testDeleteColumn` picking a table the grid shows an error for, which it loads no rows of (now
     moved to where the first row would be, as for a table with none), and `propManualEdit`'s click on
     the context menu's Copy values waiting out the test's 15 minutes (as Firefox's once did; the menu
     had gone): it now gives the click 10 s and opens the menu again, up to 3 times.
     The next: all passed but `testKeyboardMovement` in one WebKit job, the selection not in view even
     after 5 s; it passes locally with CI's seed (2119422951), and the screenshot comes after the grid
     has gone, so the test now reports what it saw (the selection's and view's places, the scroll):
     watched. The next: `testKeyboardMovement` passed; WebKit failed instead on a bug of the port's,
     `ProjectSession.load` showing "Error loading P: Engine closed before answering load" when its window
     closed while the project loaded (as a test's app, or a window replaced, can; saving already took
     that as nothing to report; now loading does too, with a test), whose dialog then blocked
     `propTestInsertRow`'s clicks; on `propTestDeleteRow` (the row not deleted within 5 s: watched); and
     on a cell menu's Copy not reaching the clipboard (`tables/BugFixes`): the Safari clipboard write
     below, made after the engine's answer, outside the click. Fixed now (decided by the owner): the
     grid's copies begin the write during the key press or click, with a `ClipboardItem` whose content
     is the engine's answer (`writeClipboardLater`, tested in each browser in `test/gui/Clipboard.test.ts`).
     WebKit on macOS: 56 minutes, with failures that pass locally (a click in the setup hanging for 30
     s, a copy's read timing out, the page's connection closing) — watched.
   - Result: CI run 47070201815 (commit 55dc847, 2026-12-03) passed every job, the Node tests and the
     GUI tests in Chromium, Firefox and WebKit, in 27 minutes. Watched since: `propTestInsertRow`
     (failed once locally in Chromium among many files, then passed 6 times alone), `propTestDeleteRow`,
     `testKeyboardMovement` (now reports what it saw), and GitHub's shortage of macOS machines (cancelled
     WebKit jobs are re-run; `macos-15-intel` if it persists). It persisted: after three runs in a row
     (2026-12-16) with no `macos-latest` machine for the WebKit jobs, they run on `macos-15-intel`.
   - For the owner to check in Safari (step 8): copying from the grid (its write is now begun during the
     gesture, as Safari requires, with a `ClipboardItem` whose contents are promises: CI's WebKit refused
     the write made after the engine's answer). Also the "Paste" prompt Firefox and Safari show before a
     page reads the clipboard.
   - Pointer capture (app): Firefox and Safari throw from `setPointerCapture` for a pointer that isn't
     active (already released, or a synthetic event's); `src/gui/pointer.ts`'s `capturePointer` ignores
     that, at each of the 8 places that capture.
   - Tests: copying is by Ctrl/Cmd+C rather than F11 (Firefox keeps F11 for full screen; CONVENTIONS.md
     already dropped it, though the grid still copies on it); `createDataTable` and `recordsOnClipboard`
     read the clipboard as the app does; `copyToClipboard` takes a read Firefox refuses as not copied yet;
     `scrollXYBy` checks each scroll from where it started (Firefox's scroll positions are whole pixels,
     so Java's check from the start adds up the rounding); TopLevelEditor's two CDP tests (dragging, an
     input method) run only in Chromium.
   - Safari's Tab (WebKit's): it moves only between text fields, skipping checkboxes, buttons and links,
     unless Safari's "Press Tab to highlight each item" is on; Option+Tab reaches each. Decided by the
     owner: the app follows Safari's setting (its controls get no `tabindex` to make Tab reach them), and
     the tests press Option+Tab in WebKit (`TAB` in `test/gui/base/keyboard.ts`).
   - Later (2026-12-17, after step 7): CI's WebKit jobs failed now and then on slow waits
     (`testKeyboardMovement`, `testBracket`, `ScrollToSelection`), and twice the page crashed ("ran out of
     memory") or stopped responding partway through, failing every later file. Measured locally: WebKit's
     page process keeps each test file's frame (each file runs in a new frame of the same page) until the
     browser closes. Shard 2's files took it to 5.2 GB, rising all the way, where Chromium's renderers
     rose and fell and ended at 1.9 GB. Twenty-four copies of a file that renders the app: WebKit 2.2 GB
     (about 90 MB a file, never levelling off), Chromium about 0.9 GB, level. What is kept is about the
     code the frame loaded (importing the app without rendering it: 75 MB a file; an empty file: about
     14 MB); not Vite's hot reload connection, nor the in-page engine's message ports (closed). With
     Vitest's `isolate: false` (one frame for all files) it was 0.85 GB, which confirms it is per frame;
     why WebKit keeps a removed frame wasn't found. Vitest has no way to give each file a new page, so,
     chosen by the owner, `scripts/gui-per-file.mjs` (`npm run test:gui:per-file -- --browser=webkit`)
     runs Vitest once per file, each with a browser of its own (about 3 s more a file), and CI's WebKit
     jobs use it. Shard 2 that way: 41 files passed in 9 minutes (9.3 in one run), WebKit at most 1.3 GB.
     Chromium and Firefox still run in one browser each.
3. The GUI carry-overs: the import dialog's scrolling when dragging near the grid's edge, and its movable
   split (`importing.md`); the blur over the grid behind the new-table dialog (Phase 9).
   From step 2 (agreed with the owner), the GUI tests waiting for a change's cause rather than polling
   for its effect against a deadline: a helper that waits for the engine to be idle and then for the
   page to have redrawn (Vue's `nextTick`, and a frame where the grid lays out), so the test then checks
   once, however slow the machine. First in place of `settled()`'s sleep of 200 ms after the engine's
   idle (`test/gui/transformations/fixtures.ts`) and the GUI tests' 112 fixed sleeps (several from
   Java), which cost time on every run and can be too short on a slow machine; then in the waits that
   follow an engine request. Changes with no such signal (focus moving, a pointer's highlight, smooth
   scrolling, R starting) need a hook in the app or the test helpers, or keep their polling.
   - The blur (`MainWindow.vue`, `tables.md`): the grid is blurred (Java's `GaussianBlur` of radius 4) while
     the new-table dialog shows. Java kept it through the dialogs that followed (the column dialog, picking
     a transformation, picking a table by clicking the grid, importing), until the table was made; here
     only the new-table dialog's, as a blurred grid is hard to pick from.
   - The import dialog (`importing.md`): dragging the area near the original's edge (or past it) scrolls it
     (the preview with it), and the area follows the pointer as the original scrolls under it (Java's
     waited for the mouse to move). The grid's nudge scrolling is now one helper for both
     (`src/gui/grid/nudgeScroll.ts`; the table drag's moves by as far as the grid actually scrolled, not
     the speed's step, so it stays with the pointer at the scroll's end). The two grids are in a splitter
     (Reka's), its divider in the middle at first, moved by dragging it or by the arrow keys.
   - A bug of the port's, found by the new test of dragging with the mouse: a press in the original also
     began a drag of the dialog (`LightDialog` took the pointer), so a real drag moved the dialog and left
     the area as it was; the area's earlier tests sent their events straight to the pane, so missed it.
     The pane is now marked as a control of its own (`data-dialog-control`).
   - Waiting for causes (`docs/CONVENTIONS.md`): `test/gui/base/settled.ts`'s `settled()` (each running
     engine idle with its events received, Vue's update, two frames; again while the page asked the
     engine for more), `pageUpdated()`, and `allSaved(app)` (`test/gui/fixtures/app.ts`, also the project's
     saves and undo: `ProjectSession._test_whenDone`). In the app, for the tests: the running engines
     (`useEngine.ts`'s `_test_liveEngines`), a client's unanswered requests (`_test_waitingCount`), and the
     grid's mark on its scroller while a smooth scroll it began is under way (until `scrollend`, which
     each of the three browsers has). `settled()`'s sleep is gone, `keyboardMoveTo` waits for the scroll's
     end rather than 300 ms and then 100 ms of no movement, and about 85 of the fixed sleeps are now
     `settled()` (or `allSaved`, `pageUpdated`), or gone where a wait for the change followed. The 27 left
     are timing that is tested: hover delays, clicks kept apart so as not to be a double click, the
     dialogs' windows for what was focused or pressed lately (200 ms in Sort and Concatenate, 250 ms in
     R's, 300 ms for the double OK), undo's grouping, scroll timing, the nudge, and one clipboard read that
     gives no sign. Each says so. The 17 waits on the engine's idle alone are `settled()` too: after a key
     press, the page can send its request a moment later, so idle could come first (`propManualEdit` once
     missed its last edit so, once the sleeps after it were gone). Found by the first full runs: a list's
     deleted item slides out for 200 ms before it goes (`FancyList`), which a click must wait for
     (`TypeEdit`'s, `ManualEdit`'s), as the page's settling doesn't cover it.
   - Two bugs of the port's, found when Firefox failed `ExpressionEditorResolution`'s tests (the column
     dialog focused its name field after the test's Tab), both making the engine's idle answer too soon:
     the in-page engine's messages (the GUI tests', `InPageTransport`) were each delivered by a timer, and
     the browsers delay a timer set within a chain of timers, so the page's request could arrive after the
     test's later idle; they now go through a `MessageChannel`, in order, as a worker's do (those sent by
     then delivered together, so the engine's batching of rows requests sent together still sees them
     all: `EngineClient.test.ts`, which failed in Firefox otherwise). And the engine answered idle
     without waiting for the async requests before it (`rows`, `copy`, `copyAllValues`), though the
     protocol says it does; it now waits (the app's one idle, after a Manual Edit's entries are set, has
     the same need). That found a third: a copy whose values failed showed the error but never
     answered (`ClipboardUtils.copyValuesToClipboard` completed nothing, as in Java, where nothing
     waited), so idle would wait for ever (likely why Firefox's `propManualEdit`, which copies values,
     timed out after 15 minutes once; not seen again in four runs of it); it
     now completes with false (`Importers.test.ts`'s "copying fails"). `settled()` now fails after 30 s
     without idle, naming the requests waiting; goes round again if the page sent a request during the
     round, even one answered meanwhile; and `pageUpdated()` lets the timers already set run after each
     frame (the dialogs focus their fields in a timer).
   - Not done: the waits after an engine request that poll for its effect (`vi.waitUntil`) are left as
     they are; each now follows `settled()` or checks something with no cause to wait for, and polling
     costs nothing once the effect is there.
   - Seen, not changed (from before this step): `testHorizScroll` (`DocumentTextField`) fails when the
     generated text is a single wide character repeated (seed 420103858: `w`s, about 12.5 px each, so the
     100 px field shows about 9 caret positions, and the test wants more than 10); rare, as most texts
     have narrower characters.
   - CI on the step's commit (run 48266452048) failed twice. Firefox's `propSort` (seed 1486647575, every
     time locally): a bug of the port's. When a sort field lost focus, `SortPane` measured its direction
     button by taking its minimum width off, which laid the list out with the buttons narrower: the
     instruction above each field fitted on one line, the list was shorter and its scroll was clamped, so
     Add moved between the press and the release and the click missed it (Firefox and WebKit; Chromium
     didn't clamp). The button's width is now the sum of its contents (the same widths in each browser);
     test in `SortJoinConcatenateHide.test.ts`. WebKit's `testDeleteTable` (seed -1178606285, not
     reproduced locally): the grid's mark of a smooth scroll stayed, as no `scrollend` came; the mark now
     also goes once the scroll has stood still for a second (watched).
4. Performance. Profile large tables (loading, scrolling, editing, re-running transformations), and the
   file loading in §6's open question; measurements to the owner, then the fixes they choose.
   - Tools (`scripts/perf/`): `genProject.ts` makes a project of N rows (Data: a number, a text of 100
     groups, a decimal, a date, a boolean; Groups, 100 rows; and on Data a Calculate, Filter, Sort, Aggregate
     split by group, and Join with Groups). `engine.ts` times the engine in Node: loading, each table's
     length and first 64 rows (as the grid asks), every value, an edit and re-run, saving; it is built as
     the app's worker is (`vite.engine.config.ts`), as tsx's esbuild keeps functions' names (`keepNames`),
     which made the engine's hot paths about 20 times slower (only scripts run with tsx, such as the CLI).
     `EnginePerf.java` (`java-engine.sh`) does the same with the Java engine. `app.mjs` times the production
     build (`npm run preview`) in Chromium, Firefox and WebKit: opening, scrolling across to each table,
     scrolling down, an edit until a dependent shows it.
   - The engine, 200,000 rows (port, then Java warm): load 10.4 s / 1.84 s; Filter's length 1.31 s / 21 ms;
     Sort's first 64 rows 2.59 s / 0.53 s; Join's length 4.39 s / 0.78 s; an edit, then every table's length
     and first rows 8.3 s / 1.35 s; save 0.25 s / 0.18 s. Heap after loading 79 MB. At 10,000 rows, every
     value of every table: Sort 10.8 s / 2.0 s (both quadratic), Calc 200 / 7 ms, Join 477 / 8 ms.
   - The app, 200,000 rows (Chromium / Firefox / WebKit): tables shown after 8.9 / 16.7 / 9.8 s, the cells in
     view after 12.6 / 21.4 / 13.6 s; Sort's cells 2.5 / 4.2 / 2.3 s after scrolling to it (and again after
     each edit); an edit shown in a dependent Calculate after 4.9 / 7.0 / 4.3 s. Scrolling down 100 px a
     frame keeps 60 fps in each; flinging 2,000 px a frame: mean frames 22 / 41 / 52 ms (WebKit 112 of 300
     frames over 50 ms). At 10,000 rows: open 1.1 / 1.8 / 1.2 s, an edit 0.3 / 0.4 / 0.2 s.
   - Causes: (1) classes made at each call, where Java had anonymous classes (`new class extends ...` in a
     method: 138 in the engine, a few on hot paths, such as `Expression.explanation`'s result for each row),
     and `DataTypeValue.getCollapsed` making two visitors at each call. Changing just those two (tried, not
     kept): Filter's length 10 times faster (309 to 31 ms at 50,000 rows), Join's 1.8, Sort's first rows 1.7,
     an edit's refresh 2. (2) Loading: ANTLR for each data line, and `Utility.parseNumberOpt` trying a long
     first (as Java) so that each decimal makes a `NumberFormatException`, whose stack is costly. (3) Sort
     orders by selection (Java's): each row in order scans all those left, so the first rows cost n each and
     the last ones n² in all. (4) Join compares every pair of rows (Java's). (5) The grid asks each table for
     its whole length when laid out (as Java), and the one engine worker answers in order, so the rows in view
     wait for the lengths of tables out of view (Join's) when opening and after each edit.
   - Decided by the owner: all of (1) to (5): no classes or visitors made at each call on the hot paths;
     loading without an exception for each decimal, with a faster path for plain data lines; Sort ordering
     all the rows at once (the same order), Join matching by hashing key values (the same rows, in the same
     order); and the engine answering rows in view before the lengths of tables out of view.
   - (1) done: the anonymous classes on the engine's paths for each row or column are each one class
     (CONVENTIONS.md, "No class made at each call"): the functions' `getInstance` classes, the results of
     `Expression.explanation`, field access, match clauses and lambdas, a table reference's record and lists,
     a tag's constructor function, `DataTypeUtility`'s visitors, the getters of `GetValue.of`,
     `DataType.fromCollapsed`, `withSet` and `SparseErrorColumnStorage`; `getCollapsed` finds its getter once.
     At 200,000 rows (before, then after): Filter's length 1.31 s / 130 ms, Sort's first rows 2.59 / 1.25 s,
     Join's length 4.39 / 1.86 s, an edit's refresh 8.3 / 3.5 s; loading unchanged. At 10,000 rows with a
     Calculate of five functions (`genProject.ts --functions`), every value: Calc 222 / 35 ms, Filtered
     182 / 13 ms, Joined 484 / 27 ms, the functions 584 / 70 ms, Sorted 11.6 / 4.9 s.
   - (2) done: `parseNumberOpt` tries a long without an exception (`javaParseLongOrNull`), which alone took
     loading from 10.5 to 9.4 s at 200,000 rows; the rest was ANTLR's lexer, which re-runs its ATN at each
     line for a decimal's "." and for true and false (they can start an UNQUOTED_IDENT, whose predicate
     stops the lexer caching them: 17 µs for a line of just `true , false`). `PlainDataLine` reads a line
     of plain numbers, text, booleans and unzoned dates and times without ANTLR, giving what DataParser2's
     rules give; anything else (an @INVALID item, another form, a column of another type) is left to ANTLR,
     which gives its values or its error. `PlainDataLine.test.ts` checks it against ANTLR on lines made of
     fragments at the edges of each form. Loading at 200,000 rows: 10.5 s to 2.8 s (Java 1.84 s), of which
     1.6 s is now the file's outer parse.
   - (3) done: Sort orders all its rows at the first request, by a sort that keeps rows of equal keys in the
     source's order: the order of Java's selection (each next row the first left with the lowest key), from
     the same reads (its first scan read every key too). `SortOrder.test.ts` checks the order against a
     selection, equal keys included. At 200,000 rows, the first rows: 1.25 to 0.70 s (Java 0.53 s); every
     value of a sort of 10,000 rows: 4.9 s to 24 ms (Java's selection 2.0 s).
   - (4) done: Join finds the secondary rows by a hash of their key values (the same for any values
     `compareValues` finds equal) and compares each found as Java does, so the same rows match in the same
     order. Where that might differ from Java (key columns of different types, which `compareValues` may
     refuse, or a key that gives an error, where Java's reads decide which error stops the join), Java's
     search runs instead. `JoinOrder.test.ts` checks the rows, or the error, against Java's search, on a
     table joined with a reordered copy of itself or with another. At 200,000 rows, the length: 1.86 s to
     0.24 s (Java 0.78 s). With (1) to (4), an edit's refresh of every table: 8.3 s to 1.33 s (Java 1.35 s).
   - (5) done (kept by the owner after the measurements below): the engine answers `length` as it answers `rows`, in timer tasks (`EngineHost.runQueued`): the rows
     waiting first, then one length, then again, so that rows asked for meanwhile come before the lengths
     still waiting (the grid asks for every table's length, but only for rows in view). With (1) to (4) in,
     no length is long (Join's is 0.24 s, was 4.4 s), and side by side in Chromium (idle, two runs each,
     without it then with it) it gains nothing measurable: the cells in view 3.15, 3.20 / 3.29, 3.00 s, an
     edit shown 0.61, 0.62 / 0.63, 0.63 s; while the first visit to Joined, whose length now comes after
     the rows in view, is slower: 95 / 237 ms. Its gain would grow with the lengths of tables out of view
     (more rows, or costlier transformations). It brought out a race in the grid (fixed in its own commit):
     a table's length was dropped if the grid had been given a newer TableInfo of the same version
     meanwhile (as when any table changes), and as it was not asked for again, the table showed no rows.
   - The app with (1) to (4), 200,000 rows (Chromium / Firefox / WebKit, idle; before step 4 in brackets):
     tables shown 2.8 / 6.4 / 5.0 s (8.9 / 16.7 / 9.8), the cells in view 3.3 / 7.2 / 5.6 s (12.6 / 21.4 /
     13.6); Sort's cells after scrolling to it 0.47 / 0.85 / 0.62 s (2.5 / 4.2 / 2.3); an edit shown in Calc
     0.63 / 1.00 / 0.75 s (4.9 / 7.0 / 4.3). Scrolling: 100 px a frame keeps 60 fps; flinging 2,000 px a
     frame, mean frames 21 / 43 / 53 ms (22 / 41 / 52), as before (the page's rendering, not the engine).
     GUI tests pass in each browser (Firefox's one failure, `propTestInsertRow`, the known intermittent
     one, passed three times rerun).
   - Fixed in the test: `DocumentTextField.test.ts` testBasic failed now and then in WebKit (CI's run for
     f4bf5fb: a click at 0 put the caret at 2; locally about one run in five, typed text going after the
     selector) on generated text starting with a variation selector (U+E0108, U+E0199) with no base: in a
     browser it joins what is typed or clicked before it, and WebKit puts the caret after both. The test
     now leaves no character that joins the grapheme before it at the start of a string, and types "a z"
     only where no such character follows (Java's field, by UTF-16 unit, had no graphemes to join).
   - Fixed in the tests, from CI's run for f3a0b26: `propTestInsertRow` (WebKit) moved to the row before
     the one whose label it right-clicks, which, moving down, can leave that row just past the view and
     the rows the grid has made (it now moves to the row itself after); and `pickAt` (Firefox, EditRDialog)
     moved the pointer once, which a dialog that had not yet focused its expression ignored (it now moves
     it again until what is under it is highlighted). Watched: three Firefox failures in one local run of
     six GUI files (EditRDialog "from the hat" and "a table's error's details", Sort "a field losing
     focus"), not seen in two runs since; their errors were not kept.
   - Found (not fixed, for the owner): loading a year-month of month 13 (`1990-13`) is an internal error, as
     in Java (its formatter takes the month, then `YearMonth.from` refuses it), but the port's message shows
     the parsed value as `[object Object]` where Java's shows `{MonthOfYear=13, Year=1990},ISO`.
5. Accessibility audit: keyboard reach of every control, focus order and visibility, roles and labels
   (dialogs, menus, the grid), contrast; with axe-core in the GUI tests. Findings to the owner, then the
   fixes they choose.
   - The audit's tools: `test/gui/a11y/axeAudit.ts` (from `test/gui/setup.ts`) runs axe-core over the
     whole GUI suite when `AXE_AUDIT=1` (findings to `AXE_AUDIT_OUT`, NDJSON): when a dialog, menu, list
     or tooltip first appears in a test file, and at most twice a test otherwise (axe is slow on a big
     grid); it also lists elements with a pointer cursor that the keyboard can't reach.
     `test/gui/a11y/KeyboardAudit.test.ts` (which does nothing without `AXE_AUDIT=1`) tabs round the
     main window and the dialogs, recording each stop, whether it looks focused, what Tab never reaches,
     and what Enter, Escape, Shift+F10 and the Menu key do in the grid. Run (Chromium, 26 minutes):
     `AXE_AUDIT=1 AXE_AUDIT_OUT=<file> npx vitest run --config vitest.browser.config.ts --browser.name=chromium`.
   - Findings (for the owner; none fixed yet). What works: the menu bar by keyboard (Enter, arrows,
     Escape back to its button); the dialogs (Reka: a named `dialog`, the focus kept in it and given back
     on closing, a sensible Tab order, Escape closing all but the six that keep it for their fields, as
     Java's did, whose Cancel Tab reaches); in the grid, Enter on a table's title opens its menu, on a
     column's name or type or the add-column arrow the column dialog, on the add-row arrow adds a row, and
     on an empty cell New….
     1. The grid says nothing to a screen reader: no roles, and the focus stays on the scroller, so the
        selected cell (and its value) isn't announced. Options: `role=grid` with `aria-activedescendant`
        on the selected cell's element, or (simpler) a live region announcing the selection (table,
        column, row, value).
     2. Fields with no name (axe "critical"/"serious"): the table-name fields in the grid, the expression
        and type editors (CodeMirror's textbox), the cell editor and the column dialog's default value,
        the comment field, and the lists of the Types, Pick R tables and Transform type dialogs and the
        autocomplete. Popups marked `dialog` with no name: the expression editor's autocomplete, the
        OK-twice prompt, the expression info and error popups (`tooltip` or a name).
     3. Wrong ARIA structure: the Units dialog's `grid` rows have no cells; the Open dialog's `listbox`
        holds the "no projects" text, not options. The new-table and transformation buttons' names (title
        and description) don't start with their visible text (the description could be a description).
     4. Keyboard gaps: the right-click menus of columns (add, delete, transform type, recipes), rows
        (insert, delete) and cells (cut, copy, paste, Why?) can't be opened from the keyboard (Shift+F10
        and the Menu key do nothing; Java's JavaFX menus opened from the keyboard on Windows); a
        transformation's hat (its "Click to change" links: sort columns, filter expression and so on) is
        mouse-only, as in Java; the "?" help boxes are `role=button` but not focusable; the function
        docs' insertable examples are click-only; the built-in units list can't be scrolled by keyboard;
        tabbing into the grid shows no focus until a cell is selected.
     5. Contrast below 4.5:1, all from Java's colours (`tokens.css`): row labels and the hats' text
        (#808080 on #e6e6e6, 3.16), data tables' titles and their error text (white on #9ab7ed, 2.02),
        transformations' titles and Re-run (white on #5e8053, 4.47), the function docs' "Click an
        example" hint (2.09), and the initial window's "none"/"more" (2.99, 2.52).
     6. Page structure: no `main` landmark and no level-one heading. Smooth scrolling ignores
        `prefers-reduced-motion`.
     Not covered: a real screen reader (VoiceOver, NVDA) by hand, and zoom or text-only enlargement.
   - The owner chose all four groups of fixes: names and structure, keyboard gaps, the grid for screen
     readers, and contrast. Done:
     - Names and structure (2, 3, 6): names for the fields, lists and popups that had none (new text in
       `web_en.properties`, `a11y.*`); the Units dialog's grid with cells and column headers, its
       built-in list a table the keyboard can scroll; the Open dialog's "no projects" an option that
       can't be chosen; the explanation buttons and the sort direction named by their text; header and
       main landmarks and a hidden level-one heading (the project's name, or "Columnal"); no smooth
       scrolling with `prefers-reduced-motion`.
     - Keyboard (4): Shift+F10 or the Menu key opens the selection's menu at its cell (a data cell's
       with its row's items, the row label's); Tab reaches a hat's links and collapse arrow, clickable
       styled text and the function docs' examples, and Enter or Space presses them; F1 in a dialog
       cycles the help box before the focused field (Java's `GUI.helpBox`, which hadn't been ported; a
       first try, help boxes as tab stops, broke the ported tests' Tab from field to field, as Java's
       weren't); the status bar's checks summary is a button; the grid shows its focus when nothing is
       selected. (Java's hats were for the mouse only.)
     - The grid for screen readers (1): a `region` named "Tables", and a live region (`role=status`)
       saying what is selected (`TableGrid.describeSelection`).
     - Contrast (5), changing Java's colours (each commented in `tokens.css` with Java's): the row
       labels' and hats' text rgb(102 102 102), data tables' title rgb(54 113 221) and transformations'
       rgb(92 125 82) (the same hues, darker), `--text-color-faint` rgb(98 98 98), the initial window's
       headings #757575, the new-table and transformation dialogs' button explanations rgb(27% 27% 27%)
       (on WebKit's darker button face), and the function docs' hint and the help popup's "more".
     - Tests: `test/gui/a11y/Axe.test.ts` (axe finds nothing in the initial and main windows, the
       new-table, transformation, Sort, column and menu bar's dialogs, and a menu, but for
       `aria-hidden-focus`, Reka's modal pattern, and `region` for the floating popups), `Keyboard.test.ts`
       and `Announcements.test.ts`.
     - Left: the expression editor's completion list isn't focusable (its keys are the editor's); the
       grid isn't an ARIA `grid` (the live region says what is selected instead); a screen reader by hand
       (VoiceOver, NVDA) is for the owner at step 8.
   - Later (2026-12-17, after step 7): a regression of this step's, found from CI's `testHideColumns`
     failures (Firefox and WebKit; any browser with seed 2140829922). A hat's link, focusable since this
     step, took the focus when clicked; its dialog gave the focus back to it on closing, and the edit
     made the hat again, which lost it to the page's body (the link was still there, so the dialog's
     fallback, which looks once as it closes, didn't act), so the grid's keys did nothing. Fixed in its
     own commit: a press on a hat's link or collapse arrow doesn't take the focus (as Java's, which only
     Tab reached), and the main window gives the grid any focus lost to nothing from within it
     (`src/gui/windows/focusGuard.ts`; a window losing the focus doesn't count). Test: in
     `SortJoinConcatenateHide.test.ts`, by a click and by Enter on the link (fails without the fix).
     Also: CI's Firefox (Linux) failed `Comments.test.ts`'s hat highlight test in every run since step 7
     (shard 2 only), never locally. The diagnostics showed the pointer entering the link and then, about
     20 ms later and without moving, leaving it for nothing (to `null`), with no blur, resize, scroll or
     visibility change. The likely cause: step 7's `keepStorage` (`navigator.storage.persist`), called
     when `Projects.test.ts` uploads a project, which in shard 2 runs just before. Firefox asks the user
     first, and its prompt, never answered, stays open (locally `persist()` was still waiting after
     3 s). Firefox's testing preferences now answer it, allowed, with no prompt
     (`vitest.browser.config.ts`). Not reproduced locally (macOS), but CI's Firefox shard 2 then passed
     (run 50031938995), the first time since step 7, and the test's diagnostics were removed.
6. The book and tutorials. The book (`book/src/main/asciidoc`, about 600 lines of AsciiDoc, "Early
   Access", several sections "missing content") becomes pages served with the app, opened from the Help
   menu, without the analytics script in `book.ad`. The "tutorials" are video materials (a Google Web
   Designer animation, `Intro.html`, and two video scripts), not lessons: what to do with them is the
   owner's choice at this step.
   - Done. The owner chose: Asciidoctor at build, the text as it is, the scripts as a chapter, and a new tab
     from the Help menu.
     - `book/asciidoc` is Java's `book/src/main/asciidoc` (at a11c9ff41), unchanged but for the analytics
       script, left out, and a new chapter, `key-concepts.ad`: "Columnal in a minute" (the intro video's
       script v2) and "Columnal's three key features" (the why video's script). The animation
       (`Intro.html`, made for recording a video) isn't ported.
     - `scripts/book.ts`, a Vite plugin, renders it with Asciidoctor.js (`@asciidoctor/core`, MIT, a
       dev dependency) into `book/index.html`: a second page in the build (`dist/book/index.html`, plain
       HTML, no scripts), and rendered per request by the dev server (and so in GUI tests), reloading
       when the text changes. A warning from Asciidoctor (a missing include, say) fails it. The page
       uses the app's fonts and colours (`book/book.css`), with a table of contents.
     - Help ▸ Book, in both windows, opens it in a new tab (`src/gui/book.ts`).
     - Tests: `test/scripts/book.test.ts` (renders whole, every contents link to a section, no
       scripts) and `test/gui/windows/Book.test.ts` (the menu item, from both windows; the page served,
       and axe finding nothing in it, in each browser).
     - Slips in the book's text, kept as the owner chose: "Only valid times are allowed: 35:15" stops
       mid-sentence (`types-temporal.ad`), "tracked through multiplication in division" (`types-units.ad`),
       "consituent" (`types-records.ad`), the Join result table titled "Capital cities"
       (`transformations-join.ad`), and (until the carry-overs, below) two "TODO"s.
     - For step 7: the service worker caches the book's page too.
   - CI (run 49782881489) failed in one WebKit job, on a slow machine (23 minutes, the other WebKit job
     12): `testKeyboardMovement`, the selection out of view with the scroll stopped at 677 when 810 was
     needed, and `importing/BugFixes`'s "found by its extension", the import dialog not open within 5 s
     (watched; passes locally). The first was a bug of the port's, in every browser: the grid judged
     whether a newly selected cell was in view from where a smooth scroll under way was, not where it
     was going, so a cell selected during a scroll the other way, in view at that moment, wasn't
     scrolled to, and the scroll carried it out of view. Java's scroll position moved to the
     destination at once (its `SmoothScroller` animated a translation over it), so its
     `smoothScrollToEnsureVisible` judged from the destination; now the port's does too
     (`TableGrid.vue`'s `scrollDestination`, forgotten at the scroll's end or the user's wheel, and kept
     within the scroll range, as the grid can shrink during a scroll). A
     bare scroller showed that the browsers' own smooth scrolls weren't at fault: retargeting, repeating
     and content resizing mid-scroll all arrive (though a `scrollTo` at the current position, or setting
     `scrollTop`, stops one, which the grid doesn't do). Test: `test/gui/grid/ScrollToSelection.test.ts`,
     which failed in each browser before (scrolled to 420, the cell at 4720).
7. Offline. A web app manifest (installable, with the app's icon) and a service worker caching the app's
   files and webR's (50 MB), updated when a new version is deployed; ask the browser to keep the storage
   (`navigator.storage.persist`) so projects and packages aren't evicted. Tests: the app and R working
   offline once loaded.
   - Done. The owner chose (after vite-plugin-pwa was tried on the build: ten lines of configuration
     precached all 143 files, against about 150 lines for a service worker of our own): vite-plugin-pwa;
     webR's files cached once R has been used, not with the app; a banner offering to reload into a new
     version; and the storage kept from the first project made.
     - `vite.config.ts`: the manifest (name, colours, the icons, `public/icons/`, made from Java's
       `logo.png`), and the service worker, `src/sw/sw.ts` (Workbox, built by the plugin's
       `injectManifest`, with its own `tsconfig.sw.json`, as it has no DOM). It precaches the app's files
       (34, 18 MB: the page, scripts, styles, fonts, icons, the book and the licences), updated when a new
       version is deployed, and takes the open tabs over once active.
     - webR's files are now at `webr/<webR's version>/` (`scripts/webrFiles.ts`, `__WEBR_DIR__`), with a
       `files.json` listing them, so that a cache never mixes versions. When R starts, the engine says so
       (the `rStarted` event, from `WebRSession`'s `onStart`), and the app asks the worker to cache them
       all (`cacheWebR`), into a cache of that directory, deleting other versions'. They're answered from
       there, including the HEAD and range requests Emscripten makes for files it reads lazily (which
       Workbox's routes don't take by default: without them R failed offline in Firefox and WebKit).
     - `src/gui/offline.ts`: registers the worker (in the built app only), shows `UpdateBanner.vue` (a
       status, bottom right: "A new version of Columnal is available." with Reload, which has the waiting
       worker take over and reloads) when a new version is waiting, and `keepStorage` (asking once a tab,
       not waited for, when a project is made, uploaded or a new one opened from the Project menu).
     - Tests: `test/offline/Offline.test.ts` (`npm run test:offline`, a CI job per browser): Playwright
       drives each browser at the built app under `vite preview`; a project with R is uploaded and R
       runs, webR's files are cached, then offline the project, R, the book and the app open again; and
       a second build under the server is offered in the banner, and Reload moves the tab to it.
       `test/gui/windows/OfflineGui.test.ts`: the banner, and the storage asked for once.
     - Workbox is MIT, bundled into `sw.js` (for step 9's licences page, with the other libraries).
     - Not done: a check for a new version while a tab stays open for long (the browser checks when the
       app is opened, and about daily).
8. The owner tries it locally: the production build (`npm run build`, then `npm run preview`), with the
   `base` GitHub Pages needs (`/columnal-web/`) so that what's tried is what's deployed, in each browser.
   Then the fixes the owner asks for.
   - Before (2026-12-18): `vite.config.ts` sets `base` to `/columnal-web/` for the build and the preview
     (the dev server stays at the root; the GUI tests have their own config). Checked: the built page's
     scripts, styles, fonts, icons and manifest are under it; `sw.js`, `book/`, `webr/` and `licences/`
     are served under it, and nothing at the root; the offline tests (which build the app and serve it
     with `vite preview`, so at the base) pass in Chromium, Firefox and WebKit: the service worker takes
     the page, R runs and is cached, the project, R and the book work offline, and a new version is
     offered.
   - For the owner: Safari itself (copying from the grid, the clipboard's "Paste" prompt); R in each
     browser (packages kept after a reload); offline once installed; a screen reader (VoiceOver, NVDA);
     and the findings left for the owner (the month-13 message, step 4; step 5's accessibility findings).
9. Deploy to GitHub Pages: a GitHub Actions workflow that builds and publishes the site on a push to
   `main` (enabled with the owner, as it publishes); a licences page linking webR's source (GPLv3), the
   fonts' and Columnal's licences.
   - 2026-12-28: the site is `web.columnal.xyz`, so `base` is now `/` (replacing step 8's
     `/columnal-web/`), and CI's `deploy` job publishes it once the other jobs pass. The licences page
     is not done.

### Carry-overs: TODOs found in the code (scanned 2026-12-23)

A scan of the code for `TODO` notices, kept here as the list of what was intended to be done next. Most are
carried over from the Java. None is scheduled; each is a candidate for a later phase. Locations are
`file:line` as of the scan, so lines may have moved.

**Query the owner first.** Before doing any item below, ask the owner if it is non-obvious (the intended
behaviour isn't clear from the code or the Java), or if it would change behaviour in a way that conflicts
with the Java app or with another item here. Don't pick an answer silently. In particular, ask before:
the paste, the Excel and number-parsing items (they change what is accepted), and restoring the tests that
Java ignores (some may be ignored because the behaviour is wrong, not just unfinished).

User-facing features and behaviour:
- Pasting into selected cells: done (2026-12-28, the owner's choice; a TODO in Java): Ctrl/Cmd+V and a cell's Paste
  put Columnal's content, or tab-separated text, over the cells from the selection's top left (one value fills the
  selection), asking before adding rows; columns past the table's right edge are left out, with a message. Data tables
  only (`EngineHost.pasteCells`, tests in `tables/BugFixes.test.ts`). Not done: pasting over a whole selected table.
- Excel import: done (2026-12-27): a file that can't be read is reported ("Error importing Excel" and the reason,
  as other importers' errors are), with no import dialog (`ExcelImporter.ts`, test in `Importers.test.ts`).
  The sheet
  list as an import choice: done (2026-12-28, `docs/gui-spec/importing.md`).
- Import dialogs: progress while downloading is done (2026-12-27): "Import from URL" shows a bar and how much has
  arrived (of how much, if the server says), OK is disabled meanwhile, and Cancel now stops the download (before,
  the import still opened once it arrived). Strings in `web_en.properties`, tests in `importing/BugFixes.test.ts`.
  The HTML table picker's tickbox is done (2026-12-27): "Exclude tables which contain other tables", ticked at
  first (as Java always did); unticked, an outer table can be picked too (its cells include the inner tables'
  text). `HTMLImporter.prepareForPicking`, `PickHTMLTableDialog.vue`, a test in `ImportDialog.test.ts`.
  A text import which fails after its format is picked now shows "Error importing text file" and the reason
  (2026-12-27; it was only logged, the "TODO display"; test in `Importers.test.ts`).
- Linked tables: prompt to transform to a non-linked table (`LinkedDataSource.ts:52`). Not done, as nothing can
  reach it (looked at 2026-12-27): no table is ever linked. `LinkedDataSource` is abstract with no subclass, its one
  use (in the text import) is commented out, and no loader reads `DATA ... LINKED`, in Java as here. It waits on
  linked tables themselves, a new feature for the owner to decide.
- Data loading: done (2026-12-27): a data row with fewer values than the table has columns, or more, fails with
  "The row has N values but the table has M columns" (or "more values than the table's M columns"), and blank
  lines are ignored (`DataSource.loadCheckedRow`, tests in `LoadRowLength.test.ts`; it did fail before, but as
  a bare parse error). The TODO at `TableManager.ts:364` was about something else and is done (2026-12-27): a section
  of the file of an unknown type was dropped on the next save. It is now kept as it was (renames don't reach into
  it), and opening the file warns about it (`LoadUnknownContent.test.ts`, `Projects.test.ts`). A bad known section
  still fails the load, leaving the file as it is.
- Saving comments: fixed (2026-12-27), a Java bug: the last comment ran into the `DISPLAY` section
  (`@END XY COMMENTDISPLAY`), so no project with a comment could be reopened. `Table.FullSaver` writes the new line,
  and loading repairs files already saved so.
- String literals in explanations and messages are in a monospace font (2026-12-28; a TODO in Java).
- Owner's choices done (2026-12-28): changing a column's type reads a value which isn't one as in a file as if typed
  into a cell (so a time with PM, say, is no longer left invalid; `testChangeColumnType` now expects the value back
  for every type). Hiding every column is refused by the dialog. The grid keeps tables which share rows in their
  left-to-right order when moving them apart (`VirtualGrid.updateSizeAndPositions`; `checkHorizSorted` is on). These
  settle the matching notes under "Tests that Java ignores" and "Tried 2026-12-24" below.
- Custom column display: fixed (2026-12-28), a Java bug (`Table.savePosition`'s "TODO output the list"): the hidden
  columns weren't saved, so all showed again on reopening. Test `SaveHiddenColumns.test.ts`.
- Number parsing: done (2026-12-28, the owner's choice): a column imported from text, HTML or Excel which is written
  with decimal commas ("1.234,56") is read so, only if every value fits (but for one text without digits, which may
  mean blank) and some value can't be read with the comma between thousands, so "1,234" alone is still a thousand
  and more (`GuessFormat.usesDecimalComma`, `DecimalComma.test.ts`). Also fixed (Java bug): a number-or-blank column
  from a text file didn't have currency symbols and the like removed. Typed and pasted values are read as before.
  Not done: make the comma-stripping in `NumericColumnStorage.addRead` a parameter (nothing needs it now).
- Concatenate: done (2026-12-27): the marker column is "Source", or "Source 2", "Source 3" and so on if a source
  has a column of that name (owner's choice). Test `testConcatSourceNameTaken`; the GUI test generator uses the marker again.
- Calculate: renaming a column it passes on is done (2026-12-28, the owner's choice; a TODO in Java): changing only
  the name in the column's dialog asks "This will rename column X back in table T and all further uses", then renames
  it where it starts (a data table, or an earlier Calculate's or Aggregate's column). It is refused, changing
  nothing, if it comes from a Join, Concatenate or other such table, if the new name is taken, if a later table runs
  R, or if a later table would stop working (`gui/engine/columnRename.ts`, `RenameThroughCalculate.test.ts`).
  Renaming a Calculate's own column now renames it in later tables too (2026-12-28; Java didn't). Where that can't
  be done, the column is still renamed, with a warning. An Aggregate's own columns the same (2026-12-28).
- Expression editor: done (2026-12-27): a pattern (`_`, `±`) in `<>` says "Patterns not allowed in <>" with a fix
  to `not(... =~ ...)`, and a `;` operand that isn't text has a fix wrapping it in `to text` (the TODO said
  `to.string`; `to text` is the function; strings in `web_en.properties`, tests in `ExpressionQuickFixAdded`). A
  new variable (a pattern too) in `<>` isn't caught, as whether an identifier declares one is known only after
  it is checked. Replacement within match clauses is done (2026-12-27: the test generators' mutation
  points now reach each pattern, guard and outcome, so `PropReplaceExpression` and `propTypeCheckFail` try them).
  Truncated items in explanations are done (2026-12-27: clicking a shortened number shows it
  in full, clicking again shortens it; `TruncatedValue`, `ExplanationDisplay.vue`, test in
  `Explanations.test.ts`). The completion list's
  scroll position is done (2026-12-27): it went back to the top on each keystroke, even with the selected item then
  out of sight; now the selected item stays where it was (`LexCompletionListScroll.test.ts`). The `list[3]` fix (to `element`), Java's
  commented-out `ExpressionSaver` stub, is done (2026-12-27, for a whole column: `Table1#ACC1[3]`).
- Other GUI: done (2026-12-27): an Aggregate's table hat now names its calculations as Calculate's does (the first
  three, then "..."), each a link which edits the column (the owner's choice; Java left a TODO).
  The other two needed nothing (2026-12-27): selecting an entire table works (the TODO in
  `EntireTableSelection.ts:33` is in `doPaste`, so is part of the paste item), and there is no `NumberEntry`, in
  Java or here, for `NumberColumnFormatter` to take settings from (comment removed).

Type system and engine gaps:
- Done (2026-12-29, the owner's choice): `type{…}`, `unit{…}` and "type of" give values which keep the type or
  unit and are shown as that literal (`TypeValue.ts`); Java gives a placeholder. Data tables and files are unchanged.
- Not done: a real GADT, so that `@match` on a type could refine types (`TypeManager.ts`, "TODO make this into a
  GADT"). It would need local type equalities in match cases, rigid type variables, declared signatures and
  user-written generic functions. For the owner.
- Unit variables: `UnitExpression.ts:131` (they can't be written in a unit). In a type read outside a declaration
  one is now an error (2026-12-27; Java read it as `Boolean`).
- Done (2026-12-27): the test mutation points of `@if` (both TODOs; `PropReplaceExpression` skips an expression
  object used in several places, as its match generator does); an unknown namespace is now named in the error
  (`IdentExpression`, a TODO in Java); tests for both and the type one in `expressions/BugFixes.test.ts`.
  `IdentExpression.ts:60` (resolver listener) is not done: nothing wants one.
- Units: done (2026-12-27, the owner's choice; a deliberate difference from Java, whose files differ from now):
  a user unit's scale is kept as written ("2.54", "1/3", "10^3": `UnitDeclaration.getScaleSource`/`getScaleText`),
  saved as written, and shown as written in the Units dialog's list and edit dialog. A declaration made without
  the text (from code) saves its rational as before, and the text isn't part of equality (0.25 and 1/4 are the
  same unit). `TypesGolden.test.ts` expects the two scales of its USER_UNITS that Java saved as rationals
  ("0.25 * kg" was "1/4 * kg", "10^3 * ..." was "1000 * ...") as written; tests in `UnitScaleSource.test.ts` and
  `UnitEdit.test.ts`.
- Looked at (2026-12-27), nothing needed, TODOs removed: `@typevar a` and `a` loading alike (`JellyType.ts`; the
  name is looked up among the type variables first); "maybe blank" (`ImporterUtility.ts`; a numeric column with
  blanks already has its own branch, making an optional column); units and types of pasted records
  (`ClipboardUtils.ts`; they make a new table, so there is nothing to match, and each value is loaded as its
  column's type); sending errors back (`Utility.report`; there is nowhere to send them).
- Fixed (2026-12-27): the help for `from text` told the reader to use a "date from string" function, which
  doesn't exist (Java's `ToTemporalFunction.fromString` is not registered).
- Smaller: a styled string (`:822`). Type-variable substitutions for `IdentTypeExpression.ts:38` wait for the
  type literal design: a type literal has no type variables in scope (declarations use `toJellyType`).
- Utility: the delay is wrong if the delay feature is used
  (`Workers.ts:36`). The last column in `readColumnChunk` is handled (checked 2026-12-27,
  `ReadColumnChunk.test.ts`).
- Performance and cleanup (looked at 2026-12-28): adding a number to a column is about 5 times faster, as whole
  numbers are no longer checked by making two `Decimal`s (the TODO about calling `add` for each was not where
  the time went). Left alone: `BigDecimalMath.ts:178` special cases (little to gain, and they could change
  rounding); the signature in its own file (`FunctionDefinition.ts`), as it would differ from what Java's
  stylesheet writes, which `Funcdoc.test.ts` checks.
- Done (2026-12-27, the owner's choice): the text functions Java left out are back, with help: `left`, `right`,
  `middle`, `within` and `positions within` (which counts from 1, not Java's 0, and finds an empty text
  nowhere). A list of more than 10 items in an explanation shows the first 10, then "…", and is shown in full
  when clicked. Exported R files are compressed (gzip, as R's `saveRDS`; Java's weren't). The date conversion
  functions TODO needed nothing: `from text to` reads dates.

Docs and resources:
- Book: done (2026-12-27): `data-immutability.ad` now says how a manual edit is made (the question when a
  transformation's cell is edited) and `transformations-filter.ad` has examples (text, `|`, `&`, and no rows
  kept). The screenshot of a categories column in `types-tagged.ad` is done too (2026-12-27,
  `book/images/tagged-categories.png`). The other "Missing content" sections of that page are the owner's to write.
- Function docs (`resources/funcdoc/` is now ours to edit: `scripts/golden/funcdoc.sh` applies the original
  stylesheets to it, and not to the reference copy; after any edit run it, and commit the goldens). Done:
  more `to text` examples (`conversion.xml:102`), and the "Or" example, which was the "And" one copied (it used
  `&`, and did not show Or's short-circuiting). Also:
  - Help for `*`: done (2026-12-27): documented as `/` is, as a binary operator multiplying units, with examples.
  - Help for `^`, `>` and `>=`, which had none: done (2026-12-28).
  - Dropped (2026-12-28, the owner's choice): tables in the And/Or and join-text examples (they would need our
    own copy of `extract-tests.xsl` to be tested, and the examples show the behaviour already), and making
    `mini` mandatory in `funcdoc.xsd` (no function has one, and nothing shows it).
  - `>>` ("function chaining"): there is no such operator, here or in Java, so its commented-out entry is removed.

Tests that Java ignores, or that were never written:
- Fixed (2026-12-28), Java bugs found by `testLoadSaveInvalid`, which is restored: saving an unfinished expression
  lost the `@function` of an unclosed function (after its `@then`), and the commas inside an unclosed bracket
  (`ExpressionSaver`, tests in `lex-editor/BugFixes.test.ts`).
- Ignored in Java, tried again (2026-12-23): `testUnmatchedIfFix1`-`3` (both the `test/gui` and `test/gui-logic`
  copies) pass, so are restored. Still skipped
  and why: `testColumnToListFix1` ("TODO re-enable this and get it passing") and `testAsType1` ("TODO fix the
  scoping issue") fail, as the fixes aren't offered, so each is a feature to build; `testUnclosedInternal3b`
  (`ExpressionEditor.test.ts:184`, bare "TODO") fails (the editor shows `@iffunction\\number\abs(5@then[0@else…`
  where it expects spaces); `testListBracketFix1` and `testColumnFromListFix1` were ignored in Java as
  perhaps not worth having, `testListBracketFix3` as disabled by the move to `@table` references,
  `testUnknownIdents` as not checkable, `testPos16` and `testPosIncomplete6` without a reason: all of these are
  for the owner to decide whether to keep.
- Ignored in Java, tried again (2026-12-27): restored `testPos16`, `testColumnToListFix1` and `testAsType1`; the
  rest stay skipped, for the owner to decide.
  - `testPos16` (restored, new expression): its `x :: [Text]` is no longer a type (`::` needs `type{...}`), so the
    expression had an error and OK didn't save it, hence the timeout reopening the editor. It is now
    `@define x :: type{Text}, x = "ab" @then x ; (x ; x)`, with its caret positions worked out again.
  - `testColumnToListFix1` (restored; the fix was a bug): `sum(ACC1)` to `sum(Table1#ACC1)`. Java attached the fix to the
    call, where the editor never showed it (the error is on the argument), and found the column only if written
    `column\ACC1`, whereas the editor's `ACC1` is a plain identifier checked to be a column. Now the fix is on the
    argument (replacing just it), found through the new `IdentExpression.getResolvedColumn()`.
  - `testAsType1` (restored, field changed): the error covers the whole call, so the test clicks `minimum([])`,
    not `minimum`, and picks the fix by the one class that keeps the function resolved (two as-type fixes are
    offered, one showing `minimum` unresolved).
  - `testListBracketFix3` (restored, later the same day): `Table1#ACC1[3]` offers `element(Table1#ACC1, 3)`. Java left
    `fixesForAdjacentOperands` a TODO. The saver sees `ACC1` and `[3]` as adjacent, with `Table1#` applied later by
    precedence, so that method now also gets the items before the first operand, and the fix looks for `table #` there.
- The last five of those (2026-12-28):
  - Deleted: `testColumnFromListFix1` (uses `@entire`, which is gone) and `testListBracketFix1` (a fix for `sum(2)`
    which Java doubted was worth having).
  - `testUnknownIdents` expects only the condition's error: the rest isn't checked while the condition is wrong.
  - `testPosIncomplete6`: the display is `(1 + 2` while typing, but reopening showed `((1 + 2)`, as the content of
    an unclosed bracket was saved as text with brackets of its own (Java too). Fixed in `InvalidOperatorExpression`.
  - `testUnclosedInternal3b`: a stray `]` closed every `@if` and bracket around it, leaving one flat invalid
    expression (Java too). A closing bracket which nothing is waiting for now stays where it is (`ExpressionSaver`).
- The last stubs are written (2026-12-28): `PropFormat.test.ts` (import dialog; `test/support/charsets.ts` no
  longer uses Node libraries, so the browser can), `propUndoAddAndEditData` and `PropExpressionEditor`
  `testEntry` (which takes "var\row" as "row": the editor writes a variable's namespace). `testEntry` timed out
  once in 12 runs in WebKit, not reproduced.
- The four `TableEdits.test.ts` stubs, `@Ignore`d in Java ("TODO restore"), are written (2026-12-27; each passes
  repeatedly in Chromium, and the file in Chromium, Firefox and WebKit). Where the port's behaviour differs
  from what Java's test expected, the test checks what the port does, and these are for the owner:
  - `testAddColumnAtRight`: Java checked no table moved. Adding a column widens the tables, and the grid keeps
    tables apart by moving them to the right, so many derived tables (those already shunted aside by the tall
    Concatenates) move one column right. The test checks the source table stays, and that no table moves up,
    down or left. (This is also the likely cause of `testDeleteTable`'s "selected the table two columns to the
    right": tables are not where the file put them. Before the add, a table of the generated chains is already
    shown 2 or more columns from the position in the file.) A neighbouring table's hat can also lie over an
    add-column arrow or a table's name row (Java collapsed the hats first, and there is no port of that), so
    the tests click one that is uncovered.
  - `testChangeColumnType`: Java expected the value typed into a cell to be read as the new type once the type is
    changed. `editColumn` (as in Java) reads the cell's text as in a file, and the cell editor takes forms the
    file does not (a time with AM/PM, a zoned date and time with the zone's name only), so for such types the
    value stays as invalid text. The test expects the value back where the text reads again, and the text kept
    where it does not. Whether the type change should read the text as the editor does is for the owner.
  - `testTableDrag`: Java's `checkNoOverlap` also checked that no cells overlap, which has no equivalent here
    (the grid is a canvas); it checks that no two tables' areas touch.
- Failing placeholder `HideColumns.test.ts:102`: done (2026-12-24). The branch is unreachable (the test hides at
  most one fewer column than there are), so it now throws "should not hide every column". What hiding every
  column should do isn't specified, in Java either; for the owner.
- Tried 2026-12-24, still not done:
  - `PropGridOverlap.test.ts:88` (`checkHorizSorted`, commented out in Java too): switched on in `testLoad`, it
    fails (e.g. an area that started left of another ends at column 45 against 6), so the grid does not
    keep areas in their original horizontal order. Either that is not meant to hold (then the check stays
    off) or the grid should do it: for the owner.
  - `TestExpressionExplanation`'s "mega" match (commented out in Java): restored (2026-12-28). The engine was
    right; the hand-written expectation was not (variables without "var\", columns with their table's name).
- Never written: `TextImporter`'s GUI test code is done (`PropFormat.test.ts`); `TestRExecution` too, see below.

Test-generator improvements (started 2026-12-23; done so far: `PropRunTransformation.test.ts:54`, a
`testSortMultiple` test, and `TestRExecution.test.ts:178`, `:190`, the values of the AOV results; `GenDataAndTransforms.ts` now generates Joins and Concatenates, see below):
- Done: `RowOps.test.ts:231`, `:259` (`propTestInsertRow` also checks the sorted table's export, with the new
  default row stably sorted into place); `TableEdits.test.ts:196` (a Concatenate of the source with itself
  among the derived tables); `PropRunTransformation.test.ts:242` (`testConcatFailures`: a missing source and
  differing column types, with each way of handling incomplete columns).
- `GenDataAndTransforms.ts` (done): a Join is of two different tables (the Java's problem was joining a table
  with itself, which gives its columns the same names) on a pair of same-typed columns; a Concatenate is of
  tables whose same-named columns have the same type (and, to omit incomplete columns, with at least one
  column in every source: CI's WebKit found a concatenation of an aggregate and a data table with no columns at
  all, which `propManualEdit` can't use). One more case was found: concatenating a table that
  has a "Source" marker column, with the marker on, gives "Duplicate column names" (the engine's own TODO,
  `Concatenate.ts:193`). The engine now renames the marker ("Source 2"), so the generator no longer avoids it.
- Found 2026-12-25 (Java bug, fixed): `RaiseExpression.checkBinaryOp` for a power of 1 returned the
  left-hand type without checking it was a number, so `tag ^ 1{1}` type checked (found by `propTypeCheckFail`
  once RaiseExpression was generated again; fixed in 2402e55, test in `test/engine/expressions/BugFixes.test.ts`).
- Found 2026-12-25, for the owner (they are looking at it): `TableEdits` `testDeleteTable` fails at random
  ("Selected is EntireTableSelection[(4, 170)-(5, 178)] aiming for (2, 170)": the table two columns to the
  right of the target). It is older than the Concatenate added to `TableEdits` (1 failure in 20 local Chromium
  runs at 22f1a46, 1 in 12 at eca291c, 4 in 12 after the grid column-width commits), and the failing cases
  took `VirtualGrid._test_keyboardMoveTo` (the path that bypasses the keys), which presses right until the
  column reaches the target, and skips the target table. Not yet found why.
- Text expressions (2026-12-28): the value generators also call `replace`, `replace many`, `left`, `right`, `middle`,
  `trim`, `split text` and the two joins (`BackwardsText.ts`), and match bodies use `replace` (`BackwardsMatch.ts`).
- Expressions (2026-12-28): the value generators also call `any`, `all`, `none`, `count where`, `select`,
  `apply each`, `combine` and `get single` (`BackwardsHigherOrder.ts`), `add days` and `days between`,
  put `@match` around expressions of any type (forwards), and write units with powers and with parts
  which cancel. Division by zero is not generated.
- Expressions, done: `GenExpressionValueForwards.ts:132` (RaiseExpression is generated again, for a number
  without a unit, to a power of 1 to 3). Not done, each an open-ended "generate more kinds" with no spec in
  the code (ask the owner which kinds matter before starting): `GenExpressionValueForwards.ts:633` (match
  expressions valid for all types); `GenValueBaseE.ts:18`, `:23` (more varied unit expressions);
  `BackwardsFunction.ts:152` (more functions); `BackwardsMatch.ts` (date
  manipulation); `BackwardsNumbers.ts:86` (division by zero: needs a decision on what the expected error is);
  `GenNonsenseExpression.ts:181`; `TFunctionUtil.ts:149` (more higher-order types).
- Formats, done: `GenFormat.ts:78` (text is quoted with `"` or `'`, or not at all, and separators are kept in
  quoted text, `GenFormattedData.ts:119`) and `GenFormat.ts:94` (one-column files; 300 trials of
  `testGuessFormat` pass with them). Not done: `GenFormat.ts:63` (tag and boolean columns),
  `GenFormattedData.ts:76` (X-or-blank columns) and `:78` (random spaces, random content). Done
  (2026-12-28): boolean columns, number-or-blank columns and stray spaces around values which aren't text,
  which found bugs 16 and 17 above. Tag columns don't apply (`GuessFormat` doesn't guess tagged types).
  Random content and `GenImmediateData.ts:55` are still open.
- Other, done: `PropTypecheck.test.ts:137` (no longer applies: the port's `NumberInfo` is only a unit, the
  display info being the numeric column type's); `PropTypecheckIndividual.test.ts:358` (`propAddSubtract` and
  `propTimes`; the tag expressions are still not typechecked there); `TestUnit.test.ts:132` (more failing
  conversions); `TestLoadSaveExpression.test.ts:27` (`testParseUnits`).

## 5. Main risks and how to handle them

1. **Numeric semantics.** Java BigDecimal has scale, and DECIMAL128 rounding plus the
   `long`/`BigDecimal` dual representation affect results and display. *Mitigation (done in
   Phase 1):* canonical decimals, and golden tests that run the original Java number methods
   on the JVM. The same was done for big-math's logarithms in Phase 4.
2. **Value equality.** JS has no `equals`/`hashCode`, so code ported naively silently
   uses identity semantics. *Mitigation:* the equality protocol and `HashMap` from
   Phase 1, plus a lint rule against `Map`/`Set` keyed by domain objects.
3. **Date/time.** `java.time`'s behaviour (formatter parsing and resolving, zone names) is
   subtle. *Mitigation (done in Phase 2):* js-joda, which mirrors java.time, corrected where
   it differs and checked against the JVM by golden tests.
4. **Sync vs async.** Files, clipboard and webR are asynchronous in the browser.
   *Mitigation:* confine async to the edges (file, clipboard and R service interfaces),
   so the engine stays synchronous like the Java.
5. **Behaviour drift in the rebuilt GUI.** Without copying the code, subtle behaviours
   (focus rules, what Enter or Tab does in each context, error display) are easy to
   lose. *Mitigation:* behaviour inventories and reference screenshots for each area,
   GUI tests ported per test method, and review of each area by the project owner
   against the Java app.
6. **Grid performance and layout.** Many tables, very large tables, and widths shared
   between tables in the same grid column. *Mitigation:* the Phase 7 prototype on real
   data before any production grid code.
7. **Matching the expression editor in CodeMirror.** Columnal's editor has unusual
   behaviours. *Mitigation:* the CodeMirror spike (Phase 9 step 1). If CodeMirror can't do something,
   write a custom extension. A fully custom editor is the fallback.
8. **GUI test round trips.** Every check on app state goes through the Playwright
   `window.__test` bridge. *Mitigation:* keep the bridge small and value-based, and
   compare against Vitest browser mode in Phase 7.
9. **Desktop-only behaviours** (native file paths, closing windows, quit, several
   windows). *Mitigation:* map these to browser equivalents (one project per tab, OPFS)
   and document how the corresponding tests changed.

## 6. Decisions

Decided:
- Numbers are canonical decimals (decimal.js configured as DECIMAL128), one representation for
  whole and fractional numbers, so 2.5 and 2.50 are the same value (Phase 1).
- `HashMap`/`HashSet` iterate in insertion order, with a check at each ported Java `HashMap`
  site for whether its order is observable (Phase 1). Where it is, a Java-order mode
  reproduces Java's order (Phase 2).
- Dates and times use js-joda rather than Temporal (Phase 2).
- Generated ANTLR output is not committed. `npm run gen:parsers` runs on install and before
  dev, build, test and typecheck, and takes under a second.
- Engine tests use Vitest (Node). GUI tests use Vitest browser mode (decided in Phase 7, after comparing it
  with Playwright Test).
- The engine is ported faithfully. The GUI is rebuilt natively in HTML to the same
  effect, not translated from JavaFX.
- The UI framework is Vue 3. Solid is the fallback if the Phase 7 grid prototype shows
  performance problems.

- Java bugs found during the port are reported to the project owner, who decides whether to
  fix them (Phase 4). Fixed ones are marked with a `PORT-NOTE`, and the golden tests list them as
  known differences.

- Phase 7, from the evidence of Part A: Vue stays (the grid prototype showed Vue is not the bottleneck); Reka UI
  for headless components; GUI tests in Vitest browser mode rather than Playwright's runner; browser-reserved
  shortcuts remapped as in CONVENTIONS.md "GUI"; and running the engine off the main thread is to be looked at
  soon, before Phase 8's production grid, rather than in Phase 13.
- After the worker spike: the engine runs in a Web Worker, which owns the TableManager, and the GUI talks to it
  by messages. Editors that need engine types while the user types (the expression editor's checking and
  completion; cell editors turned out not to, see Phase 8 step 4) run on the main thread against a copy of the type information
  (tables' columns and types, the TypeManager's types, units), taken when the editor opens: while it is open,
  nothing changes except by the user. The copy is taken once the worker is idle, so it includes any re-run
  still going from an earlier edit. Anything that needs table data rather than types is a request to the worker.
- Phase 12: R runs in webR, self-hosted and loaded only when first needed (its download size is accepted on
  those terms). The engine stays synchronous: R runs first, then the transformation is re-evaluated (see
  Phase 12). Edit's Settings and Java's ban on R in files not saved by Columnal are dropped. webR runs
  with the engine (in the app, in a worker started by the engine's worker), one R session kept between
  runs, which are kept apart by detaching what each attached and emptying the global environment. R
  packages come from repo.r-wasm.org when first needed, and are kept in IndexedDB.

- Phase 13: Chrome, Firefox and Safari are supported (GUI tests in Chromium, Firefox and WebKit); the app
  is a PWA that works offline, R included; the book and tutorials are ported.

Open:
- File loading (measured 2026-12-28, 200,000 rows): 3.0 s for plain columns (Java 2.1 s warm, 2.8 s cold). One
  Optional column made it 12 s (Java 3.5 to 5.5 s), as every line then went to ANTLR; tagged values are now
  read by `PlainDataLine` too (3.6 s). Still left to ANTLR: lines of tables with record, list or zoned
  date-time columns. Of the 3 s, about half is the outer parse of the file (ANTLR, a line at a time). Nothing
  shows until the whole file is loaded.
