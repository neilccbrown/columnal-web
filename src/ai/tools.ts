// The tools through which an AI reads and changes a project, whatever connects it (an in-app pane, an
// MCP server...).  They make the same requests of the engine as the GUI does (EngineClient), so their
// changes show, save and undo as the user's own do.  Tables and columns are named, not identified by
// versions and indexes, and expressions are written as a user types them.
//
// Not offered: R transformations (running AI-written code needs the user's approval, which nothing
// here can ask for), manual edits, and importing files.
import { DataTypeUtility } from "../engine/types/data/datatype/DataTypeUtility.js";
import type { TypeManager } from "../engine/types/data/datatype/TypeManager.js";
import { InternalException } from "../engine/utility-error/error/InternalException.js";
import { UserException } from "../engine/utility-error/error/UserException.js";
import { FunctionList } from "../engine/functions/transformations/function/FunctionList.js";
import type { EngineClient } from "../gui/engine/EngineClient.js";
import type { CellContent, EngineAlert, NewColumnDetails, TableInfo, TransformationDetails, TransformationKind } from "../gui/engine/protocol.js";
import { copyTypeManager, typeInfoOf } from "../gui/project/typeCopy.js";
import { declareType, declareUnit, type NewTag, type NewUnit } from "./declarations.js";
import { compileExpression, compileType, typedExpression, type ExpressionContext } from "./expressions.js";
import { HELP_TOPICS, helpText } from "./help.js";
import { object, validate, type ObjectSchema, type Schema } from "./schema.js";
import { ToolError } from "./ToolError.js";

export interface ToolOptions
{
    // Whether the user lets cell values be sent to the AI (names, types and expressions always are)
    readonly allowData: boolean;
}

export interface ToolDefinition
{
    readonly name: string;
    readonly description: string;
    readonly inputSchema: ObjectSchema;
    // Whether it can change the project
    readonly mutates: boolean;
}

export type ToolResult = { readonly ok: true, readonly value: unknown } | { readonly ok: false, readonly error: string };

interface Tool extends ToolDefinition
{
    run(session: Session, input: Readonly<Record<string, unknown>>): Promise<unknown>;
}

const MAX_ROWS = 200;
const MAX_FUNCTIONS = 30;

const text = (description: string): Schema => ({ type: "string", description });
const list = (items: Schema, description: string): Schema => ({ type: "array", items, description });
const NAME = text("The new table's name; leave out for an automatic one");
const SOURCE = text("The source table's name");
const CHECK_TYPES = ["ALL_ROWS", "ANY_ROW", "NO_ROWS", "STANDALONE"] as const;
const NEW_COLUMNS: Schema = list(object({ name: text("The column's name"), expression: text("Its expression") }), "The columns to calculate");

type NamedExpression = { readonly name: string, readonly expression: string };

// A new column's details for the engine, from its type as typed
function newColumn(typeManager: TypeManager, name: string, typed: string): NewColumnDetails
{
    const { type, saved } = compileType(typeManager, typed);
    try
    {
        // (The default is what rows hold until they are filled in)
        return { columnName: name, type: saved, defaultValue: DataTypeUtility.valueToString(DataTypeUtility.makeDefaultValue(type)) };
    }
    catch (e)
    {
        if (!(e instanceof UserException || e instanceof InternalException))
            throw e;
        throw new ToolError(`A column can't have the type "${typed}": ${e.message}`);
    }
}

// The engine requests of one tool call
class Session
{
    public constructor(public readonly client: EngineClient, public readonly options: ToolOptions)
    {
    }

    public async tables(): Promise<readonly TableInfo[]>
    {
        return this.client.request("tableList");
    }

    public async table(name: string): Promise<TableInfo>
    {
        const tables = await this.tables();
        const table = tables.find(t => t.id === name);
        if (table === undefined)
            throw new ToolError(`There is no table "${name}". The tables are: ${tables.map(t => t.id).join(", ") || "(none)"}`);
        return table;
    }

    public columnsExist(table: TableInfo, columns: readonly string[]): void
    {
        const missing = columns.filter(c => !table.columnNames.includes(c));
        if (missing.length > 0)
            throw new ToolError(`Table "${table.id}" has no column ${missing.map(c => `"${c}"`).join(", ")}. It has: ${table.columnNames.join(", ")}`);
    }

