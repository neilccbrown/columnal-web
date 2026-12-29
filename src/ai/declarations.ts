// New tagged types and units for the AI tools, checked as the Types and Units dialogs check them.
import { UnitsDialog } from "../gui-logic/app/gui/UnitsDialog.js";
import { TypesDialog } from "../gui-logic/app/gui/TypesDialog.js";
import { TypeLexer } from "../gui-logic/lex-editor/gui/lexeditor/TypeLexer.js";
import { UnitLexer } from "../gui-logic/lex-editor/gui/lexeditor/UnitLexer.js";
import { TaggedTypeDefinition } from "../engine/types/data/datatype/TaggedTypeDefinition.js";
import { DataType } from "../engine/types/data/datatype/DataType.js";
import { TypeId } from "../engine/types/data/datatype/TypeId.js";
import type { TypeManager } from "../engine/types/data/datatype/TypeManager.js";
import type { Unit } from "../engine/types/data/unit/Unit.js";
import { Either } from "../engine/utility-adt/utility/adt/Either.js";
import { IdentifierUtility } from "../engine/utility/utility/IdentifierUtility.js";
import { InternalException } from "../engine/utility-error/error/InternalException.js";
import { UserException } from "../engine/utility-error/error/UserException.js";
import { ToolError } from "./ToolError.js";

export interface NewTag
{
    readonly name: string;
    // The type of the value inside, as typed; none for a tag without one
    readonly type?: string;
}

function parseType(typeManager: TypeManager, typed: string): TypeLexer["process"] extends (...args: never[]) => infer R ? R : never
{
    return new TypeLexer(typeManager, false, false).process(typed, null, { insert: () => {} });
}

/** Adds a tagged type to the type manager, with any type variables (not unit variables). */
export function declareType(typeManager: TypeManager, name: string, variables: readonly string[], tags: readonly NewTag[]): void
{
    const ident = IdentifierUtility.asExpressionIdentifier(name);
    // (A built-in type's name, such as Number, also parses as a type)
    if (ident !== null && (typeManager.lookupDefinition(new TypeId(ident)) !== null || parseType(typeManager, name).result.toDataType(typeManager) !== null))
        throw new ToolError(`There is already a type "${name}"`);
    if (tags.length === 0)
        throw new ToolError("A type must have at least one tag");
    if (new Set(tags.map(t => t.name)).size !== tags.length)
        throw new ToolError("Two tags have the same name");

    const values = tags.map(tag =>
    {
        const lexed = parseType(typeManager, tag.type ?? "");
        const errors = tag.type === undefined ? [] : lexed.errors.map(e => e.error.toPlain()).filter(e => e !== "");
        if (errors.length > 0)
            throw new ToolError(`"${tag.type}" is not a type: ${[...new Set(errors)].join("; ")}`);
        return TypesDialog.tagValue(typeManager, tag.name, lexed.result);
    });
    if (variables.some(v => IdentifierUtility.asExpressionIdentifier(v) === null))
        throw new ToolError("A type variable must be a name, such as t");
    const result = TypesDialog.calculateResult(name, "inner", "", variables.join(", "), values);
    const definition = result.either<TaggedTypeDefinition>(error => { throw new ToolError(error); }, d => d);

    // An unknown name in a tag's type would otherwise only fail when the type is used:
    const substitutes = new Map(definition.getTypeArguments().map(a => [a.getSecond(), Either.right<Unit, DataType>(DataType.NUMBER)]));
    try
    {
        for (const tag of definition.getTags())
            tag.getInner()?.makeDataType(substitutes, typeManager);
    }
    catch (e)
    {
        if (!(e instanceof UserException || e instanceof InternalException))
            throw e;
        throw new ToolError(`A tag's type can't be used: ${e.message}`);
    }
    typeManager.registerTaggedType(definition.getTaggedTypeName().getRaw(), definition.getTypeArguments(), definition.getTags());
}

export interface NewUnit
{
    readonly name: string;
    readonly description?: string;
    // Another name for an existing unit
    readonly aliasFor?: string;
    // For a unit defined from others: how many of them it is, e.g. "1000" and "m"
    readonly scale?: string;
    readonly of?: string;
}

/** Adds a unit to the type manager's units. */
export function declareUnit(typeManager: TypeManager, unit: NewUnit): void
{
    const unitManager = typeManager.getUnitManager();
    const exists = (name: string): boolean => [unitManager.getAllBuiltIn(), unitManager.getAllUserDeclared()].some(units => [...units.keys()].some(k => k === name));
    if (exists(unit.name))
        throw new ToolError(`There is already a unit "${unit.name}"`);
    if (unit.aliasFor !== undefined && (unit.of !== undefined || unit.scale !== undefined))
        throw new ToolError("A unit is either an alias, or defined by scale and of, not both");
    if (unit.aliasFor !== undefined && !exists(unit.aliasFor))
        throw new ToolError(`There is no unit "${unit.aliasFor}"`);
    if (unit.scale !== undefined && unit.of === undefined)
        throw new ToolError("A scale needs the unit it is a scale of");

    const definition = new UnitLexer(typeManager, false).process(unit.of ?? "", 0, { insert: () => {} });
    const errors = unit.of === undefined ? [] : definition.errors.map(e => e.error.toPlain()).filter(e => e !== "");
    if (errors.length > 0)
        throw new ToolError(`"${unit.of}" is not a unit: ${[...new Set(errors)].join("; ")}`);
    const result = UnitsDialog.calculateResult(unitManager, {
        name: unit.name,
        kind: unit.aliasFor !== undefined ? "alias" : "full",
        aliasTarget: unit.aliasFor ?? "",
        description: unit.description ?? "",
        equivalent: unit.of !== undefined,
        scale: unit.scale ?? "1",
        definition: definition.result,
    });
    unitManager.addUserUnit(result.either(error => { throw new ToolError(error); }, u => u));
}
