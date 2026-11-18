// Not a port: tests of running R in webR (RExecution and WebRSession) beyond Java's TestRExecution
// (test/engine/tests-gui-r/importExport/TestRExecution.test.ts): R's errors, runs kept apart (Java
// started a new R process for each), installing packages, and the waiting requests and stored
// results which let the engine's runRExpression stay synchronous.
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, test } from "vitest";
import { KnownLengthRecordSet } from "../../../src/engine/data/data/KnownLengthRecordSet.js";
import { MemoryNumericColumn } from "../../../src/engine/data/data/MemoryNumericColumn.js";
import type { RecordSet } from "../../../src/engine/data/data/RecordSet.js";
import { ColumnId } from "../../../src/engine/identifiers/id/ColumnId.js";
import { parseBigDecimal } from "../../../src/engine/java/JavaBigDecimal.js";
import { ConvertFromR } from "../../../src/engine/r-interop/rinterop/ConvertFromR.js";
import { RExecution } from "../../../src/engine/r-interop/rinterop/RExecution.js";
import type { RValue } from "../../../src/engine/r-interop/rinterop/RValue.js";
import { WebRSession } from "../../../src/engine/r-interop/rinterop/WebRSession.js";
import { NumberInfo } from "../../../src/engine/types/data/datatype/NumberInfo.js";
import { TypeManager } from "../../../src/engine/types/data/datatype/TypeManager.js";
import { UnitManager } from "../../../src/engine/types/data/unit/UnitManager.js";
import { Either } from "../../../src/engine/utility-adt/utility/adt/Either.js";
import { UserException } from "../../../src/engine/utility-error/error/UserException.js";
import type { Value } from "../../../src/engine/utility/utility/Value.js";
import { assertEquals, assertTrue, fail } from "../../support/junit.js";
import { TBasicUtil } from "../tests-basic/fixtures/data/TBasicUtil.js";
import { configureWebR } from "../tests-gui-r/fixtures/webR.js";

const R_TIMEOUT = 120_000;

function values(rValue: RValue): Value[]
{
    const column = ConvertFromR.convertRToTable(new TypeManager(new UnitManager()), rValue, false)[0]!.getSecond().getColumns()[0]!;
    return TBasicUtil.getAllCollapsedDataValid(column.getType(), column.getLength());
}

async function rError(rExpression: string): Promise<string>
{
    try
    {
        await RExecution.runRExpressionNow(rExpression);
    }
    catch (e)
    {
        if (e instanceof UserException)
            return e.getLocalizedMessage();
        throw e;
    }
    return fail("No error from " + rExpression);
}

// Java's message for R's error, after tibble is loaded:
function javaError(output: string, errors: string): string
{
    return "Exit code from running R (1) indicates error.  Output was:\n" + output + "\nError was:\nLoading required package: tibble\n" + errors;
}

function numbers(...values: string[]): RecordSet
{
    return new KnownLengthRecordSet([rs => new MemoryNumericColumn(rs, new ColumnId("n"), NumberInfo.DEFAULT, values.map(v => Either.right(parseBigDecimal(v, true))), parseBigDecimal("0", true))], values.length);
}

