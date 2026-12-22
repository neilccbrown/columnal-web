// R in webR (R compiled to WebAssembly), standing in for the R process that Java's RExecution
// started (see the PORT-NOTE there).  Not a port of a Java class: the R it runs is Java's
// (loading the packages, installing missing ones, reading the tables, saving the result), and
// its errors are Java's.
//
// webR is loaded when R is first needed (it is a large download), and then kept: one R session
// runs every request, one at a time.  Java started a new process each time, so nothing carried
// over between runs; here, after each run, the packages it attached are detached, the global
// environment is emptied, and the options and working directory are put back (as decided in Phase 12; restarting webR each time takes seconds).  Namespaces loaded stay
// loaded (unloading and reloading tibble each run would take over a second).
import type { WebR } from "webr";
import { JavaFile } from "../../java/JavaFile.js";
import { UserException } from "../../utility-error/error/UserException.js";
import { Utility } from "../../utility/utility/Utility.js";
import type { RExecution } from "./RExecution.js";
import { RRead } from "./RRead.js";
import { RUtility } from "./RUtility.js";
import type { RValue } from "./RValue.js";

export class WebRSession
{
    // Java: p.waitFor(300, TimeUnit.SECONDS)
    public static timeoutMillis = 300_000;

    private static config: WebRSession.Config = {};
    // The running webR, once started (null after a timeout closes it):
    private static webR: Promise<WebR> | null = null;
    // Runs are one at a time; this is the last one queued:
    private static queue: Promise<unknown> = Promise.resolve();

    /** Where webR's files are, and where installed packages are kept; before R is first used. */
    public static configure(config: WebRSession.Config): void
    {
        WebRSession.config = config;
    }

    /** Runs a request in R, after any already queued. */
    public static run(request: RExecution.Request): Promise<RValue>
    {
        const result = WebRSession.queue.then(() => WebRSession.runNow(request));
        WebRSession.queue = result.catch(() => {});
        return result;
    }

    /** Closes webR (if started); it starts again when next needed. */
    public static close(): void
    {
        const webR = WebRSession.webR;
        WebRSession.webR = null;
        void webR?.then(w => w.close(), () => {});
    }

    private static start(): Promise<WebR>
    {
        WebRSession.webR ??= (async () =>
        {
            const { WebR } = await import("webr");
            const webR = new WebR(WebRSession.config.baseUrl === undefined ? {} : { baseUrl: WebRSession.config.baseUrl });
            await webR.init();
            await webR.FS.mkdir(WebRSession.LIBRARY);
            await webR.FS.mkdir(WebRSession.TEMP);
            const library = WebRSession.config.library;
            if (library !== undefined)
            {
                if (library.type === "IDBFS")
                    await webR.FS.mount("IDBFS", {}, WebRSession.LIBRARY);
                else
                    await webR.FS.mount("NODEFS", { root: library.root }, WebRSession.LIBRARY);
                await webR.FS.syncfs(true);
            }
            // Packages are found (and their dependencies installed) in Columnal's library first:
            await webR.evalRVoid(".libPaths(c(" + RUtility.escapeString(WebRSession.LIBRARY, true) + ", .libPaths()))");
            WebRSession.config.onStart?.();
            return webR;
        })();
        // If it fails, try again next time:
        WebRSession.webR.catch(() => { WebRSession.webR = null; });
        return WebRSession.webR;
    }

