// Expressions for the AI tools, which are written and read as a user types them in the expression
// editor (not as they are saved in a file), and checked before they are given to the engine.
import { BracketedStatus } from "../engine/expressions/transformations/expression/BracketedStatus.js";
import { ErrorAndTypeRecorderStorer } from "../engine/expressions/transformations/expression/ErrorAndTypeRecorderStorer.js";
import { Expression } from "../engine/expressions/transformations/expression/Expressions.js";
import { ExpressionUtil } from "../engine/expressions/transformations/expression/ExpressionUtil.js";
import { TypeState } from "../engine/expressions/transformations/expression/TypeState.js";
import { FunctionList } from "../engine/functions/transformations/function/FunctionList.js";
import { TableAndColumnRenames } from "../engine/identifiers/id/TableAndColumnRenames.js";
import { SimpleObjectProperty } from "../engine/java/JavaFXBeans.js";
import { ExpressionVersion } from "../engine/parsers/grammar/Versions.js";
import { Check } from "../engine/transformations/transformations/Check.js";
import { Filter } from "../engine/transformations/transformations/Filter.js";
import { DataType } from "../engine/types/data/datatype/DataType.js";
import type { TypeManager } from "../engine/types/data/datatype/TypeManager.js";
import { TypeExp } from "../engine/types/typeExp/TypeExps.js";
import { InternalException } from "../engine/utility-error/error/InternalException.js";
import { UserException } from "../engine/utility-error/error/UserException.js";
import { ExpressionLexer } from "../gui-logic/lex-editor/gui/lexeditor/ExpressionLexer.js";
import { TypeLexer } from "../gui-logic/lex-editor/gui/lexeditor/TypeLexer.js";
import type { EngineClient } from "../gui/engine/EngineClient.js";
import type { CheckTypeName } from "../gui/engine/protocol.js";
import { AggregateLookupCopy, CheckLookupCopy, ColumnLookupCopy } from "../gui/project/columnLookupCopy.js";
import { copyTypeManager } from "../gui/project/typeCopy.js";
import { ToolError } from "./ToolError.js";

/** What an expression belongs to, which decides what it can refer to. */
export type ExpressionContext =
    | { readonly kind: "filter", readonly table: string | null, readonly src: string }
    | { readonly kind: "check", readonly src: string, readonly checkType: CheckTypeName }
    | { readonly kind: "calculate", readonly table: string | null, readonly src: string }
    | { readonly kind: "aggregate", readonly table: string | null, readonly src: string, readonly splitBy: readonly string[] };

interface Environment
{
    readonly typeManager: TypeManager;
    readonly lookup: Expression.ColumnLookup;
    readonly makeTypeState: () => TypeState;
}

export function checkTypeByName(name: CheckTypeName): Check.CheckType
{
    const checkType = Check.CheckType.values().find(c => c.name() === name);
    if (checkType === undefined)
        throw new ToolError("Unknown check type " + name);
    return checkType;
}

async function environment(client: EngineClient, context: ExpressionContext): Promise<Environment>
{
    const typeManager = await copyTypeManager(client);
    const info = await client.request("columnLookup", context.kind === "check" ? null : context.table, context.src);
    const functions = FunctionList.getFunctionLookup(typeManager.getUnitManager());
    switch (context.kind)
    {
        case "filter":
            return { typeManager, lookup: new ColumnLookupCopy(info, typeManager, null), makeTypeState: () => Filter.makeTypeState(typeManager) };
        case "calculate":
            return { typeManager, lookup: new ColumnLookupCopy(info, typeManager, null), makeTypeState: () => TypeState.withRowNumber(typeManager, functions) };
        case "check":
        {
            const checkType = checkTypeByName(context.checkType);
            return { typeManager, lookup: new CheckLookupCopy(info, typeManager, checkType), makeTypeState: () => Check.makeTypeState(typeManager, checkType) };
        }
        case "aggregate":
            return {
                typeManager,
                lookup: new AggregateLookupCopy(info, typeManager, context.splitBy),
                makeTypeState: () =>
                {
                    const typeState = new TypeState(typeManager, functions).add(TypeState.GROUP_COUNT, TypeExp.plainNumber(null), _ss => {});
                    if (typeState === null)
                        throw new InternalException("Error in standard type state");
                    return typeState;
                },
            };
    }
}

