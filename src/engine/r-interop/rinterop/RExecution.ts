// Port of xyz.columnal.rinterop.RExecution (r-interop module).
//
// PORT-NOTE: Java runs the R executable as a separate process and waits for it, passing it the
// tables (via RWrite) and reading back the result (via RRead).  The browser cannot run processes,
// so R runs in webR (R compiled to WebAssembly, WebRSession), whose answers come later.  The
// engine stays synchronous, so runRExpression (Java's entry point, called while making an
// RTransformation) answers from results already worked out.  When it has none, it records the
// request and throws RExecution.RunningException, which the transformation shows as its error.
// The engine's host then runs the waiting requests (runWaiting) and re-evaluates the
// transformations that asked, which take their results (each result is used once, so R runs each
// time Java's would).
//
// PORT-NOTE: Java's settings (TableManager.getSettings) chose the R executable and whether to
// install packages into Columnal's own library.  Neither applies to webR (the settings are not
// ported, as decided in Phase 12): packages are always installed into Columnal's library, which
// WebRSession keeps between page loads.
import type { RecordSet } from "../../data/data/RecordSet.js";
import { UserException } from "../../utility-error/error/UserException.js";
import { Utility } from "../../utility/utility/Utility.js";
import { ConvertFromR } from "./ConvertFromR.js";
import { ConvertToR } from "./ConvertToR.js";
import type { RValue } from "./RValue.js";
import { RWrite } from "./RWrite.js";
import { WebRSession } from "./WebRSession.js";

export class RExecution
{
    // Requests made by runRExpression which are yet to run, in the order they were made:
    private static readonly waiting: RExecution.Request[] = [];
    // The outcomes of requests which have run, each waiting to be taken by runRExpression, oldest first.
    // One that is never taken (its transformation went while R ran) is dropped once there are
    // MAX_RESULTS newer ones:
    private static readonly results: { request: RExecution.Request; outcome: RValue | UserException }[] = [];
    private static readonly MAX_RESULTS = 20;
    // The runs of waiting requests, one after another; this is the last one:
    private static runs: Promise<unknown> = Promise.resolve();

    // Java: runRExpression(String) and runRExpression(String, ImmutableList<String> packages, ImmutableMap<String, RecordSet> tablesToPass)
    public static runRExpression(rExpression: string, packages: readonly string[] = [], tablesToPass: ReadonlyMap<string, RecordSet> = new Map()): RValue
    {
        const request = RExecution.makeRequest(rExpression, packages, tablesToPass);
        const index = RExecution.results.findIndex(r => RExecution.Request.equal(r.request, request));
        if (index !== -1)
        {
            const outcome = RExecution.results.splice(index, 1)[0]!.outcome;
            if (outcome instanceof UserException)
                throw outcome;
            return outcome;
        }
        if (!RExecution.waiting.some(r => RExecution.Request.equal(r, request)))
            RExecution.waiting.push(request);
        throw new RExecution.RunningException();
    }

    /** Whether runRExpression has requests waiting to be run by runWaiting. */
    public static hasWaiting(): boolean
    {
        return RExecution.waiting.length > 0;
    }

    /**
     * Runs the requests waiting (one at a time, in the order they were made), keeping their outcomes
     * for runRExpression to take.  It runs after any run already going, so when it finishes, every
     * request made before it was called has its outcome.  Returns the requests it ran.
     */
    public static runWaiting(): Promise<RExecution.Request[]>
    {
        const run = RExecution.runs.then(async () =>
        {
            const toRun = RExecution.waiting.splice(0);
            for (const request of toRun)
            {
                let outcome: RValue | UserException;
                try
                {
                    outcome = await WebRSession.run(request);
                }
                catch (e)
                {
                    if (!(e instanceof UserException))
                        throw e;
                    outcome = e;
                }
                RExecution.results.push({ request, outcome });
                if (RExecution.results.length > RExecution.MAX_RESULTS)
                    RExecution.results.shift();
            }
            return toRun;
        });
        RExecution.runs = run.catch(() => {});
        return run;
    }

    /** Runs R straight away (no waiting request or stored outcome), as Java's runRExpression did. */
    public static async runRExpressionNow(rExpression: string, packages: readonly string[] = [], tablesToPass: ReadonlyMap<string, RecordSet> = new Map()): Promise<RValue>
    {
        return await WebRSession.run(RExecution.makeRequest(rExpression, packages, tablesToPass));
    }

    // The tables are converted now, while the engine has them, as Java converted them before
    // starting R:
    private static makeRequest(rExpression: string, packages: readonly string[], tablesToPass: ReadonlyMap<string, RecordSet>): RExecution.Request
    {
        const tables: [string, Uint8Array][] = [];
        for (const [name, recordSet] of tablesToPass)
        {
            const rTable = ConvertToR.convertTableToR(recordSet, ConvertFromR.TableType.TIBBLE);
            tables.push([name, RWrite.writeRData(rTable)]);
        }
        return { rExpression, packages: Utility.prependToList("tibble", packages), tables };
    }
}

export namespace RExecution
{
    /** What R is asked to do: Java's arguments to runRExpression, with the tables as RDS. */
    export interface Request
    {
        readonly rExpression: string;
        // The packages to load, in order (tibble first, as Java's):
        readonly packages: readonly string[];
        // Each table's R variable name, and its RDS content:
        readonly tables: readonly (readonly [string, Uint8Array])[];
    }

    export namespace Request
    {
        export function equal(a: Request, b: Request): boolean
        {
            return a.rExpression === b.rExpression
                && a.packages.length === b.packages.length && a.packages.every((p, i) => p === b.packages[i])
                && a.tables.length === b.tables.length && a.tables.every(([name, bytes], i) =>
                {
                    const [otherName, otherBytes] = b.tables[i]!;
                    return name === otherName && bytes.length === otherBytes.length && bytes.every((v, j) => v === otherBytes[j]);
                });
        }
    }

    /** Thrown by runRExpression when R has been asked, and its answer is yet to come. */
    export class RunningException extends UserException
    {
        public constructor()
        {
            super("Running R...");
        }
    }
}