    private static async runNow(request: RExecution.Request): Promise<RValue>
    {
        let webR: WebR;
        try
        {
            webR = await WebRSession.start();
        }
        catch (e)
        {
            // Java: the IOException from starting the process
            throw new UserException("Problem running R", e);
        }
        const files: string[] = [];
        let timer: ReturnType<typeof setTimeout> | undefined;
        try
        {
            // (Not in Java, whose R had the computer's time zone.)  Each run is in UTC, the zone in
            // which a date-time without a zone goes to R as a POSIXct (ConvertToR.temporalVector),
            // and in which ConvertFromR reads one back, so that R shows and computes with the times
            // given.  (webR otherwise has the zone of the browser or process.)
            const lines: string[] = ["Sys.setenv(TZ = \"UTC\")"];
            // Java: if (!require(pkg)) { install.packages(pkg, ...); require(pkg);}
            for (const pkg of request.packages)
            {
                const name = RUtility.escapeString(pkg, true);
                lines.push("if (!require(" + name + ")) { .columnal_install(" + name + ");require(" + name + ");}");
            }
            for (const [name, rds] of request.tables)
            {
                const tableFile = WebRSession.TEMP + "/table" + files.length + ".rds";
                files.push(tableFile);
                await webR.FS.writeFile(tableFile, rds);
                lines.push(name + " <- readRDS(" + RUtility.escapeString(tableFile, true) + ")");
            }
            const expressionLines = Utility.splitLines(request.rExpression);
            const outputFile = WebRSession.TEMP + "/output.rds";
            files.push(outputFile);
            expressionLines[expressionLines.length - 1] = "saveRDS(" + expressionLines[expressionLines.length - 1] + ", file=" + RUtility.escapeString(outputFile, true) + ")";
            lines.push(...expressionLines);

            const evaluation = webR.evalR(WebRSession.RUN, { env: { script: lines.join("\n") }, captureConditions: false, captureStreams: false }).then(async r =>
            {
                const js = await r.toJs();
                if (js.type !== "character" || js.values.length !== 4)
                    throw new Error("Unexpected result from running R: " + JSON.stringify(js));
                return js.values as string[];
            });
            const timeout = new Promise<never>((_resolve, reject) =>
            {
                timer = setTimeout(() => reject(new WebRSession.Timeout()), WebRSession.timeoutMillis);
            });
            const [ok, output, error, installed] = await Promise.race([evaluation, timeout]);
            if (installed === "TRUE" && WebRSession.config.library !== undefined)
                await webR.FS.syncfs(false);
            if (ok !== "TRUE")
                throw new UserException("Exit code from running R (1) indicates error.  Output was:\n" + output + "\nError was:\n" + error);
            return RRead.readRData(new JavaFile(outputFile, await webR.FS.readFile(outputFile)));
        }
        catch (e)
        {
            if (e instanceof WebRSession.Timeout)
            {
                // Java: p.destroyForcibly().  webR's pending evaluation never settles once closed.
                WebRSession.close();
                throw new UserException("R process took too long to complete, giving up.\nOutput was:\n\nError was:\n");
            }
            if (e instanceof UserException)
                throw e;
            throw new UserException("Problem running R", e);
        }
        finally
        {
            clearTimeout(timer);
            if (WebRSession.webR !== null)
            {
                for (const f of files)
                    await webR.FS.unlink(f).catch(() => {});
            }
        }
    }
}

export namespace WebRSession
{
    export interface Config
    {
        // The URL of webR's files (in the npm package's dist directory); by default, beside webR's
        // script (right for Node, where it is the package's directory):
        readonly baseUrl?: string;
        // Where installed packages are kept between sessions: IndexedDB in the browser, or a
        // directory in Node.  Without one, they are only kept until webR closes.
        readonly library?: { readonly type: "IDBFS" } | { readonly type: "NODEFS"; readonly root: string };
        // Called each time webR has started (the GUI then has its files cached, for working offline):
        readonly onStart?: () => void;
    }

    export class Timeout extends Error
    {
    }

    // Columnal's package library, in webR's file system:
    export const LIBRARY = "/columnal-lib";
    // Where the tables and the result go:
    export const TEMP = "/tmp/columnal";