/**
 * Turns a type as typed into the type editor (e.g. Optional(Number)) into the type, and the form the
 * engine takes (as saved in a file).  Throws a ToolError if it isn't a type.
 */
export function compileType(typeManager: TypeManager, typed: string): { readonly type: DataType, readonly saved: string }
{
    const result = new TypeLexer(typeManager, true, false).process(typed, null, { insert: () => {} });
    const errors = result.errors.map(e => e.error.toPlain()).filter(e => e !== "");
    const type = errors.length > 0 ? null : result.result.toDataType(typeManager);
    if (type === null)
        throw new ToolError(`"${typed}" is not a type${errors.length > 0 ? ": " + [...new Set(errors)].join("; ") : ""}`);
    return { type, saved: result.result.save(Expression.SaveDestination.TO_FILE, TableAndColumnRenames.EMPTY) };
}

/**
 * Turns an expression as typed into the form the engine takes (as saved in a file).  Throws a
 * ToolError with the editor's errors if it has any.
 */
export async function compileExpression(client: EngineClient, context: ExpressionContext, typed: string): Promise<string>
{
    const env = await environment(client, context);
    const lexer = new ExpressionLexer(new SimpleObjectProperty<Expression.ColumnLookup>(env.lookup), env.typeManager,
        FunctionList.getFunctionLookup(env.typeManager.getUnitManager()), env.makeTypeState, null);
    const result = lexer.process(typed, null, { insert: () => {} });
    const errors = result.errors.map(e => e.error.toPlain()).filter(e => e !== "");
    if (errors.length > 0)
        throw new ToolError(`Error in expression "${typed}": ${[...new Set(errors)].join("; ")}`);
    // The editor doesn't insist on the type which a filter or check needs:
    if (context.kind === "filter" || context.kind === "check")
    {
        const recorder = new ErrorAndTypeRecorderStorer();
        const checked = result.result.checkExpression(env.lookup, env.makeTypeState(), recorder);
        const type = checked === null ? null : recorder.recordLeftError(env.typeManager, FunctionList.getFunctionLookup(env.typeManager.getUnitManager()), result.result, checked.toConcreteType(env.typeManager));
        if (type === null)
            throw new ToolError(`Error in expression "${typed}": ${recorder.getAllErrors().map(e => e.toPlain()).join("; ")}`);
        if (!type.equals(DataType.BOOLEAN))
            throw new ToolError(`Error in expression "${typed}": it should be Boolean (true or false), but is ${type.toString()}`);
    }
    return result.result.save(Expression.SaveDestination.TO_FILE, BracketedStatus.DONT_NEED_BRACKETS, TableAndColumnRenames.EMPTY);
}

/**
 * The reverse, for showing an existing transformation's expression: as typed in the editor.  Gives
 * the saved form if it can't be loaded.
 */
export async function typedExpression(client: EngineClient, context: ExpressionContext, saved: string): Promise<string>
{
    const env = await environment(client, context);
    const functions = FunctionList.getFunctionLookup(env.typeManager.getUnitManager());
    try
    {
        const expression = ExpressionUtil.parse(null, saved, ExpressionVersion.latest(), env.typeManager, functions);
        // (Checking it resolves its names, which saving for the editor uses)
        expression.checkExpression(env.lookup, env.makeTypeState(), new ErrorAndTypeRecorderStorer());
        return expression.save(Expression.SaveDestination.toExpressionEditor(env.typeManager, env.lookup, functions),
            BracketedStatus.DONT_NEED_BRACKETS, TableAndColumnRenames.EMPTY);
    }
    catch (e)
    {
        if (!(e instanceof UserException || e instanceof InternalException))
            throw e;
        return saved;
    }
}
