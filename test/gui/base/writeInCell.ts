// Java: EnterStructuredValueTrait.enterStructuredValue, into a data cell being edited with all its text
// selected.
import type { JavaRandom } from "../../../src/engine/java/JavaRandom.js";
import { DataType } from "../../../src/engine/types/data/datatype/DataType.js";
import type { Value } from "../../../src/engine/utility/utility/Value.js";
import { textToType } from "../../gui-logic/stf/fixtures/textToType.js";
import { push, write } from "./keyboard.js";

export async function writeInCell(dataType: DataType, value: Value, r: JavaRandom): Promise<void>
{
    // PORT-NOTE: a Text cell takes the text itself (Java: quoted), so empty text is typed by deleting
    if (!dataType.equals(DataType.TEXT))
        await write(textToType(dataType, value, r, true));
    else if (value === "")
        await push("Delete");
    else
        await write(value as string);
}
