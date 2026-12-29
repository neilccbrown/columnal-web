// The project the MCP server is working on: a .clmnl file, loaded into an engine in this process,
// and saved after each change.  Unless told to overwrite, changes go to a copy beside the file.
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { Transformation } from "../../src/engine/data/data/Transformation.js";
import { OverallVersion } from "../../src/engine/parsers/grammar/Versions.js";
import { AITools, type ToolResult } from "../../src/ai/tools.js";
import { GridWithColumnWidths } from "../../src/gui-logic/stf/gui/grid/GridWithColumnWidths.js";
import { EngineClient } from "../../src/gui/engine/EngineClient.js";
import type { TableInfo } from "../../src/gui/engine/protocol.js";
import { InPageTransport } from "../../src/gui/engine/transports.js";
import { RELEASES_URL } from "./updates.js";

export interface ProjectOptions
{
    readonly allowData: boolean;
    // Whether to save over the file opened, instead of to a copy
    readonly overwrite: boolean;
}

interface Open
{
    readonly client: EngineClient;
    readonly tools: AITools;
    readonly path: string;
    readonly savePath: string;
    // The file's column widths, to save again (see ProjectSession.saveContent):
    readonly widths: readonly string[];
    // Whether savePath has been written, so may be written over
    written: boolean;
}

export interface Opened
{
    readonly file: string;
    readonly savesTo: string;
    readonly loadErrors?: readonly string[];
}

/**
 * Which project a view shows: the file opened, and the one changes are saved to (which may not exist
 * yet).  The view is given these rather than asking for "the open project", as an AI app may send the
 * view's requests to a different process of this server from the AI's.
 */
export interface ViewSource
{
    readonly path: string;
    readonly savePath: string;
}

// The view's copy of the project, read from its file
interface Viewed
{
    readonly version: string;
    readonly client: EngineClient;
    // The tables each table is made from, including any only its expressions name
    readonly sources: () => ReadonlyMap<string, readonly string[]>;
    // The file's column widths, by grid column
    readonly widths: ReadonlyMap<number, number>;
}

/** A table as the view draws it: as the app's GUI is told of it, and what its grid also knows. */
export interface ViewTable extends TableInfo
{
    readonly rowCount: number | null;
    readonly sources: readonly string[];
    readonly columnWidths: readonly number[];
}

// A file saved by a newer Columnal can't be read: says so, with what to do
function checkFormat(content: string): void
{
    const lines = content.split(/\r?\n/).map(l => l.trim()).filter(l => l !== "");
    const format = lines[0] === "COLUMNAL" ? /^VERSION (\d+)$/.exec(lines[1] ?? "")?.[1] : undefined;
    const known = OverallVersion.asNumber(OverallVersion.latest());
    if (format !== undefined && Number(format) > known)
        throw new ProjectError(`This project was saved by a newer Columnal (file format ${format}; this extension reads up to ${known}). Install a newer extension from ${RELEASES_URL}`);
}

/** An error to tell the AI about. */
export class ProjectError extends Error
{
}

function fullPath(path: string): string
{
    const full = resolve(path.startsWith("~/") ? join(homedir(), path.substring(2)) : path);
    if (!full.toLowerCase().endsWith(".clmnl"))
        throw new ProjectError("Columnal projects are .clmnl files: " + full);
    return full;
}

// "<name>-ai.clmnl", or with a number, whichever doesn't exist
function copyPath(path: string): string
{
    const name = basename(path).replace(/\.clmnl$/i, "").replace(/-ai(-\d+)?$/, "");
    for (let i = 1; ; i++)
    {
        const candidate = join(dirname(path), `${name}-ai${i === 1 ? "" : "-" + i}.clmnl`);
        if (!existsSync(candidate))
            return candidate;
    }
}

export class ProjectFile
{
    private open: Open | null = null;
    private viewed: Viewed | null = null;
    // Requests run one at a time, so that opening can't come in the middle of a change:
    private queue: Promise<unknown> = Promise.resolve();

    public constructor(private readonly options: ProjectOptions)
    {
    }

    private queued<T>(task: () => Promise<T>): Promise<T>
    {
        const result = this.queue.then(task);
        this.queue = result.catch(() => {});
        return result;
    }

    private start(allowData: boolean): { readonly client: EngineClient, readonly tools: AITools, readonly sources: Viewed["sources"] }
    {
        const transport = new InPageTransport();
        // A file's R code must not run: there is nobody to ask about it, and here it wouldn't be
        // contained by a browser.
        transport.host.tableManager.setBanAllR(true);
        const client = new EngineClient(transport);
        const sources = (): ReadonlyMap<string, readonly string[]> => new Map(transport.host.tableManager.getAllTables()
            .map(t => [t.getId().getRaw(), t instanceof Transformation ? [...t.getSources()].map(s => s.getRaw()) : []]));
        return { client, tools: new AITools(client, { allowData }), sources };
    }

