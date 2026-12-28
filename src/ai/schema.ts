// The part of JSON Schema which the tools' inputs use, and a check of an input against it: what an AI
// sends can't be relied on to fit the schema it was given.
import { ToolError } from "./ToolError.js";

export type Schema =
    | { readonly type: "string", readonly description?: string, readonly enum?: readonly string[] }
    | { readonly type: "integer", readonly description?: string, readonly minimum?: number, readonly maximum?: number }
    | { readonly type: "boolean", readonly description?: string }
    | { readonly type: "array", readonly description?: string, readonly items: Schema }
    | ObjectSchema;

export interface ObjectSchema
{
    readonly type: "object";
    readonly description?: string;
    readonly properties: Readonly<Record<string, Schema>>;
    readonly required: readonly string[];
    readonly additionalProperties: false;
}

export function object(properties: Readonly<Record<string, Schema>>, optional: readonly string[] = []): ObjectSchema
{
    return { type: "object", properties, required: Object.keys(properties).filter(k => !optional.includes(k)), additionalProperties: false };
}

/** Throws a ToolError saying where the value doesn't fit the schema. */
export function validate(value: unknown, schema: Schema, path: string = "input"): void
{
    const fail = (expected: string): never =>
    {
        throw new ToolError(`${path} should be ${expected}`);
    };
    switch (schema.type)
    {
        case "string":
            if (typeof value !== "string")
                fail("a string");
            else if (schema.enum !== undefined && !schema.enum.includes(value))
                fail("one of " + schema.enum.join(", "));
            return;
        case "integer":
            if (typeof value !== "number" || !Number.isInteger(value))
                fail("an integer");
            else if (value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity))
                fail(`between ${schema.minimum ?? "-∞"} and ${schema.maximum ?? "∞"}`);
            return;
        case "boolean":
            if (typeof value !== "boolean")
                fail("true or false");
            return;
        case "array":
            if (!Array.isArray(value))
                fail("an array");
            else
                value.forEach((v, i) => validate(v, schema.items, `${path}[${i}]`));
            return;
        case "object":
        {
            if (typeof value !== "object" || value === null || Array.isArray(value))
                fail("an object");
            const record = value as Readonly<Record<string, unknown>>;
            for (const key of schema.required)
            {
                if (record[key] === undefined)
                    throw new ToolError(`${path}.${key} is missing`);
            }
            for (const [key, v] of Object.entries(record))
            {
                const property = Object.hasOwn(schema.properties, key) ? schema.properties[key] : undefined;
                if (property === undefined)
                    throw new ToolError(`${path}.${key} is not an input of this tool`);
                if (v !== undefined)
                    validate(v, property, `${path}.${key}`);
            }
        }
    }
}