    public checkAlert(alert: EngineAlert | null | { readonly id: string }): void
    {
        if (alert !== null && "message" in alert)
            throw new ToolError(`${alert.title}: ${alert.message}`);
    }

    // Changes a copy of the declared types and units, then gives them to the engine
    public async declare(change: (typeManager: TypeManager) => void): Promise<void>
    {
        const typeManager = await copyTypeManager(this.client);
        change(typeManager);
        this.checkAlert(await this.client.request("setTypeInfo", typeInfoOf(typeManager)));
    }

    // Somewhere to the right of everything, for tables which the engine doesn't place
    public async freeColumn(): Promise<number>
    {
        return Math.max(1, ...(await this.tables()).map(t => t.column + t.columnNames.length + 2));
    }

    // Does something which makes one table, and gives its id
    public async creating(make: () => Promise<void>): Promise<string>
    {
        const before = new Set((await this.tables()).map(t => t.id));
        await make();
        const made = (await this.tables()).find(t => !before.has(t.id));
        if (made === undefined)
            throw new ToolError("No table was made");
        return made.id;
    }

    // Makes a transformation and sets it up, deleting it again if setting it up fails.  Setting it up
    // may rename it, so it gives the id it ends with.
    public async transformation(kind: TransformationKind, src: string | null, name: string | undefined, setUp: (id: string) => Promise<void>): Promise<unknown>
    {
        if (name !== undefined && (await this.tables()).some(t => t.id === name))
            throw new ToolError(`There is already a table "${name}"`);
        const before = new Set((await this.tables()).map(t => t.id));
        // (Without a source table, the engine places it to the right of the last table)
        const rightOf = src ?? [...await this.tables()].sort((a, b) => b.column - a.column)[0]?.id ?? null;
        const made = await this.client.request("createTransformation", kind, src, null, rightOf);
        if (!("id" in made))
            throw new ToolError(`${made.title}: ${made.message}`);
        let id = made.id;
        const current = async (): Promise<string> => (await this.tables()).find(t => !before.has(t.id))?.id ?? id;
        try
        {
            await setUp(id);
            id = await current();
            if (name !== undefined)
                id = await this.rename(id, name);
        }
        catch (e)
        {
            await this.client.request("deleteTable", await current());
            throw e;
        }
        return this.outcome(id);
    }

    public async rename(id: string, name: string): Promise<string>
    {
        if (id === name)
            return id;
        this.checkAlert(await this.client.request("renameTable", id, name));
        const tables = await this.tables();
        if (!tables.some(t => t.id === name))
            throw new ToolError(`Could not rename "${id}" to "${name}"`);
        return name;
    }

    // What a table is now: enough for the AI to tell whether its change did what it meant
    public async outcome(id: string): Promise<unknown>
    {
        let info = await this.table(id);
        // (Counting the rows finds errors which only show then, such as a Filter's)
        const rowCount = info.check !== null || info.error !== null ? null : await this.client.request("length", info.id, info.version);
        await this.client.request("idle");
        info = await this.table(id);
        return {
            table: info.id,
            columns: info.columnNames.map((name, i) => ({ name, type: info.columnTypes[i] })),
            ...(rowCount === null ? {} : { rowCount }),
            ...(info.error === null ? {} : { error: info.error }),
            ...(info.check === null ? {} : { checkResult: info.check.text }),
        };
    }

    public async describe(info: TableInfo): Promise<unknown>
    {
        const details = await this.client.request("transformationDetails", info.id);
        return {
            ...await this.outcome(info.id) as object,
            ...(details === null ? { kind: info.kind } : { definition: await this.definition(info.id, details) }),
        };
    }

