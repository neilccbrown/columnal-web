// Copying the tagged types a generator made into the manager of the app or table under test.
import { IllegalStateException } from "../../src/engine/java/JavaExceptions.js";
import type { TypeManager } from "../../src/engine/types/data/datatype/TypeManager.js";
import { assumeTrue } from "./junit.js";

/**
 * TypeManager._test_copyTaggedTypesFrom for generated types.  The generators name each tagged type with two
 * random capital letters, so two generated types can share a name but differ (more likely the more types a
 * trial generates); copying then throws, which is a trial that can't be made, not a failure: it is discarded.
 */
export function copyTaggedTypes(to: TypeManager, from: TypeManager): void
{
    try
    {
        to._test_copyTaggedTypesFrom(from);
    }
    catch (e)
    {
        if (!(e instanceof IllegalStateException && e.message.includes("same name but different definitions")))
            throw e;
        assumeTrue("Generated tagged types with the same name but different definitions", false);
    }
}