    /**
     * Runs `script` as Java's R process ran it (R --vanilla --slave, reading it from stdin), and
     * gives c(ok, output, errors, installed) as text.  As R's console does, it reads a line at a
     * time, and evaluates each top-level expression once it is complete, in the global environment
     * (as in Java's R, so that what R saves, such as a formula's environment, refers to it rather
     * than to an environment of our own, which RRead can't read).  Visible results are printed, and
     * warnings are printed after the expression that gave them.  On an error (or a syntax error, or
     * an expression left incomplete), R prints it as its console does, then "Execution halted",
     * and stops (Java saw a non-zero exit code).  .columnal_install installs a package into
     * Columnal's library (Java: install.packages); webR installs into a directory of its own, which
     * is then copied into the library (installing straight into IndexedDB fails).
     */
    export const RUN = `local({
    env <- globalenv()
    before <- search()
    oldOptions <- options()
    oldWd <- getwd()
    installed <- FALSE
    assign(".columnal_install", function(pkg) {
        tmp <- tempfile()
        dir.create(tmp)
        webr::install(pkg, lib = tmp, quiet = TRUE)
        file.copy(list.files(tmp, full.names = TRUE), "${LIBRARY}", recursive = TRUE)
        unlink(tmp, recursive = TRUE)
        installed <<- TRUE
    }, envir = env)
    out <- character()
    err <- character()
    outCon <- textConnection("out", "w", local = TRUE)
    errCon <- textConnection("err", "w", local = TRUE)
    sink(outCon)
    sink(errCon, type = "message")
    # R's console shows no call for an error or warning at the top level, where ours is eval's:
    callText <- function(call) if (is.null(call) || identical(call, quote(eval(e, env)))) NULL else deparse(call, nlines = 1)
    # As R's printWarnings (LONGWARN is 75):
    warningLines <- function(ws) {
        one <- function(w, prefix, width) {
            call <- callText(conditionCall(w))
            msg <- conditionMessage(w)
            if (is.null(call)) paste0(prefix, msg, " ")
            else paste0(prefix, "In ", call, " :", if (width + nchar(call) + nchar(msg) <= 75) " " else "\\n  ", msg)
        }
        if (length(ws) == 1) c("Warning message:", one(ws[[1]], "", 18))
        else c("Warning messages:", vapply(seq_along(ws), function(i) one(ws[[i]], paste0(i, ": "), 10), ""))
    }
    # As R's R_ConciseTraceback ("Calls: f -> g"), for the calls inside ours (R_NShowCalls is 50):
    callsText <- function(calls, errorCall) {
        ours <- which(vapply(calls, function(c) identical(c, quote(eval(e, env))), NA))
        if (length(ours) == 0) return(NULL)
        buf <- ""
        top <- ""
        tooMany <- FALSE
        ncalls <- 0
        for (c in rev(calls[-seq_len(ours[length(ours)])])) {
            this <- if (is.call(c) && is.symbol(c[[1]])) as.character(c[[1]]) else "<Anonymous>"
            if (this %in% c("stop", "warning", "suppressWarnings", ".signalSimpleWarning", ".handleSimpleError")) {
                buf <- ""
                ncalls <- 0
                tooMany <- FALSE
            }
            else {
                ncalls <- ncalls + 1
                if (tooMany) top <- this
                else if (nchar(buf) > 50) {
                    buf <- paste0("... ", buf)
                    tooMany <- TRUE
                    top <- this
                }
                else if (nchar(buf) > 0) buf <- paste0(this, " -> ", buf)
                else buf <- this
            }
        }
        if (tooMany && nchar(top) < 50) buf <- paste0(top, " ", buf)
        # No line if it adds nothing:
        if (ncalls == 1 && is.call(errorCall) && identical(buf, if (is.symbol(errorCall[[1]])) as.character(errorCall[[1]]) else "<Anonymous>")) return(NULL)
        if (nchar(buf) == 0) NULL else paste0("Calls: ", buf)
    }
    ok <- TRUE
    buffer <- character()
    for (line in strsplit(script, "\\n", fixed = TRUE)[[1]]) {
        buffer <- c(buffer, line)
        exprs <- tryCatch(parse(text = buffer, keep.source = FALSE), error = function(e) e)
        if (inherits(exprs, "error")) {
            parts <- regmatches(conditionMessage(exprs), regexec("^<text>:([0-9]+):([0-9]+): ([^\\n]*)", conditionMessage(exprs)))[[1]]
            if (length(parts) == 4 && parts[4] == "unexpected end of input")
                next
            if (length(parts) == 4) {
                l <- as.integer(parts[2])
                context <- c(buffer[seq_len(l - 1)], substr(buffer[l], 1, as.integer(parts[3])))
                message("Error: ", parts[4], if (l == 1) " in " else " in:\\n", "\\"", paste(context, collapse = "\\n"), "\\"")
            }
            else message("Error: ", conditionMessage(exprs))
            ok <- FALSE
            break
        }
        buffer <- character()
        for (e in exprs) {
            ws <- list()
            calls <- list()
            failed <- tryCatch(withCallingHandlers({
                r <- withVisible(eval(e, env))
                if (r$visible) print(r$value)
                NULL
            }, warning = function(w) {
                ws[[length(ws) + 1]] <<- w
                invokeRestart("muffleWarning")
            }, error = function(e) calls <<- sys.calls()), error = function(e) e)
            if (!is.null(failed)) {
                # As R's verrorcall_dflt (LONGWARN is 75):
                call <- callText(conditionCall(failed))
                msg <- conditionMessage(failed)
                if (is.null(call)) message("Error: ", msg)
                else message("Error in ", call, " : ", if (nchar(call) + 12 + nchar(strsplit(msg, "\\n", fixed = TRUE)[[1]][1]) > 75) "\\n  " else "", msg)
                traceback <- callsText(calls, conditionCall(failed))
                if (!is.null(traceback)) message(traceback)
                if (length(ws) > 0) {
                    w <- warningLines(ws)
                    w[1] <- paste0("In addition: ", w[1])
                    message(paste(w, collapse = "\\n"))
                }
                ok <- FALSE
                break
            }
            if (length(ws) > 0) message(paste(warningLines(ws), collapse = "\\n"))
        }
        if (!ok) break
    }
    if (ok && length(buffer) > 0) {
        message("Error: unexpected end of input")
        ok <- FALSE
    }
    if (!ok) message("Execution halted")
    sink(type = "message")
    sink()
    close(outCon)
    close(errCon)
    for (p in setdiff(search(), before)) try(detach(p, character.only = TRUE), silent = TRUE)
    rm(list = ls(globalenv(), all.names = TRUE), envir = globalenv())
    options(oldOptions)
    setwd(oldWd)
    c(as.character(ok), paste(out, collapse = "\\n"), paste(err, collapse = "\\n"), as.character(installed))
})`;
}