    private async definition(id: string, details: TransformationDetails): Promise<unknown>
    {
        const typed = (context: ExpressionContext, saved: string): Promise<string> => typedExpression(this.client, context, saved);
        switch (details.kind)
        {
            case "filter":
                return { ...details, expression: await typed({ kind: "filter", table: id, src: details.src }, details.expression) };
            case "check":
                return { ...details, expression: await typed({ kind: "check", src: details.src, checkType: details.checkType }, details.expression) };
            case "aggregate":
            {
                const columns: NamedExpression[] = [];
                for (const [name, saved] of details.columns)
                    columns.push({ name, expression: await typed({ kind: "aggregate", table: id, src: details.src, splitBy: details.splitBy }, saved) });
                return { ...details, columns };
            }
            case "manualEdit":
                return { kind: details.kind, src: details.src };
            default:
                return details;
        }
    }

    public async calculateDefinition(info: TableInfo): Promise<unknown>
    {
        const src = info.calculate!.src;
        const source = await this.table(src);
        const columns: NamedExpression[] = [];
        for (const name of info.columnNames)
        {
            const column = await this.client.request("calculateColumn", info.id, name);
            // (For a column copied from the source, it gives the column's name)
            if (column === null || column.expression === null)
                continue;
            const expression = await typedExpression(this.client, { kind: "calculate", table: info.id, src }, column.expression);
            if (!(expression === name && source.columnNames.includes(name)))
                columns.push({ name, expression });
        }
        return { kind: "calculate", src, columns };
    }

    public async cells(info: TableInfo, firstRow: number, count: number): Promise<readonly (readonly CellContent[])[]>
    {
        const length = await this.client.request("length", info.id, info.version) ?? 0;
        const last = Math.min(length, firstRow + count);
        return last <= firstRow ? [] : await this.client.request("rows", info.id, info.version, firstRow, last) ?? [];
    }
}

