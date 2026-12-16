// Not a port: webR in the browser, as the app serves it (scripts/webrFiles.ts) and keeps installed
// packages (in IndexedDB).  The engine's tests of running R are in Node
// (test/engine/r-interop/RExecution.test.ts, and the tests-gui-r ports).
import { afterAll, expect, test } from "vitest";
import { ConvertFromR } from "../../../src/engine/r-interop/rinterop/ConvertFromR.js";
import { RExecution } from "../../../src/engine/r-interop/rinterop/RExecution.js";
import type { RValue } from "../../../src/engine/r-interop/rinterop/RValue.js";
import { WebRSession } from "../../../src/engine/r-interop/rinterop/WebRSession.js";
import { TypeManager } from "../../../src/engine/types/data/datatype/TypeManager.js";
import { UnitManager } from "../../../src/engine/types/data/unit/UnitManager.js";
import { webrUrl } from "../../../src/gui/engine/webrDir.js";

function values(rValue: RValue): string[]
{
    const column = ConvertFromR.convertRToTable(new TypeManager(new UnitManager()), rValue, false)[0]!.getSecond().getColumns()[0]!;
    return Array.from({ length: column.getLength() }, (_, i) => String(column.getType().getCollapsed(i)));
}

afterAll(() => WebRSession.close());

test("R runs in webR, served with the app, and installed packages are kept in IndexedDB", async () =>
{
    WebRSession.configure({ baseUrl: webrUrl(), library: { type: "IDBFS" } });
    expect(values(await RExecution.runRExpressionNow("c(6, 8)"))).toEqual(["6", "8"]);
    // tibble (always loaded first) was installed into Columnal's library; it's kept when R starts again:
    WebRSession.close();
    expect(values(await RExecution.runRExpressionNow("requireNamespace(\"tibble\", lib.loc = \"/columnal-lib\", quietly = TRUE)"))).toEqual(["true"]);
}, 120_000);