    public load(path: string): Promise<Opened>
    {
        return this.queued(async () =>
        {
            const file = fullPath(path);
            if (!existsSync(file))
                throw new ProjectError("There is no file " + file);
            const content = readFileSync(file, "utf8");
            checkFormat(content);
            const engine = this.start(this.options.allowData);
            const loaded = await engine.client.request("load", content);
            await engine.client.request("idle");
            // (Saving over a file which didn't all load would lose the rest)
            const overwrite = this.options.overwrite && loaded.errors.length === 0;
            this.replace({
                ...engine,
                path: file,
                savePath: overwrite ? file : copyPath(file),
                widths: loaded.columnWidths.map(([column, width]) => `COLUMNWIDTH ${column} ${Math.round(width)}`),
                written: overwrite,
            });
            return { file, savesTo: this.open!.savePath, ...(loaded.errors.length === 0 ? {} : { loadErrors: loaded.errors }) };
        });
    }

    public create(path: string): Promise<Opened>
    {
        return this.queued(async () =>
        {
            const file = fullPath(path);
            if (existsSync(file))
                throw new ProjectError("There is already a file " + file);
            this.replace({ ...this.start(this.options.allowData), path: file, savePath: file, widths: [], written: false });
            await this.save();
            return { file, savesTo: file };
        });
    }

    private replace(open: Open): void
    {
        this.open?.client.close();
        this.open = open;
    }

    private current(): Open
    {
        if (this.open === null)
            throw new ProjectError("No project is open: use open_project or new_project first");
        return this.open;
    }

    private async save(): Promise<void>
    {
        const open = this.current();
        const content = await open.client.request("save", open.widths);
        if (open.written)
        {
            // (Written beside and renamed, so that a failure leaves the old content)
            const temporary = open.savePath + ".tmp";
            writeFileSync(temporary, content);
            renameSync(temporary, open.savePath);
        }
        else
        {
            writeFileSync(open.savePath, content, { flag: "wx" });
            open.written = true;
        }
    }

    /** Runs an AI tool, saving if it changed the project. */
    public call(name: string, input: unknown): Promise<ToolResult & { readonly savedTo?: string }>
    {
        return this.queued(async () =>
        {
            const open = this.current();
            const result = await open.tools.call(name, input);
            if (!result.ok || !open.tools.definitions.some(d => d.name === name && d.mutates))
                return result;
            await open.client.request("idle");
            await this.save();
            return { ...result, savedTo: open.savePath };
        });
    }

    /** The open project, for a view of it. */
    public viewSource(): Promise<ViewSource>
    {
        return this.queued(async () =>
        {
            const { path, savePath } = this.current();
            return { path, savePath };
        });
    }

    // The file a view of the source shows: the one changes are saved to, once there is one
    private file(source: ViewSource): string
    {
        const saved = fullPath(source.savePath);
        const file = existsSync(saved) ? saved : fullPath(source.path);
        if (!existsSync(file))
            throw new ProjectError("There is no file " + file);
        return file;
    }

    /** The saved project that a view shows. */
    public viewContent(source: ViewSource): Promise<{ readonly file: string, readonly content: string }>
    {
        return this.queued(async () =>
        {
            const file = this.file(source);
            return { file, content: readFileSync(file, "utf8") };
        });
    }

    // The project as its file now is, loaded again only when the file has changed
    private async view(source: ViewSource): Promise<Viewed & { readonly file: string }>
    {
        const file = this.file(source);
        const { mtimeMs, size } = statSync(file);
        const version = JSON.stringify([file, mtimeMs, size]);
        if (this.viewed?.version !== version)
        {
            // (Its rows go to the user, not to the AI, so data is allowed)
            const content = readFileSync(file, "utf8");
            checkFormat(content);
            const engine = this.start(true);
            const loaded = await engine.client.request("load", content);
            await engine.client.request("idle");
            this.viewed?.client.close();
            this.viewed = { version, client: engine.client, sources: engine.sources, widths: new Map(loaded.columnWidths) };
        }
        return { ...this.viewed, file };
    }

    /** What the view shows: every table, or only the version if it hasn't changed since. */
    public viewState(source: ViewSource, since: string): Promise<object>
    {
        return this.queued(async () =>
        {
            const viewed = await this.view(source);
            if (since === viewed.version)
                return { version: viewed.version };
            const sources = viewed.sources();
            const tables: ViewTable[] = [];
            for (const info of await viewed.client.request("tableList"))
            {
                tables.push({
                    ...info,
                    sources: sources.get(info.id) ?? [],
                    rowCount: await viewed.client.request("length", info.id, info.version),
                    columnWidths: info.columnNames.map((_, i) => viewed.widths.get(info.column + i) ?? GridWithColumnWidths.DEFAULT_COLUMN_WIDTH),
                });
            }
            return { version: viewed.version, file: basename(viewed.file), tables };
        });
    }

    /** A page of a table's cells, as the app's grid is given them. */
    public viewRows(source: ViewSource, table: string, firstRow: number): Promise<ToolResult>
    {
        return this.queued(async () =>
        {
            const { client } = await this.view(source);
            const info = (await client.request("tableList")).find(t => t.id === table);
            if (info === undefined)
                return { ok: false, error: "There is no table " + table };
            const length = await client.request("length", info.id, info.version) ?? 0;
            const rows = await client.request("rows", info.id, info.version, Math.min(firstRow, length), Math.min(firstRow + 100, length));
            return { ok: true, value: { rows: rows ?? [] } };
        });
    }

    public close(): void
    {
        this.open?.client.close();
        this.open = null;
        this.viewed?.client.close();
        this.viewed = null;
    }
}