const TOOLS: readonly Tool[] = [
    {
        name: "list_tables",
        description: "Every table in the project: its columns and types, row count, any error, and for a transformation how it is defined.",
        inputSchema: object({}),
        mutates: false,
        async run(session)
        {
            const described: unknown[] = [];
            for (const info of await session.tables())
            {
                const table = await session.describe(info) as object;
                described.push(info.calculate === null ? table : { ...table, definition: await session.calculateDefinition(info) });
            }
            return described;
        },
    },
    {
        name: "read_rows",
        description: `Values from a table's rows (at most ${MAX_ROWS} at a time). Only available if the user allows data to be shared.`,
        inputSchema: object({ table: text("The table's name"), firstRow: { type: "integer", minimum: 0, description: "From 0" }, count: { type: "integer", minimum: 1, maximum: MAX_ROWS } }, ["firstRow", "count"]),
        mutates: false,
        async run(session, input)
        {
            if (!session.options.allowData)
                throw new ToolError("The user has not allowed table data to be shared with you. Work from names and types, or ask them to allow it.");
            const info = await session.table(input["table"] as string);
            const rows = await session.cells(info, input["firstRow"] as number | undefined ?? 0, input["count"] as number | undefined ?? 20);
            return { columns: info.columnNames, rows: rows.map(r => r.map(c => c.kind === "value" ? c.text : { [c.kind]: c.text })) };
        },
    },
    {
        name: "search_functions",
        description: "Finds functions usable in expressions, by words in their name, namespace or description.",
        inputSchema: object({ query: text("A word or two, e.g. \"round\", \"date\", \"text\"") }),
        mutates: false,
        async run(session, input)
        {
            const words = (input["query"] as string).toLowerCase().split(/\s+/).filter(w => w !== "");
            const unitManager = (await copyTypeManager(session.client)).getUnitManager();
            const scored = FunctionList.getAllFunctions(unitManager).map(f =>
            {
                const name = (f.getNamespace() + " " + f.getName() + " " + f.getSynonyms().join(" ")).toLowerCase();
                const description = f.getMiniDescription().toLowerCase();
                const score = words.reduce((total, w) => total + (name.includes(w) ? 2 : description.includes(w) ? 1 : 0), 0);
                return { f, score };
            }).filter(s => s.score > 0).sort((a, b) => b.score - a.score);
            return scored.slice(0, MAX_FUNCTIONS).map(({ f }) => ({
                name: f.getName(),
                namespace: f.getNamespace(),
                parameters: f.getParamDisplay(),
                returns: f.getReturnDisplay(),
                description: f.getMiniDescription(),
            }));
        },
    },
    {
        name: "get_help",
        description: "Explains part of Columnal's types and expression language, with examples. The types topic also lists the project's declared types and units.",
        inputSchema: object({ topic: { type: "string", enum: Object.keys(HELP_TOPICS) } }),
        mutates: false,
        async run(session, input)
        {
            const topic = input["topic"] as keyof typeof HELP_TOPICS;
            const help = helpText(HELP_TOPICS[topic]);
            if (topic !== "types")
                return help;
            const declared = await session.client.request("typeInfo");
            return `${help}\n\nDeclared types:\n${declared.types || "(none)\n"}\nDeclared units:\n${declared.units || "(none)"}`;
        },
    },
    {
        name: "add_type",
        description: "Declares a new tagged type: a value of it is one of its tags, which may each hold a value. For columns with a fixed set of choices, or values of differing kinds.",
        inputSchema: object({
            name: text("The type's name"),
            typeVariables: list({ type: "string" }, "For a generic type only: names standing for types in the tags' types, e.g. t"),
            tags: list(object({ name: text("The tag's name"), type: text("The type of the value the tag holds; leave out for none") }, ["type"]), "At least one"),
        }, ["typeVariables"]),
        mutates: true,
        async run(session, input)
        {
            const name = input["name"] as string;
            await session.declare(typeManager => declareType(typeManager, name, input["typeVariables"] as readonly string[] | undefined ?? [], input["tags"] as readonly NewTag[]));
            return { declared: name };
        },
    },
    {
        name: "add_unit",
        description: "Declares a new unit for numbers: a new base unit (e.g. apple), one defined from others (e.g. fortnight: scale 14 of day), or an alias. Many common units are built in already.",
        inputSchema: object({
            name: text("The unit's name, as written in {}"),
            description: text("What it is, e.g. \"Fortnights\""),
            aliasFor: text("The existing unit this is another name for"),
            of: text("For a unit defined from others, the unit (e.g. m, or m/s)"),
            scale: text("How many of \"of\" one of it is, e.g. 14 or 1/12; 1 if left out"),
        }, ["description", "aliasFor", "of", "scale"]),
        mutates: true,
        async run(session, input)
        {
            await session.declare(typeManager => declareUnit(typeManager, input as unknown as NewUnit));
            return { declared: input["name"] };
        },
    },
    {
        name: "create_data_table",
        description: "Makes a new data table holding the given values. For data the user gives you, not for results which a transformation can compute.",
        inputSchema: object({
            name: text("The table's name"),
            columns: list(object({ name: text("The column's name"), type: text("As in Columnal, e.g. Number, Number{m}, Text, Boolean, Date, Optional(Date), [Text] or a declared type's name; see get_help's types topic") }), "At least one"),
            rows: list(list({ type: "string" }, "A row's values, in the columns' order, as Columnal shows them, e.g. 2020-01-31, Is(3) or None. A Text column's text goes as it is, without quotes"), "The rows"),
        }),
        mutates: true,
        async run(session, input)
        {
            const name = input["name"] as string;
            const columns = input["columns"] as readonly { readonly name: string, readonly type: string }[];
            const rows = input["rows"] as readonly (readonly string[])[];
            const first = columns[0];
            if (first === undefined)
                throw new ToolError("There must be at least one column");
            if (rows.some(r => r.length !== columns.length))
                throw new ToolError("Each row must have a value for each column");
            if (new Set(columns.map(c => c.name)).size !== columns.length)
                throw new ToolError("Two columns have the same name");
            if ((await session.tables()).some(t => t.id === name))
                throw new ToolError(`There is already a table "${name}"`);
            const typeManager = await copyTypeManager(session.client);
            const details = columns.map(c => newColumn(typeManager, c.name, c.type));
            const at = await session.freeColumn();
            const id = await session.creating(async () => session.checkAlert(await session.client.request("createDataTable", name, details[0]!, at, 1)));
            try
            {
                for (const column of details.slice(1))
                {
                    const info = await session.table(id);
                    session.checkAlert(await session.client.request("addColumn", id, info.version, null, column));
                }
                if (rows.length > 0)
                {
                    const info = await session.table(id);
                    session.checkAlert(await session.client.request("appendRows", id, info.version, rows.length));
                }
                const info = await session.table(id);
                for (const [row, values] of rows.entries())
                {
                    for (const [column, value] of values.entries())
                    {
                        const result = await session.client.request("edit", id, info.version, column, row, value);
                        if (result.kind === "stale")
                            throw new ToolError("The table changed while being filled");
                        session.checkAlert(result.alert);
                        if (result.cell.kind !== "value")
                            throw new ToolError(`"${value}" is not a valid ${columns[column]!.type} (row ${row}, column "${columns[column]!.name}")`);
                    }
                }
            }
            catch (e)
            {
                await session.client.request("deleteTable", id);
                throw e;
            }
            return session.outcome(id);
        },
    },
    {
        name: "add_filter",
        description: "Makes a table of the source's rows for which the expression is true.",
        inputSchema: object({ source: SOURCE, expression: text("A Boolean expression"), name: NAME }, ["name"]),
        mutates: true,
        async run(session, input)
        {
            const src = (await session.table(input["source"] as string)).id;
            const expression = await compileExpression(session.client, { kind: "filter", table: null, src }, input["expression"] as string);
            return session.transformation("filter", src, input["name"] as string | undefined, async id =>
                session.checkAlert(await session.client.request("setFilterExpression", id, expression, "TO_SUGGESTED")));
        },
    },
    {
        name: "add_sort",
        description: "Makes a sorted copy of the source.",
        inputSchema: object({ source: SOURCE, by: list(object({ column: text("A column"), direction: { type: "string", enum: ["ASCENDING", "DESCENDING"] } }), "The columns to sort by, most important first"), name: NAME }, ["name"]),
        mutates: true,
        async run(session, input)
        {
            const source = await session.table(input["source"] as string);
            const by = input["by"] as readonly { readonly column: string, readonly direction: "ASCENDING" | "DESCENDING" }[];
            session.columnsExist(source, by.map(b => b.column));
            return session.transformation("sort", source.id, input["name"] as string | undefined, async id =>
                session.checkAlert(await session.client.request("setSort", id, by.map(b => [b.column, b.direction] as const), "TO_SUGGESTED")));
        },
    },
    {
        name: "add_calculate",
        description: "Makes a copy of the source with columns calculated row by row. A column named as one of the source's replaces it.",
        inputSchema: object({ source: SOURCE, columns: NEW_COLUMNS, name: NAME }, ["name"]),
        mutates: true,
        async run(session, input)
        {
            const src = (await session.table(input["source"] as string)).id;
            const columns: NamedExpression[] = [];
            for (const c of input["columns"] as readonly NamedExpression[])
                columns.push({ name: c.name, expression: await compileExpression(session.client, { kind: "calculate", table: null, src }, c.expression) });
            return session.transformation("calculate", src, input["name"] as string | undefined, async id =>
            {
                let current = id;
                for (const c of columns)
                {
                    const before = new Set((await session.tables()).map(t => t.id));
                    session.checkAlert(await session.client.request("setCalculateColumn", current, null, c.name, c.expression, "TO_SUGGESTED"));
                    current = (await session.tables()).find(t => !before.has(t.id))?.id ?? current;
                }
            });
        },
    },
    {
        name: "add_aggregate",
        description: "Makes a summary table: one row per distinct combination of the splitBy columns (one row in all if there are none), with the given columns.",
        inputSchema: object({ source: SOURCE, splitBy: list({ type: "string" }, "Columns to group by"), columns: NEW_COLUMNS, name: NAME }, ["name"]),
        mutates: true,
        async run(session, input)
        {
            const source = await session.table(input["source"] as string);
            const splitBy = input["splitBy"] as readonly string[];
            session.columnsExist(source, splitBy);
            return session.transformation("aggregate", source.id, input["name"] as string | undefined, async id =>
            {
                // (Compiled once the Aggregate is made, as its expressions' lookup needs it)
                const columns: NamedExpression[] = [];
                for (const c of input["columns"] as readonly NamedExpression[])
                    columns.push({ name: c.name, expression: await compileExpression(session.client, { kind: "aggregate", table: id, src: source.id, splitBy }, c.expression) });
                let current = id;
                const step = async (request: () => Promise<EngineAlert | null>): Promise<void> =>
                {
                    const before = new Set((await session.tables()).map(t => t.id));
                    session.checkAlert(await request());
                    current = (await session.tables()).find(t => !before.has(t.id))?.id ?? current;
                };
                if (columns.length === 0)
                    await step(() => session.client.request("setAggregateSplitBy", current, splitBy, "TO_SUGGESTED"));
                for (const c of columns)
                    await step(() => session.client.request("setAggregateColumn", current, null, c.name, c.expression, splitBy, "TO_SUGGESTED"));
            });
        },
    },
    {
        name: "add_join",
        description: "Joins two tables on pairs of matching columns.",
        inputSchema: object({
            primary: text("The first table"), secondary: text("The table to join to it"),
            keepUnmatched: { type: "boolean", description: "Keep the primary's rows which have no match (a left join)" },
            on: list(object({ primaryColumn: text("A column of the first table"), secondaryColumn: text("The column of the second to match it") }), "The columns to match"),
            name: NAME,
        }, ["name"]),
        mutates: true,
        async run(session, input)
        {
            const primary = await session.table(input["primary"] as string);
            const secondary = await session.table(input["secondary"] as string);
            const on = input["on"] as readonly { readonly primaryColumn: string, readonly secondaryColumn: string }[];
            session.columnsExist(primary, on.map(o => o.primaryColumn));
            session.columnsExist(secondary, on.map(o => o.secondaryColumn));
            return session.transformation("join", null, input["name"] as string | undefined, async id =>
                session.checkAlert(await session.client.request("setJoin", id, primary.id, secondary.id, input["keepUnmatched"] as boolean,
                    on.map(o => [o.primaryColumn, o.secondaryColumn] as const), "TO_SUGGESTED")));
        },
    },
    {
        name: "add_concatenate",
        description: "Makes a table with the rows of several tables, one after another.",
        inputSchema: object({ sources: list({ type: "string" }, "The tables, in order"), name: NAME }, ["name"]),
        mutates: true,
        async run(session, input)
        {
            const sources = input["sources"] as readonly string[];
            for (const s of sources)
                await session.table(s);
            return session.transformation("concatenate", null, input["name"] as string | undefined, async id =>
                session.checkAlert(await session.client.request("setConcatenate", id, sources, "TO_SUGGESTED")));
        },
    },
    {
        name: "add_hide_columns",
        description: "Makes a copy of the source without some columns.",
        inputSchema: object({ source: SOURCE, hidden: list({ type: "string" }, "The columns to leave out"), name: NAME }, ["name"]),
        mutates: true,
        async run(session, input)
        {
            const source = await session.table(input["source"] as string);
            const hidden = input["hidden"] as readonly string[];
            session.columnsExist(source, hidden);
            return session.transformation("hideColumns", source.id, input["name"] as string | undefined, async id =>
                session.checkAlert(await session.client.request("setHiddenColumns", id, hidden, "TO_SUGGESTED")));
        },
    },
    {
        name: "add_check",
        description: "Adds a check, which shows whether something holds of a table. Use it to test results.",
        inputSchema: object({ source: SOURCE, type: { type: "string", enum: CHECK_TYPES }, expression: text("A Boolean expression") }),
        mutates: true,
        async run(session, input)
        {
            const source = await session.table(input["source"] as string);
            const checkType = input["type"] as typeof CHECK_TYPES[number];
            const expression = await compileExpression(session.client, { kind: "check", src: source.id, checkType }, input["expression"] as string);
            const at = await session.freeColumn();
            const id = await session.creating(async () => session.checkAlert(await session.client.request("createCheck", source.id, checkType, expression, at, source.row)));
            return session.outcome(id);
        },
    },
    {
        name: "set_expression",
        description: "Changes the expression of an existing filter or check, or of one column of a calculate or aggregate (which is added if it doesn't have it).",
        inputSchema: object({ table: text("The transformation's name"), expression: text("The new expression"), column: text("The column, for a calculate or aggregate") }, ["column"]),
        mutates: true,
        async run(session, input)
        {
            const info = await session.table(input["table"] as string);
            const typed = input["expression"] as string;
            const column = input["column"] as string | undefined;
            const details = await session.client.request("transformationDetails", info.id);
            const compile = (context: ExpressionContext): Promise<string> => compileExpression(session.client, context, typed);
            const before = new Set((await session.tables()).map(t => t.id));
            if (details?.kind === "filter")
                session.checkAlert(await session.client.request("setFilterExpression", info.id, await compile({ kind: "filter", table: info.id, src: details.src }), "IF_OLD_AUTO"));
            else if (details?.kind === "check")
                session.checkAlert(await session.client.request("setCheck", info.id, details.checkType, await compile({ kind: "check", src: details.src, checkType: details.checkType })));
            else if (details?.kind === "aggregate" && column !== undefined)
            {
                const expression = await compile({ kind: "aggregate", table: info.id, src: details.src, splitBy: details.splitBy });
                const old = details.columns.some(c => c[0] === column) ? column : null;
                session.checkAlert(await session.client.request("setAggregateColumn", info.id, old, column, expression, details.splitBy, "IF_OLD_AUTO"));
            }
            else if (info.calculate !== null && column !== undefined)
            {
                const expression = await compile({ kind: "calculate", table: info.id, src: info.calculate.src });
                const old = info.columnNames.includes(column) ? column : null;
                session.checkAlert(await session.client.request("setCalculateColumn", info.id, old, column, expression, "IF_OLD_AUTO"));
            }
            else
                throw new ToolError(column === undefined ? `"${info.id}" is not a filter or check; for a calculate or aggregate, give the column` : `"${info.id}" has no expressions to set`);
            return session.outcome((await session.tables()).find(t => !before.has(t.id))?.id ?? info.id);
        },
    },
    {
        name: "rename_table",
        description: "Renames a table.",
        inputSchema: object({ table: text("The table's name"), newName: text("Its new name") }),
        mutates: true,
        async run(session, input)
        {
            const info = await session.table(input["table"] as string);
            const newName = input["newName"] as string;
            if (newName !== info.id && (await session.tables()).some(t => t.id === newName))
                throw new ToolError(`There is already a table "${newName}"`);
            return { table: await session.rename(info.id, newName) };
        },
    },
    {
        name: "delete_table",
        description: "Deletes a table. Tables made from it will show errors, so delete those first if they are no longer wanted.",
        inputSchema: object({ table: text("The table's name") }),
        mutates: true,
        async run(session, input)
        {
            const info = await session.table(input["table"] as string);
            await session.client.request("deleteTable", info.id);
            return { deleted: info.id };
        },
    },
];

