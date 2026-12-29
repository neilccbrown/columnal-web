// The topics which the get_help tool gives an AI, about Columnal's types and expressions.  Their
// examples are written as typed, and are all run by test/engine/ai/Help.test.ts, so that they can't
// go out of date.  (The app's own documentation shows expressions as saved in a file, which an AI
// mustn't copy.)

// An expression, and its value in the test's table (see Help.test.ts)
export type HelpExample = readonly [expression: string, value: string];

export interface HelpTopic
{
    readonly text: string;
    // Each usable in a calculate of a table "People", with columns Name (Text), Score (Number),
    // Born (Date) and Age (Optional(Number))
    readonly examples?: readonly HelpExample[];
}

// Also in the instructions, as Optional values are common
export const OPTIONAL_EXAMPLES: readonly HelpExample[] = [
    ["get optional or(Age, 0)", "30"],
    ["@match Age @case Is(a) @given a >= 18 @then \"adult\" @case Is(_) @then \"child\" @case None @then \"unknown\" @endmatch", "\"adult\""],
    ["@if Score < 0 @then None @else Is(Score) @endif", "Is(72)"],
];

export const HELP_TOPICS = {
    types: {
        text: `The types, as written for create_data_table, with how their values are written there:
- Number, or with units, Number{m}, Number{m/s}: 12.5 (no units in the value)
- Text: hello (as it is, without quotes)
- Boolean: true
- Date: 2020-01-31.  DateYM (a year and month): 2020-01
- Time: 14:30:00.  DateTime: 2020-01-31 14:30:00.  DateTimeZoned: 2020-01-31 14:30:00 Europe/London
- Optional(type), a value which may be missing: None, or Is(value), e.g. Is(12.5)
- A list, [type]: [1, 2, 3]
- A record, (x: Number, y: Text): (x: 1, y: "a")
- A declared type (see below), by its name: one of its tags, e.g. Red, or Other("mauve")
These nest, e.g. [Optional(Date)].  Inside another value, Text does need quotes: Is("hello").

add_type declares a new type.  In expressions its tags are written as in values, e.g. Red or
Other("mauve"), or Colour\\Red if another type has a tag of the same name; match on them as for
Optional (see the "match" topic).`,
    },
    optional: {
        text: `Optional(t) is for values which may be missing: each is None, or Is(value).  An Optional(Number)
can't be used as a Number: take the value out first, with get optional or(x, default), with a match
(see the "match" topic), or with @if x =~ Is(v) @then ... v ... @else ... @endif.  get optional(x) is
an error if x is None.  get optionals from list(xs) keeps a list's present values, e.g. for an
aggregate of an Optional column.  None on its own has no particular type: it needs a context, such as
the other branch of an @if, which says which Optional it is.`,
        examples: [
            ...OPTIONAL_EXAMPLES,
            ["@if Age =~ Is(a) @then a + 1 @else 0 @endif", "31"],
            ["get optional(Age) * 2", "60"],
            ["get optionals from list([Age, None])", "[30]"],
        ],
    },
    match: {
        text: `@match value @case pattern @then result ... @endmatch gives the result of the first case which
matches (it is an error if none does).  A pattern may be a value, a tag or constructor such as
Is(x) (which names the content), a name (which matches anything), or _ (anything, unnamed).
@given adds a condition to a case, and @orcase another pattern for the same result.  =~ tests a
value against one pattern.`,
        examples: [
            ["@match Score @case n @given n >= 50 @then \"Pass\" @case _ @then \"Fail\" @endmatch", "\"Pass\""],
            ["@match Name @case \"Bob\" @orcase \"Robert\" @then 1 @case _ @then 0 @endmatch", "0"],
            ["Name =~ (\"Al\" ; _)", "true"],
            ["Score =~ (70 ± 5)", "true"],
        ],
    },
    definitions: {
        text: `@define name = value, other = value @then result @enddefine names values for use in the result
(bracket a value which has operators).  @function(a, b) @then body @endfunction is a function, and
? makes a short one: ? + 1.`,
        examples: [
            ["@define double = (Score * 2) @then double + 1 @enddefine", "145"],
            ["@define half = @function(x) @then x / 2 @endfunction @then half(Score) @enddefine", "36"],
            ["apply each([1, 2], ? + 1)", "[2, 3]"],
        ],
    },
    dates: {
        text: `Date and time literals are written date{2020-01-31}, dateym{2020-01}, time{14:30} and
datetime{2020-01-31 14:30}.  Use search_functions with "date" or "time" for more functions.`,
        examples: [
            ["Born < date{2010-01-01}", "true"],
            ["days between(Born, date{2001-03-24})", "10"],
        ],
    },
    "columns, lists and records": {
        text: `A column's name is its value on the current row, and Table#Column is the whole column, as a
list (in an aggregate, the plain name is already the group's list).  row is the row number, from 1.
Lists are written [1, 2], and records (x: 1, y: "a"), whose fields are read with #.`,
        examples: [
            ["sum(People#Score)", "72"],
            ["element(People#Name, row)", "\"Alice\""],
            ["(x: Score, y: Name)#x", "72"],
        ],
    },
    units: {
        text: `Numbers may have units, which are checked: add and compare only like units.  Multiply by
1{unit} to add a unit to a plain number, divide by it to remove it, and convert with convert unit.
Many units are built in; add_unit declares others.`,
        examples: [
            ["(Score * 1{s}) / 1{s}", "72"],
            ["convert unit(unit{s}, 2{minute})", "120"],
        ],
    },
    checks: {
        text: `A check (add_check) tests something about a table, showing OK or Fail.  It gives no rows and
changes nothing: other tables are unaffected by a failure.  It is re-run when its source changes.
Its type says what the expression must do:
- ALL_ROWS: be true for every row, e.g. Score >= 0
- ANY_ROW: be true for at least one row, e.g. Score > 50
- NO_ROWS: be true for no row, e.g. Name = ""
- STANDALONE: be true, evaluated once, with whole columns as Table#Column, e.g. sum(People#Score) > 0`,
    },
} as const satisfies Readonly<Record<string, HelpTopic>>;

export function helpText(topic: HelpTopic): string
{
    if (topic.examples === undefined)
        return topic.text;
    return `${topic.text}\n\nExamples:\n${topic.examples.map(([e, v]) => `- ${e}  gives  ${v}`).join("\n")}`;
}
