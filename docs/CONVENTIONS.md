# Porting conventions

How Java code from [Columnal](https://github.com/neilccbrown/columnal) is translated to TypeScript in this
project. The overall plan is in [PLAN.md](PLAN.md). Progress is in [PORT-STATUS.md](PORT-STATUS.md), which is
regenerated with `npm run port-status`.

The guiding rule: **port the engine faithfully, rebuild the GUI.** Engine code (and the logic pulled
out of the GUI modules) is translated class by class, keeping names and structure so that it can be
reviewed side by side with the Java. Refactoring comes after a module works and its tests pass.

## Layout

| Java | TypeScript |
|---|---|
| `<module>/src/main/java/xyz/columnal/<path>/X.java` (engine modules) | `src/engine/<module>/<path>/X.ts` |
| `<module>/src/main/java/xyz/columnal/<path>/X.java` (GUI modules: logic only) | `src/gui-logic/<module>/<path>/X.ts` |
| Vue GUI (rebuilt, not ported) | `src/gui/` |
| `parsers/src/main/antlr/X.g4` | `src/engine/parsers/antlr/X.g4` (generated output: `src/engine/parsers/generated/`, not committed) |
| `tests-x/src/test/java/test/<path>/X.java` (`tests-basic`, `tests-functions`, `tests-tables`) | `test/engine/tests-x/<path>/X.test.ts` |
| `tests-x/src/test/java/test/<path>/X.java` (`tests-gui-*`) | `test/gui/tests-x/<path>/X.test.ts` (Vitest browser mode) |
| `tests-x/src/test/java/test/<path>/X.java` (`tests-gui-*` that only need `src/gui-logic`) | `test/gui-logic/tests-x/<path>/X.test.ts` |
| `tests-x/src/testFixtures/java/(test\|xyz/columnal)/<path>/X.java` | `test/(engine\|gui)/tests-x/fixtures/<path>/X.ts` |
| Resources (`*.properties`, `builtin_units.txt`, funcdoc and help XML) | `resources/` (see [resources/ORIGIN.md](../resources/ORIGIN.md)) |

- One class per file, with the file named after the class, as in Java.
- New tests with no Java counterpart go in `test/engine/<src-module>/` (for example `test/engine/java/`),
  or `test/gui-logic/<src-module>/` for gui-logic. Directories named `tests-*` contain only ported tests.
- `src/engine/java/` is a TypeScript-only module of Java standard library equivalents, and of the
  small third-party Java classes Columnal used (`Rational` from javaSMT, `Damerau` from
  java-string-similarity, and the logarithms of big-math's `BigDecimalMath`). Any module may use it. It contains `JavaObject` (equals/hashCode/compareTo),
  `HashMap`/`HashSet`, `TreeMap`/`TreeSet`, `JavaBigDecimal` (numbers), `JavaString`, `JavaDouble`,
  `JavaCharacter`, `JavaRandom`, `JavaCollections`, `JavaProperties`, `JavaEnum`, `JavaExceptions`,
  `BitSet`, `DataStreams` (`DataInputStream`/`DataOutputStream` over byte arrays), `JavaFXBeans`
  (`SimpleObjectProperty` and the `ObjectExpression` interface, for logic that used JavaFX properties),
  `Jsoup` (jsoup's `text()`, `wholeText()` and charset-detecting `parse`, over `DOMParser`),
  `StringEscapeUtils` (commons-text's `escapeHtml4`), and `time/` (java.time, see "Dates and times" below).
- Files generated at build time are not committed: the ANTLR parsers (`src/engine/parsers/generated/`)
  and the function details (`src/engine/functions/generated/`, from the funcdoc XML by
  `scripts/gen-funcdoc.mjs`). `npm run gen` makes both, and runs on install and before dev,
  build, test and typecheck.
- `src/engine/anns/` holds type aliases for the Java Checker Framework qualifiers
  (`ExpressionIdentifier`, `TableDataRowIndex`, ...), which document ported signatures.
- `npm run depcheck` enforces the layering: the engine never imports `src/gui` or `src/gui-logic`,
  nothing below `src/gui` imports Vue, and each engine module only imports the modules its Gradle
  module depended on. GUI dependencies of Java engine modules (for example `transformations` on
  `utility-gui`) are dropped, and whatever the engine used from them moves into the engine.
- Imports are relative and use the `.js` extension (`import { X } from "./X.js"`), as ES modules
  require. Type-only imports use `import type` (enforced by `verbatimModuleSyntax`).
- Resources are imported as text with Vite's `?raw` suffix through the `@resources` alias:
  `import units from "@resources/data/builtin_units.txt?raw"`. This works in Vite and in Vitest, and in
  Node scripts run with `node --import tsx --import ./scripts/cli/register-resources.mjs` (as `npm run cli` is).
- Keep the Java formatting style (Allman braces, 4-space indent) in ported code, so that it diffs
  cleanly against the original. Keep the original comments, including `Created by neil on ...`.

## Intentional differences: `PORT-NOTE` and `PORT-DEFERRED`

Whenever ported code deliberately behaves differently from the Java, or a Java bug is preserved,
mark it with a `// PORT-NOTE:` comment explaining why, so differences can be found with `grep`.
A Java bug found during the port is preserved and marked, and reported to the project owner, who
decides whether to fix it (PLAN.md §6). A fixed bug's `PORT-NOTE` starts "bug fix", and the fix gets
a test that fails without it, in the module's `BugFixes.test.ts` (for example
`test/engine/transformations/BugFixes.test.ts`); where a JVM golden test covers the case, the port's
output is also listed in that test's known differences.

Members of a ported class that can't be ported yet (usually because they need a later phase) are
listed in a `// PORT-DEFERRED:` comment. `npm run port-status` reports files containing one as
"parts deferred". Java files that are deliberately not ported at all are listed in
`scripts/port-status.ts`, with the reason.

## Java to TypeScript mappings

### Primitive types and strings

| Java | TypeScript | Notes |
|---|---|---|
| `int`, `short`, `byte` | `number` | Java int arithmetic wraps on overflow and JavaScript's doesn't. Where the Java relies on wrapping (hash codes, random numbers), use `\| 0` and `Math.imul`. |
| `long` | `bigint` | Use `number` only for values that are clearly within ±2^53, such as counts and indices, and say so in a comment. `BigInt.asIntN(64, x)` gives Java's wrapping. |
| `double` | `number` | |
| `float` | `number` | Use `Math.fround` where float rounding matters. |
| `char` | `string` of length 1 | A UTF-16 code unit, exactly like Java. A code point (`int`) is a `number`. |
| `boolean` | `boolean` | |
| `String` | `string` | Both are UTF-16, so `length`, `charAt`, `substring` and `indexOf` behave the same. |
| `Long`/`BigDecimal` as a Columnal number (`@Value Number`) | `Decimal` from `src/engine/java/JavaBigDecimal.ts` | See "Numbers" below. |

`java.lang.String` methods that behave differently from their JavaScript namesakes:

- `trim()`: Java removes only characters ≤ U+0020; use `javaTrim` (`src/engine/java/JavaString.ts`).
- `equals` becomes `===`. `compareTo` becomes `<`/`>`, which also compare UTF-16 code units.
- `replace(CharSequence, CharSequence)`: use `javaReplace`. It replaces every occurrence literally,
  whereas JavaScript's `replaceAll` interprets `$&`, `$1` etc. in a replacement string.
- `split(regex)`: use `javaSplit`, which drops trailing empty strings as Java does.
- `Integer.parseInt`, `Long.parseLong`, `Double.parseDouble`: use `javaParseInt`, `javaParseLong`
  and `javaParseDouble`. Java's rules differ from JavaScript's in many details. For example, Java
  accepts non-ASCII digits and a `1.5f` suffix, and rejects things `Number()` accepts.
- `toLowerCase()`/`toUpperCase()`: JavaScript's versions are locale-independent, like Java's with
  `Locale.ROOT`.
- `Character.isLetter`/`isDigit`/`isAlphabetic`/`isLetterOrDigit`/`isWhitespace`/`toUpperCase`/
  `toLowerCase`: use `src/engine/java/JavaCharacter.ts`. `codePoints()` and `new String(int[], ...)` are
  there too. Java's `isWhitespace` is neither JavaScript's `\s` nor Unicode `White_Space`, and Java's
  char case mappings are one-to-one, unlike JavaScript's `toUpperCase`.
- Regular expressions: Java and JavaScript syntax differ. Always use the `u` flag, and translate
  character classes carefully. For example, Java's `(?U)\s` is `\p{White_Space}`, not `\s`.

The JVM and the browser may use different Unicode versions (Java 21 has Unicode 15). This only affects
recently assigned characters and a few property changes, so it is accepted as a difference. The golden
tests in `test/engine/java/JavaLang.test.ts` list exactly which characters are affected.

### Numbers

Columnal numbers are **canonical decimals**: `Decimal` (a decimal.js type configured as Java's
`MathContext.DECIMAL128`: 34 significant digits, round half even), always in canonical form, where
trailing zeros are not significant (2.5 and 2.50 are the same value) and there is no -0.

- In Java a number was a `Long` or a `BigDecimal`, and a `BigDecimal` kept its scale. The scale only
  showed in how some *computed* results were displayed (`1.25 * 2` showed as `2.50`, and `round(3.0001, 2)`
  as `3.00`, but `round(3, 2)` as `3`). Equality, ordering, grouping and parsing all ignored it.
  Here those displays show without trailing zeros. Everything else matches Java.
- There is one representation: a whole number is a `Decimal` too. Java's `long` fast path never
  changes a value, as `DECIMAL128` holds any `long` exactly. `Utility.withNumber` passes whole numbers
  within long range to the "long" callback.
- Never import `decimal.js` directly (`npm run depcheck` enforces this): its default precision is
  different. Use the helpers in `JavaBigDecimal.ts`: `parseBigDecimal` (Java's `new BigDecimal(String)`
  syntax, including non-ASCII digits), `powDecimal128` (Java's `pow` algorithm, which is not correctly
  rounded), `decimalFromDouble` (`BigDecimal.valueOf(double)`), `decimalFromDoubleExact`
  (`new BigDecimal(double)`), `toPlainString`, `toJavaString` (the Java `toString` of a number),
  `longValue`/`intValue`/`doubleValue`, and `canonical` for any result that could be -0.
- Use `javaDoubleToString` for a double in a user-visible message (Java prints `2.0`, JavaScript `2`).

### Nulls, optionals and collections

- `null` stays `null`; use `T | null` for `@Nullable`, never `undefined`. `Optional<T>` becomes `T | null`,
  unless `null` is itself a valid value.
- `List`/`ImmutableList` become `T[]`/`readonly T[]`. Java `Stream`s become arrays (use a generator
  only where laziness matters), and `Optional<T>`/`OptionalInt` become `T | null`.
- Maps and sets: use JavaScript `Map`/`Set` for string, number or boolean keys, and `HashMap`/`HashSet`
  (`src/engine/java/HashMap.ts`) for object keys (ids, values, Pairs, ...), which compare keys with
  `equals`/`hashCode`. A plain `Map` would compare objects by identity. `ReadonlyMapLike` accepts either.
- **Iteration order:** `new HashMap()`/`new HashSet()` iterate in insertion order, like `LinkedHashMap`
  and Guava's `ImmutableMap`, *not* in Java `HashMap`'s hash order. When porting code that iterates a
  Java `HashMap`/`HashSet`, check whether the order is observable (in output, files, error messages or
  behaviour). If it is, use `HashMap.javaOrder()`/`HashSet.javaOrder()` (with `{ initialCapacity }` if
  the Java passes one, and the entries for Java's copy constructors), and say so in a `PORT-NOTE`. These
  simulate Java 17's hash table, which a golden test checks against the JVM: iteration goes through
  the buckets in order; `set` (Java's `put`) appends to its bucket, while `merge`, `compute` and
  `computeIfAbsent` add at the head of the bucket, as Java does; and the table grows at the same points.
  Use the same method the Java used (`merge` rather than an equivalent `get` and `set`), as it affects
  the order. Java's `HashMap<String, ...>` becomes `HashMap.javaOrder<string, ...>()` in this case,
  rather than a JS `Map`. Guava's `ImmutableMap.copyOf(hashMap)` keeps the order, so becomes
  `new Map(javaOrderMap)`.
- Java's `TreeMap`/`TreeSet` become `TreeMap`/`TreeSet` (`src/engine/java/TreeMap.ts`), which keep
  their keys sorted with `javaCompare` (or a given comparator).
- `List.get(i)` with an index that may be out of range: use `javaListGet` (`JavaCollections.ts`),
  which throws Java's `IndexOutOfBoundsException` rather than returning `undefined`.
- Classes that override `equals`/`hashCode` in Java keep `equals(other: unknown): boolean` and
  `hashCode(): number` methods, with `hashCode` returning a Java int (using `| 0` and `Math.imul`).
  `javaEquals`, `javaHashCode` and `javaCompare` (`JavaObject.ts`) extend the protocol to strings,
  numbers, booleans, `Decimal`s, arrays and JS `Map`/`Set`. Objects without `equals` compare by
  identity, as in Java. `javaObjectsHash(...)` is `Objects.hash(...)`.
- A Java enum's `hashCode()` is an identity hash, which varies between JVM runs, so the port uses the
  ordinal. Nothing may depend on its value (golden tests skip such hash codes).

### Values

A Columnal value (Java `@Value Object`) is the `Value` type in `src/engine/utility/utility/Value.ts`:
`Decimal | boolean | string | TemporalAccessor | TaggedValue | ListEx | Record | ValueFunctionBase`.
`TemporalAccessor` is js-joda's, narrowed to the comparable types (`LocalDate`, `YearMonth`,
`LocalTime`, `LocalDateTime`, `ZonedDateTime`), which are assignable to it directly.

Java checks a value's class at run time in a few places (`Class.cast`, `isAssignableFrom`). Those
checks use `ValueClass` (`DataType.ts`), for example `ValueClass.cast(ValueClass.NUMBER, v)`.

### Dates and times

`java.time` is replaced by [js-joda](https://js-joda.github.io/js-joda/), a port of java.time with the
same classes and methods, imported only through `src/engine/java/time/JavaTime.ts` (`npm run depcheck`
enforces this). `JavaTime.ts` corrects the places where js-joda differs from Java in Columnal's use,
and golden tests (`scripts/golden/datetime.sh`, `zone-data.sh`) check the formatters against the JVM:

- Use `JavaDateTimeFormatterBuilder` instead of `DateTimeFormatterBuilder`. Its zone parsing
  (`appendZoneId`, `appendZoneRegionId`, `appendZoneOrOffsetId`, and `appendZoneTextJava` for
  `appendZoneText`) follows Java's algorithm and uses Java's tables of zone IDs and en-US short zone
  names (`JavaZoneData.ts`, extracted from the JDK). Formatters use the en-US locale.
- `DateTimeFormatter.parse(text, ParsePosition)` is `parseFromPosition(formatter, text, position)`.
- js-joda's `DateTimeParseException` is not a subclass of `DateTimeException`, unlike Java's, so a
  ported `catch (DateTimeException e)` must test `isDateTimeException(e)`.
- `javaMessage(e)` gives the message Java would give for a java.time exception.
- Accepted differences: time-zone rules beyond the tabulated years may differ, and some "Unable to
  obtain X from TemporalAccessor" messages end differently.

### Classes, interfaces and enums

- **Overloaded methods** become one TypeScript method with overload signatures, dispatching on argument
  count or type (see `JavaRandom.nextInt`). If the dispatch would be ambiguous, use distinct names and
  put the Java signature in a comment.
- **Functional interfaces** (`ExFunction`, `SimulationSupplier`, ...) become function types, so calls
  change from `f.apply(x)` to `f(x)`. Variants that only differ in the checked exceptions they declare
  (`either`/`eitherInt`/`eitherEx`, `mapListEx`, ...) are kept, for porting convenience, but are the same.
- **Static nested classes** go in a namespace merged with the outer class, so `Outer.Inner` still works.
  Inner (non-static) classes are the same, but take the outer instance as a constructor argument.
  Anonymous classes become object literals or local classes. Nested classes that Java code imports
  directly (`import ...Utility.ListEx`) are exported at the top level instead, as `Utility.ts` does for
  `ListEx`, `Record` and `EpsilonType`.
- **No class made at each call where the code runs often.** In JavaScript, `new class extends X { ... }()`
  inside a method makes a new class at each call (Java makes one class, once), and code that sees a
  new class each time cannot be optimised: on the engine's paths that run for each row or each column
  this made whole tables several times slower (Phase 13 step 4). There an anonymous class becomes a
  class made once: at module level after the class that uses it (`class RoundInstance extends
  ValueFunction`, for a function's `getInstance`), or a `private static readonly X = class ...` where it
  needs the outer class's private members, with what it captured passed to its constructor. Where the
  body uses protected members of a superclass, a general class taking the body as a function does
  (`GetValue.of`, `ValueFunction.Of`, `ExplainedResult`). A visitor that captures nothing is made once,
  when first needed (`DataTypeUtility.x ??= new class ...`, so no class is defined while modules load).
  An anonymous class on a path that runs rarely (an error, a dialog, building the function list) may
  stay.
- Other interfaces stay interfaces. Default methods move into an abstract base class or helper functions,
  or become optional members where the default just throws (as `DataTypeVisitorEx.function?` does; the
  caller then throws in its place).
- **Visitors** (`DataTypeVisitorEx`, `JellyTypeVisitorEx`, ...) become interfaces, implemented with
  object literals. Java's partial visitor classes (`SpecificDataTypeVisitor`, `FlatDataTypeVisitor`)
  stay classes, and an anonymous Java subclass becomes `new class extends SpecificDataTypeVisitor<R> {
  public override tagged(...) { ... } }()`. Generic exception parameters (`<R, E extends Throwable>`)
  are dropped.
- Where Java has a public final method and an abstract protected overload that subclasses implement
  (`TypeExp.toStyledString()` and `toStyledString(int maxDepth)`), the TypeScript has one public
  method with an optional parameter, and subclasses implement a renamed protected method
  (`toStyledStringDepth`). The comment on the base method says so.
- **Enums**: a numeric TypeScript `enum`, so values keep their declaration order and ordinals. Static
  methods go in a merged `namespace`. Instance methods become namespace functions that take the value
  as their first argument. `values()` and `name()` become `javaEnumValues(E)` and `javaEnumName(E, v)`
  (`src/engine/java/JavaEnum.ts`). An enum that has per-constant fields or behaviour may instead become
  a class with `static readonly` instances; decide case by case. See `parsers/grammar/Versions.ts`.
- **Switch statements** over enums or strings must end with an exhaustiveness check (`const _: never = x`),
  wherever the Java relied on covering every case.

### Class hierarchies split across files

ES modules run a module's imports before its body. If a base class's module imports its
subclasses (because its static methods construct them, as `TypeExp` and `JellyType` do), and the
base module is the first one loaded, a subclass module runs `class X extends Base` before `Base`
exists, and fails. So:

- Such a hierarchy is loaded through a **barrel module** that exports the base class first, then the
  subclasses (`typeExp/TypeExps.ts`, `jellytype/JellyTypes.ts`, `data/data/DataSources.ts`,
  `data/data/columntype/ColumnTypes.ts`, and in `expressions`, `Expressions.ts`,
  `UnitExpressions.ts` and `type/TypeExpressions.ts`). Intermediate base classes
  (`NaryOpExpression`, ...) come before their subclasses, and can't be loaded first either. Every module, including the base and
  subclass modules themselves, imports these classes' values from the barrel. Type-only imports may
  name the class files directly. The dependency-cruiser rules `via-barrel-*` enforce this; add new
  hierarchies to `HIERARCHY_BARRELS` in `.dependency-cruiser.cjs`.
- A static field whose initialiser needs a subclass defined later in the same file becomes a static
  getter returning a module-level constant defined after the subclasses (as `DataType.NUMBER` does).
- `test/engine/ModuleLoading.test.ts` loads every engine module first, in a fresh module registry,
  to catch initialisation-order errors from cycles.

### Threads, files and charsets

- The engine is single-threaded. `Workers.onWorkerThread` is a task queue (Phase 1), and JavaFX's
  `Platform.runLater` is `src/engine/java/Platform.ts`, which runs the callbacks in a later task
  (tests can run them at once with `Platform._test_runPending()`).
- `java.io.File` is `JavaFile` (`src/engine/java/JavaFile.ts`): a POSIX path plus the file's contents,
  read in advance, because reading files in the browser is asynchronous. `readAllBytes()` throws
  `IOException` if there are no contents.
- Running R (Java: an `R` process, waited for) is asynchronous too: R runs in webR
  (`WebRSession`). The engine's `RExecution.runRExpression` stays synchronous by answering from results
  already worked out, or else recording the request and throwing `RExecution.RunningException`; the host
  runs the requests (`RExecution.runWaiting`) and re-evaluates what asked (Phase 12). Tests that wait for
  R, as Java's did, use `RExecution.runRExpressionNow`.
- `java.nio.charset.Charset` is `Charset` (`src/engine/java/JavaCharset.ts`), which decodes with
  `TextDecoder` and has only the charsets that it supports, under their Java names. As in Java, a
  byte order mark is kept except by `UTF-16`. Tests that need to *encode* a charset use `iconv-lite`.
- Guava's `ImmutableMap.Builder` is a `Map`/`HashMap` filled with `immutableMapBuilderPut`
  (`JavaCollections.ts`), which throws on a duplicate key as Guava does.
- `String.getBytes(UTF_8)` is `javaUtf8Bytes` (`JavaString.ts`), and a `(int)` cast of a double is
  `javaDoubleToInt` (`JavaDouble.ts`).
- `ZoneId.systemDefault()` is `javaSystemDefaultZone()` (`time/JavaTime.ts`), which uses the zone that
  `Intl` reports (js-joda's own `systemDefault` is a fixed offset). `String.compareToIgnoreCase` is
  `javaCompareToIgnoreCase` (`JavaString.ts`).
- `List.addAll(index, items)` is `javaListAddAll` (`JavaCollections.ts`). Do not use
  `list.splice(index, 0, ...items)` where `items` can be large: the spread fails beyond about
  100,000 items.

### Exceptions

- Java exceptions become `Error` subclasses with the same names (`UserException` and
  `InternalException` in Phase 1, and `NumberFormatException` in `src/engine/java/JavaString.ts`).
- TypeScript `catch` catches everything, so a ported `catch (SomeException e)` must re-throw anything
  else: `catch (e) { if (!(e instanceof SomeException)) throw e; ... }`.
- `IllegalArgumentException` from Java's built-in classes usually becomes a `RangeError` or `TypeError`
  from the JavaScript equivalent. Tests should expect that. A `StackOverflowError` is a `RangeError`
  ("Maximum call stack size exceeded").

### Annotations

- `@OnThread(...)` is dropped, unless it says something important about threading (then keep it as a comment).
- `@Nullable` becomes `| null`. `@Value` and `@ImmediateValue` become the `Value` type. Identifier
  annotations become the aliases in `src/engine/anns/` (`ExpressionIdentifier`, `UnitIdentifier`, ...).

## Grammars

The ANTLR grammars are copied from the Java original, with these changes, each noted at the top of
the affected grammar file:

- Embedded actions and predicates are translated to TypeScript, for example `getText()` becomes
  `this.text` and `_input.LT(1)` becomes `this.tokenStream.LT(1)`, and Java's `trim()` becomes `javaTrim`.
- In `ExpressionParser` and `ExpressionParser2`, the rules `match` and `terminal` are renamed to
  `matchExpression` and `terminalExpression`, so the generated names are `MatchExpressionContext`,
  `visitMatchExpression` and so on. TypeScript cannot have both a `match` rule method and
  `Parser.match`, or a `visitTerminal(TerminalContext)` alongside `ParseTreeVisitor.visitTerminal`. In
  `ExpressionParser` (v1), `constructor` is renamed to `constructorExpression`, because antlr-ng does not
  escape the child accessor it generates for that name.
- In `ExpressionParser2`, the operator rules are left-factored: `topLevelExpression : expression
  operatorRest?`, where each operator's rule (`addSubtractRest`, `timesRest` and so on) is what follows
  its first operand. Java's rules each began with the first operand, so choosing one meant looking
  ahead past the whole of it, at every level of nesting (seconds, and hundreds of megabytes of
  prediction cache, for a long expression). The same text is accepted, and compiles to the same
  expressions (`test/engine/parsers/ExpressionGrammar.test.ts`).
- `\p{Alpha}` and `\p{Digit}` become `\p{Alphabetic}` and `\p{Nd}`. Java ANTLR resolves the aliases
  to exactly those sets; antlr-ng doesn't recognise the aliases.
- A `@header` in an imported grammar (`StringLexerShared`) is inherited by every grammar that imports
  it, so those grammars must not declare the same import again.

`npm run gen:parsers` makes every generated lexer extend `JavaLexer` (`parsers/grammar/JavaLexer.ts`)
instead of antlr4ng's `Lexer`. antlr4ng ignores an action that sets a token's text to `""` (it tests
`if (text)` where Java tests `text != null`), which broke empty string literals and blank lines in
saved files; `JavaLexer` restores Java's behaviour.

The parsers are regenerated (in under a second) by `npm run gen:parsers`. That also runs automatically on
install and before `dev`, `build`, `test` and `typecheck`.

## GUI logic (`src/gui-logic`)

- Only the logic of a GUI module's class is ported, keeping its name, structure and members; the
  file's header says what is left to the GUI (`PORT-DEFERRED`, with the phase). A class that is all
  logic in a JavaFX shell (`VirtualGrid`, `EditorDisplay`, `LexCompletionList`) keeps its logic and
  drops its nodes, layout and painting.
- What the logic needs from the GUI is a settable static hook that does nothing (or something simple)
  until the GUI sets it: `RecogniserDocument.showErrorAlert`, `NumberColumnFormatter.measureDigitSizes`,
  `DocWindow.show`, `EditorDisplay.openFurtherDetails`, `ExpressionLexer.getStylesheet`; or an interface
  the GUI implements, such as `VirtualGrid.Display`. Dialogs that the engine opened (the import
  choices, picking a table or importer) are the callback interface `ImporterDialogs`, where a cancelled
  dialog is `null`.
- Key handlers become methods taking Java's `KeyCode` name (`"LEFT"`, `"BACK_SPACE"`, ...) and the
  modifiers, which return false for keys left to the GUI (see `EditorDisplay.keyPressed`). Focus comes
  in through a method the GUI calls (`EditorDisplay.focusChanged`).
- JavaFX `Node` arguments that are only passed on to the GUI (such as `toRightOf` for a popup) are
  `unknown`.
- `test/gui-logic/ModuleLoading.test.ts` loads every gui-logic module first, as the engine's does.

## Tests

- Keep each Java test method's name as the test name: `test("testFoo", ...)` or
  `propertyTest("testFoo", ...)`. `npm run port-status` matches test methods by name.
- JUnit assertions come from `test/support/junit.ts`. `assertEquals` uses Java `equals` semantics
  (`javaEquals`), not Vitest's deep equality. Hamcrest matchers are in `test/support/hamcrest.ts`.
- junit-quickcheck is replaced by `test/support/quickcheck.ts`, built on fast-check:
  - `@Property(trials = N)` with `@From(Gen.class)` parameters becomes
    `propertyTest(name, [new Gen()], (x) => ..., { trials: N })`.
  - `@When(seed = N)` becomes `{ seed: N }`. It fixes the seed for the whole run, not for a single parameter.
  - Generators extend `Generator<T>` and implement `generate(SourceOfRandomness, GenerationStatus)`.
    A `doShrink` override is used for shrinking, as in junit-quickcheck.
  - **Pitfall:** `SourceOfRandomness.nextInt(min, max)` includes `max`, while
    `JavaRandom.nextInt(origin, bound)` (java.util.Random) excludes `bound`. The Java tests use both forms.
  - `Assume.*` inside a property discards the trial (`fc.pre`).
  - A parameter with several `@From` generators uses `new CompositeGenerator([...])`, which picks
    one at random for each value, and junit-quickcheck's enum generator (also used for
    `@From(Ctor.class)` of a class built from an enum) is `EnumGenerator`.
- A test in a GUI test module that doesn't use the GUI (such as `TestFromDoc`) is ported as a
  Vitest test under `test/engine/tests-gui-x/`, and listed in `ENGINE_TESTS_IN_GUI_MODULES` in
  `scripts/port-status.ts`.
- A GUI test that only needs the logic in `src/gui-logic` once its GUI steps are replaced (typing
  becomes `EditorDisplay.keyTyped`, a popup's contents become what the logic would show) is ported as a
  Vitest test under `test/gui-logic/tests-gui-x/`, and listed in `GUI_LOGIC_TESTS_IN_GUI_MODULES`; what
  it checks of the screen (popups showing, positions) is left to the GUI phase, and its header says so.
  The expression, type and unit editor tests share a harness in `test/gui-logic/lex-editor/`
  (`EditorHarness.ts`: an editor's content and display, typing, completions, quick fixes).
- A Java test that is `@Ignore`d is ported as `test.skip` (or `propertyTest.skip`), with the reason.
  A test that fails because of a Java bug awaiting a decision is also skipped, with the bug.
- Tests that need `DOMParser` (the HTML importer) start with `// @vitest-environment jsdom`.
- A helper class in a test directory (one with no test methods, such as a generator) is a plain
  module, `X.ts`, not a `.test.ts` file.
- `java.util.Random` is `JavaRandom`, which is bit-for-bit compatible. So tests with fixed seeds generate
  the same data as on the JVM.
- **Golden values:** where Java behaviour is subtle, generate expected values from the real JVM rather
  than reasoning about it. Scripts in `scripts/golden/` run Java code and write the expected results
  to `test/.../golden/` files, which the tests replay. Where possible a harness runs the *original*
  Columnal methods: `extract-java-methods.py` copies them out of `reference/columnal` (from
  `npm run fetch-reference`) into a single-file Java program. Examples: `numbers.sh` (the number
  utilities, 4,000 cases), `java-lang.sh` and `grammar-utility.sh`. Known, deliberate differences are
  listed explicitly in the test, with their `PORT-NOTE`. Where a golden file is a whole output per
  input and a bug fix changes it (as in `ImportersGolden.test.ts`), the test lists the inputs and
  bugs in `KNOWN_DIFFERENCES` and checks the port against `golden/port-*.txt`: the port's output
  (written with `DUMP_PORT_OUTPUT=<dir>`), each changed line reviewed as coming from a fix. A fix
  can change other inputs' outputs too, so review every changed golden file, not just the case that
  found the bug.
- For whole classes, `scripts/golden/build-columnal-jvm.sh` compiles the original engine modules
  (so far up to `transformations`, with a stand-in for the one GUI method `transformations` uses) into `reference/jvm/classes`: it downloads the Maven dependencies (checking
  their SHA-1s), generates the Java parsers with ANTLR 4.11, and strips the Checker Framework
  annotations. A harness such as `scripts/golden/java/TypesHarness.java` then calls the real classes,
  printing `section|input|output` lines that a test replays (`test/engine/types/TypesGolden.test.ts`).
  Cases generated from `java.util.Random` seeds make exactly the same calls in Java and in the test,
  which `JavaRandom` makes possible. For saved files, `scripts/golden/data.sh` has the port generate
  random `.rec` files, which `DataHarness.java` loads into the original `TableManager` and saves
  again; `test/engine/data/DataGolden.test.ts` checks that the port saves them identically.
  `scripts/golden/transformations.sh` does the same with transformations, and also has Java write the
  computed contents of every table, which `test/engine/transformations/TransformationsGolden.test.ts`
  compares with the port's. `scripts/golden/importers.sh` builds the original importers and exporters
  (`build-importers-jvm.sh`, with POI, jsoup and commons-text, and stand-ins for their dialogs) and runs
  them on inputs the port generates, for `test/engine/importers/ImportersGolden.test.ts`.
- **Comparing whole files with Java:** `npm run cli -- <file.rec> <dir>` loads a saved file with the
  port, recomputes it, and writes it saved again, the contents of every table, and each table exported
  in every format; `scripts/compare-with-java.sh <file.rec>...` runs that and its Java counterpart
  (`scripts/golden/java/CliHarness.java`) on any files, such as real-world ones, and shows the
  differences. The script lists the known ones.
- New TS-only tests (for code with no Java test) go in `test/engine/<module>/`.
- GUI tests are ported per test method, at the level of behaviour (PLAN.md §3b), as Vitest browser mode tests
  (`npm run test:gui`, `vitest.browser.config.ts`, type-checked by `tsconfig.browser-tests.json`). They run in
  Chromium with the app: a test mounts the component it needs (`render` from `vitest-browser-vue`), acts
  through `userEvent` and `page` (`vitest/browser`), and checks the engine's objects directly: the app gets
  its engine through an `InPageTransport` (`src/gui/engine/transports.ts`), whose `host.tableManager` is the
  engine's, rather than the worker. Tests in one file share the engine's module state (as the Java tests
  shared a JVM). `userEvent.click(element)` turns the element into a selector, which can become ambiguous if
  the page changes before it runs; prefer locators (`page.getByRole`, `getByTestId`), or wait for the engine
  to finish (`EngineClient.whenIdle()`) first. `getByText("…")` with a string didn't find an element by
  part of its text; use a regex for that. Libraries the tests load are pre-bundled (`optimizeDeps` in
  `vitest.browser.config.ts`): when Vite found one mid-run it reloaded with two copies of Vue. The test
  files run one at a time (`fileParallelism: false`): files in parallel share the browser's keyboard
  focus, so one file's typing can land in another's field.
- GUI tests wait for the cause of a change rather than for a time (from Phase 13): `settled()`
  (`test/gui/base/settled.ts`) resolves once each running engine is idle, with its events received, Vue
  has updated the page and two frames are drawn, again while the page asked the engine for more; then a
  test checks once (also that something didn't happen). `pageUpdated()` is the page's part alone, and
  `allSaved(app)` (`test/gui/fixtures/app.ts`) also waits for the project's saves and undo.
  `keyboardMoveTo` waits for the grid's smooth scroll to end (the grid marks its scroller,
  `data-smooth-scrolling`, until `scrollend`). Where a change has no such cause, poll for it (`vi.waitUntil`,
  `expect.poll`; 5 s, `test/gui/setup.ts`). A fixed sleep is left only where the timing is what's tested
  (a hover's delay, clicks apart so as not to be a double click, a dialog's window of 200 to 300 ms for
  what was focused or pressed lately, undo's grouping), with a comment saying so.
- The Java GUI tests' generic traits are helpers in `test/gui/base/` (one module per trait, e.g.
  `selectGivenComboBoxItem` in `comboUtil.ts`); the traits for tables, types and expressions join them in the
  phases that build those. The clipboard works in tests (the browser config grants the permissions).

## GUI (from Phase 7)

- Vue 3 with `<script setup lang="ts">`, and Reka UI for headless components (dialogs, menus, tooltips,
  combo boxes).
- Design tokens (the Java SCSS's colours, fonts and sizes) are CSS custom properties in
  `src/gui/styles/tokens.css`, named after the SCSS variables; the fonts are in `src/gui/styles/fonts.css`.
- Text comes from the translation files, as in Java: `t(key)` and `label(key)` (`src/gui/i18n.ts`). Shortcuts
  come from the labels (`label(key).shortcut`, bound with `useShortcut`, shown with `shortcutText`).
- Keyboard shortcuts are the Java app's, except those a browser keeps for itself (decided in Phase 7): Exit
  (Ctrl/Cmd+Q) is dropped, as closing the tab does it; New project (Ctrl/Cmd+N), Close project (Ctrl/Cmd+W)
  and Task Manager (Shift+Esc) become Alt+Shift+N, Alt+Shift+W and Alt+Shift+Esc; the grid's F11 (copy) is
  dropped, leaving Ctrl/Cmd+C. Open, Save as, Undo and Find keep their Java shortcuts.
- Tab follows each browser's own setting (decided in Phase 13): Safari's Tab moves only between text fields
  unless its "Press Tab to highlight each item" is on (Option+Tab reaches each item), and the app doesn't
  override that with `tabindex`. GUI tests press Tab through `push("Tab")` or `TAB`
  (`test/gui/base/keyboard.ts`), which is Option+Tab in WebKit.
- Capture a pointer with `capturePointer` (`src/gui/pointer.ts`), not `setPointerCapture`, which Firefox and
  Safari throw from for a pointer that isn't active.
- The engine runs in a Web Worker (`src/gui/engine/`): the GUI asks it things with
  `EngineClient.request(method, ...)` (the methods are `EngineApi`'s, in `protocol.ts`) and follows its
  events (e.g. `EngineTablesStore`). Only plain data crosses, never engine objects. Editors that need engine
  types while the user types work on the main thread from a copy of the type information (PLAN.md §6).
- Engine objects must never be made reactive. Don't wrap them in `reactive()` or a deep `ref()`; use
  `markRaw`/`shallowRef`. The UI tracks engine changes through version counters (PLAN.md §2b).