export class AITools
{
    public readonly definitions: readonly ToolDefinition[] = TOOLS.map(({ name, description, inputSchema, mutates }) => ({ name, description, inputSchema, mutates }));
    // Calls run one at a time, as each makes several requests of the engine:
    private queue: Promise<unknown> = Promise.resolve();

    public constructor(private readonly client: EngineClient, private readonly options: ToolOptions)
    {
    }

    /** Runs a tool.  What the AI can put right comes back as an error; anything else is thrown. */
    public call(name: string, input: unknown): Promise<ToolResult>
    {
        const result = this.queue.then(() => this.run(name, input));
        this.queue = result.catch(() => {});
        return result;
    }

    private async run(name: string, input: unknown): Promise<ToolResult>
    {
        // (The engine reports some errors, such as renaming's, as alerts rather than in its reply)
        const alerts: string[] = [];
        const stop = this.client.listen(event =>
        {
            if (event.kind === "alert")
                alerts.push(`${event.alert.title}: ${event.alert.message}`);
        });
        try
        {
            const tool = TOOLS.find(t => t.name === name);
            if (tool === undefined)
                throw new ToolError("There is no tool " + name);
            validate(input, tool.inputSchema);
            const value = await tool.run(new Session(this.client, this.options), input as Readonly<Record<string, unknown>>);
            return { ok: true, value: alerts.length === 0 ? value : { result: value, warnings: alerts } };
        }
        catch (e)
        {
            if (!(e instanceof ToolError))
                throw e;
            return { ok: false, error: [e.message, ...alerts].join("\n") };
        }
        finally
        {
            stop();
        }
    }
}