describe("WebRSession", () =>
{
    beforeAll(() => configureWebR());

    test("an error gives Java's message, with R's output and errors", async () =>
    {
        const message = await rError("print(\"before\")\nstop(\"Oh no\")\n5");
        // As R --vanilla --slave gives them (tibble is loaded first, as in Java):
        assertEquals("Exit code from running R (1) indicates error.  Output was:\n[1] \"before\"\nError was:\nLoading required package: tibble\nError: Oh no\nExecution halted", message);
        assertEquals(javaError("", "Error in -1:\"a\" : NA/NaN argument\nCalls: saveRDS\nIn addition: Warning message:\nIn saveRDS(log(-1:\"a\"), file = \"/tmp/columnal/output.rds\") :\n  NAs introduced by coercion\nExecution halted"),
            await rError("log(-1:\"a\")"));
        assertEquals(javaError("", "Error in averyveryveryverylongfunctionname(1234567890, 1234567890) : \n  a long message that goes on and on\nCalls: saveRDS -> averyveryveryverylongfunctionname\nExecution halted"),
            await rError("averyveryveryverylongfunctionname <- function(a, b) stop(\"a long message that goes on and on\")\naveryveryveryverylongfunctionname(1234567890, 1234567890)"));
        assertEquals(javaError("", "Error in saveRDS(stop(\"Oh no\"), file = \"/tmp/columnal/output.rds\") : Oh no\nExecution halted"),
            await rError("stop(\"Oh no\")"));
        assertEquals(javaError("", "Error in h() : deep\nCalls: f -> g -> h\nExecution halted"),
            await rError("h <- function() stop(\"deep\")\ng <- function() h()\nf <- function() g()\nf()\n5"));
        assertEquals(javaError("", "Error in a() : deep\nCalls: abcdefghijklmnopqrst ... abcdefghijk -> abcdefghij -> abcdefghi -> abcdefgh -> a\nExecution halted"),
            await rError("a <- function() stop(\"deep\")\nabcdefgh <- function() a()\nabcdefghi <- function() abcdefgh()\nabcdefghij <- function() abcdefghi()\nabcdefghijk <- function() abcdefghij()\nabcdefghijklmnopqrst <- function() abcdefghijk()\nabcdefghijklmnopqrst()\n5"));
    }, R_TIMEOUT);

    test("warnings are printed after the expression that gave them", async () =>
    {
        assertEquals(javaError("[1] NA", "Warning message:\nNAs introduced by coercion \nError: Oh no\nExecution halted"),
            await rError("as.integer(\"x\")\nstop(\"Oh no\")\n5"));
        assertEquals(javaError("", "Warning messages:\n1: w 1 \n2: w 2 \nWarning messages:\n1: In f() : x\n2: In f() : x\nWarning message:\nIn averyveryveryverylongfunctionname(1234567890, 1234567890) :\n  a long message that goes on and on\nError in g() : e\nIn addition: Warning message:\nIn g() : w\nExecution halted"),
            await rError("for (i in 1:2) warning(paste(\"w\", i))\nf <- function() warning(\"x\")\nfor (i in 1:2) f()\naveryveryveryverylongfunctionname <- function(a, b) warning(\"a long message that goes on and on\")\naveryveryveryverylongfunctionname(1234567890, 1234567890)\ng <- function() { warning(\"w\"); stop(\"e\") }\ng()\n5"));
    }, R_TIMEOUT);

    test("a syntax error, after the lines before it have run", async () =>
    {
        assertEquals(javaError("[1] 1", "Error: unexpected '*' in \"1 +*\"\nExecution halted"), await rError("print(1)\n1 +* 2\n5"));
        assertEquals(javaError("[1] 1", "Error: unexpected '*' in:\n\"x <- c(1,\n2 +*\"\nExecution halted"), await rError("print(1)\nx <- c(1,\n2 +* 3)\nprint(2)\n5"));
    }, R_TIMEOUT);

    test("nothing carries over from one run to the next", async () =>
    {
        TBasicUtil.assertValueListEqual("first", [parseBigDecimal("1", true)], values(await RExecution.runRExpressionNow(
            "x <- 5\noptions(digits = 3)\nset.seed(1)\nsetwd(\"/tmp\")\nsuppressPackageStartupMessages(library(splines))\n1")));
        TBasicUtil.assertValueListEqual("second", ["FALSE", "FALSE", "FALSE", "7", "/home/web_user"], values(await RExecution.runRExpressionNow(
            "as.character(c(exists(\"x\"), \"package:splines\" %in% search(), exists(\".Random.seed\"), getOption(\"digits\"), getwd()))")));
        TBasicUtil.assertValueListEqual("tibble is still loaded", [true], values(await RExecution.runRExpressionNow("\"package:tibble\" %in% search()")));
    }, R_TIMEOUT);

    test("tables are passed as tibbles, and given back", async () =>
    {
        TBasicUtil.assertValueListEqual("sum", [parseBigDecimal("6", true), parseBigDecimal("10", true)],
            values(await RExecution.runRExpressionNow("c(sum(a$n), sum(`b c`$n))", [], new Map([["a", numbers("1", "2", "3")], ["`b c`", numbers("4", "6")]]))));
        TBasicUtil.assertValueListEqual("class", ["tbl_df", "tbl", "data.frame"],
            values(await RExecution.runRExpressionNow("class(a)", [], new Map([["a", numbers("1")]]))));
    }, R_TIMEOUT);
});

describe("WebRSession installing packages", () =>
{
    let library: string;

    beforeAll(() =>
    {
        // A library of our own, so the package has to be installed:
        WebRSession.close();
        library = mkdtempSync(join(tmpdir(), "columnal-webr-library"));
        WebRSession.configure({ library: { type: "NODEFS", root: library } });
    });

    afterAll(() =>
    {
        WebRSession.close();
        rmSync(library, { recursive: true });
        configureWebR();
    });

    test("a missing package is installed into Columnal's library, which is kept", async () =>
    {
        TBasicUtil.assertValueListEqual("digest", ["900150983cd24fb0d6963f7d28e17f72"],
            values(await RExecution.runRExpressionNow("digest(\"abc\", serialize = FALSE)", ["digest"])));
        const installed = readdirSync(library);
        assertTrue(installed.join(" "), installed.includes("digest") && installed.includes("tibble"));
        // Kept when R starts again:
        WebRSession.close();
        TBasicUtil.assertValueListEqual("installed", [true], values(await RExecution.runRExpressionNow("requireNamespace(\"digest\", lib.loc = \"/columnal-lib\", quietly = TRUE)")));
    }, 300_000);

    test("a package that doesn't exist", async () =>
    {
        try
        {
            await RExecution.runRExpressionNow("1", ["noSuchPackageAtAll"]);
        }
        catch (e)
        {
            fail("Java's R only warns when a package can't be installed: " + String(e));
        }
    }, R_TIMEOUT);
});

describe("RExecution", () =>
{
    beforeAll(() => configureWebR());

    test("runRExpression asks for R, and then takes the result once", async () =>
    {
        const table = new Map([["t", numbers("1", "2")]]);
        const ask = (): RValue => RExecution.runRExpression("sum(t$n)", ["stats"], table);
        for (let i = 0; i < 2; i++)
        {
            try
            {
                ask();
                fail("Should be running R");
            }
            catch (e)
            {
                assertTrue(String(e), e instanceof RExecution.RunningException);
                assertEquals("Running R...", (e as UserException).getLocalizedMessage());
            }
        }
        assertTrue(RExecution.hasWaiting());
        // Asked twice, run once:
        assertEquals(1, (await RExecution.runWaiting()).length);
        assertTrue(!RExecution.hasWaiting());
        TBasicUtil.assertValueListEqual("result", [parseBigDecimal("3", true)], values(ask()));
        // Used once: asking again runs R again
        try
        {
            ask();
            fail("Should be running R again");
        }
        catch (e)
        {
            assertTrue(String(e), e instanceof RExecution.RunningException);
        }
        // A different table is a different request:
        try
        {
            RExecution.runRExpression("sum(t$n)", ["stats"], new Map([["t", numbers("1", "5")]]));
        }
        catch (e)
        {
            assertTrue(String(e), e instanceof RExecution.RunningException);
        }
        assertEquals(2, (await RExecution.runWaiting()).length);
        TBasicUtil.assertValueListEqual("result", [parseBigDecimal("6", true)], values(RExecution.runRExpression("sum(t$n)", ["stats"], new Map([["t", numbers("1", "5")]]))));
    }, R_TIMEOUT);

    test("a result never taken is dropped once there are 20 newer", async () =>
    {
        const ask = (n: number): RValue => RExecution.runRExpression(String(n));
        for (let n = 0; n <= 20; n++)
        {
            try
            {
                ask(n);
            }
            catch (e)
            {
                assertTrue(String(e), e instanceof RExecution.RunningException);
            }
        }
        assertEquals(21, (await RExecution.runWaiting()).length);
        for (let n = 1; n <= 20; n++)
            TBasicUtil.assertValueListEqual("result", [parseBigDecimal(String(n), true)], values(ask(n)));
        try
        {
            ask(0);
            fail("The oldest result should be dropped");
        }
        catch (e)
        {
            assertTrue(String(e), e instanceof RExecution.RunningException);
        }
        await RExecution.runWaiting();
        values(ask(0));
    }, R_TIMEOUT);

    test("a run waits for the run already going, so its requests have their results", async () =>
    {
        const ask = (): RValue => RExecution.runRExpression("Sys.sleep(1)\n42");
        try
        {
            ask();
        }
        catch (e)
        {
            assertTrue(String(e), e instanceof RExecution.RunningException);
        }
        // The first run takes the request, so the second has nothing to run, but waits for the first:
        const first = RExecution.runWaiting();
        const second = RExecution.runWaiting();
        assertEquals(0, (await second).length);
        assertEquals(1, (await first).length);
        TBasicUtil.assertValueListEqual("result", [parseBigDecimal("42", true)], values(ask()));
    }, R_TIMEOUT);

    test("R's error is kept, and thrown once", async () =>
    {
        try
        {
            RExecution.runRExpression("stop(\"Oh no\")");
        }
        catch (e)
        {
            assertTrue(String(e), e instanceof RExecution.RunningException);
        }
        await RExecution.runWaiting();
        try
        {
            RExecution.runRExpression("stop(\"Oh no\")");
            fail("Should give R's error");
        }
        catch (e)
        {
            assertTrue(String(e), e instanceof UserException && !(e instanceof RExecution.RunningException) && e.getLocalizedMessage().includes(" : Oh no\nExecution halted"));
        }
    }, R_TIMEOUT);
});
