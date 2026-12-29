// The project view (MCP Apps) which the MCP server gives AI apps: the tables, how each is made, and
// its rows.  Read only; it asks the server every so often whether anything has changed.  (Everything
// from the project is put in as text, never as HTML.)
//
// It looks like the app: it uses the app's colours, number styles and fonts, lays numbers out the same
// way, and each transformation's description is its hat.
// The layout follows GridTable.vue and TableHatView.vue.
import { App } from "@modelcontextprotocol/ext-apps";
import { version as appVersion } from "../../../package.json";
import "../../../src/gui/styles/tokens.css";
import "../../../src/gui/styles/cells.css";
import { textSpans } from "../../../src/gui/grid/textSpans.js";
import type { CellContent, HatSegment } from "../../../src/gui/engine/protocol.js";
import notoMono from "../../../resources/gui/fonts/NotoMono-Regular.ttf?inline";
import notoSansBold from "../../../resources/gui/fonts/NotoSans-Bold.ttf?inline";
import notoSans from "../../../resources/gui/fonts/NotoSans-Regular.ttf?inline";
import type { ViewTable } from "../ProjectFile.js";
import { layoutGraph } from "./graph.js";
import { layoutNumbers, type DigitSizes } from "./numbers.js";

interface State
{
    readonly version: string;
    readonly file?: string;
    readonly tables?: readonly ViewTable[];
    readonly update?: { readonly version: string, readonly download: string };
}

interface Rows
{
    readonly rows: readonly (readonly CellContent[])[];
}

const POLL_MS = 1500;
const PAGE = 100;

const app = new App({ name: "columnal-project", version: appVersion }, { availableDisplayModes: ["inline", "fullscreen", "pip"] });
// Which project to show, from show_project's result, and the version of it shown
let source: { readonly path: string, readonly savePath: string } | null = null;
let version = "";
let tables: readonly ViewTable[] = [];
let selected: string | null = null;
let firstRow = 0;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K]
{
    const e = document.createElement(tag);
    if (text !== undefined)
        e.textContent = text;
    if (className !== undefined)
        e.className = className;
    return e;
}

const byId = (id: string): HTMLElement => document.getElementById(id)!;

type ToolReply = Awaited<ReturnType<App["callServerTool"]>>;

// A tool result's value, which not every app passes on as structured content
function valueOf<T>(result: Pick<ToolReply, "content" | "structuredContent">): T | null
{
    if (result.structuredContent !== undefined)
        return result.structuredContent as T;
    try
    {
        return JSON.parse(result.content.map(c => c.type === "text" ? c.text : "").join("")) as T;
    }
    catch
    {
        return null;
    }
}

// The value, or what went wrong
async function request<T extends object>(name: string, args: Record<string, unknown>): Promise<T | string>
{
    const result = await app.callServerTool({ name, arguments: { ...source, ...args } });
    const text = result.content.map(c => c.type === "text" ? c.text : "").join(" ");
    if (result.isError)
        return text;
    return valueOf<T>(result) ?? "The app gave no data for " + name;
}

function showProblem(message: string): void
{
    byId("table").replaceChildren(element("p", message, "message problem"));
}

// The app's colours for a table's title (GridTable.vue)
function kindClass(t: ViewTable): string
{
    return t.check?.failing === true ? "check-failing" : t.kind;
}

function select(table: string): void
{
    selected = table;
    firstRow = 0;
    renderList();
    void renderTable().catch(report);
}

// The graph's spacing: between rows (as the buttons are spaced, in view.html) and columns, the dots'
// size, and the arrows' heads
const PITCH = 28;
const LANE = 12;
const DOT = 4;
const HEAD = 5;

function svg(tag: string, attributes: Readonly<Record<string, string>>): SVGElement
{
    const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes))
        e.setAttribute(name, value);
    return e;
}

// The list of tables, each below those it is made from, with arrows showing which those are
function renderList(): void
{
    const graph = layoutGraph(tables.map(t => ({ id: t.id, sources: t.sources })));
    const byName = new Map(tables.map(t => [t.id, t]));
    const places = new Map(graph.rows.map((r, i) => [r.id, { x: r.lane * LANE + LANE / 2, y: i * PITCH + PITCH / 2 }]));
    const width = graph.lanes * LANE;
    const drawing = svg("svg", { width: String(width), height: String(graph.rows.length * PITCH), "aria-hidden": "true" });
    // (The selected table's lines last, so that they are on top)
    const touches = (e: { readonly from: string, readonly to: string }): boolean => e.from === selected || e.to === selected;
    for (const edge of [...graph.edges].sort((a, b) => Number(touches(a)) - Number(touches(b))))
    {
        const from = places.get(edge.from)!;
        const to = places.get(edge.to)!;
        const end = to.y - DOT - HEAD;
        // Down the source's column to the row above, then across into the table's
        const bend = to.y - PITCH;
        const path = from.x === to.x
            ? `M${from.x} ${from.y}V${end}`
            : `M${from.x} ${from.y}V${bend}C${from.x} ${bend + PITCH / 2} ${to.x} ${end - PITCH / 2} ${to.x} ${end}`;
        const group = svg("g", { class: touches(edge) ? "edge selected" : "edge" });
        group.append(svg("path", { d: path }), svg("polygon", { points: `${to.x - 3.5},${end} ${to.x + 3.5},${end} ${to.x},${end + HEAD}` }));
        drawing.append(group);
    }
    for (const row of graph.rows)
    {
        const place = places.get(row.id)!;
        drawing.append(svg("circle", { cx: String(place.x), cy: String(place.y), r: String(DOT), class: kindClass(byName.get(row.id)!) }));
    }

    const buttons = element("div", undefined, "names");
    buttons.append(...graph.rows.map(row =>
    {
        const t = byName.get(row.id)!;
        const button = element("button", t.id);
        button.title = t.sources.length === 0 ? t.id : `${t.id} (from ${t.sources.join(", ")})`;
        button.setAttribute("aria-pressed", String(t.id === selected));
        if (t.error !== null || (t.check !== null && t.check.passed !== true))
            button.classList.add("problem");
        button.onclick = () => select(t.id);
        return button;
    }));
    byId("tables").replaceChildren(drawing, buttons);
}

// A transformation's description, as the app's "hat" (its links to source tables select them)
function hat(segments: readonly HatSegment[]): HTMLElement
{
    const box = element("div", undefined, "hat");
    box.append(...segments.map(segment =>
    {
        const link = segment.link;
        if (link?.kind !== "source" || !tables.some(t => t.id === link.tableId))
            return element("span", segment.text, segment.classes.filter(c => c !== "styled-text-clickable").join(" "));
        const button = element("button", segment.text, "source");
        button.onclick = () => select(link.tableId);
        return button;
    }));
    return box;
}

async function renderTable(): Promise<void>
{
    const table = tables.find(t => t.id === selected);
    const main = byId("table");
    if (table === undefined)
    {
        main.replaceChildren(element("p", "No tables yet.", "message"));
        return;
    }
    let data: Rows | string | null = null;
    if (table.check === null && table.error === null)
    {
        const start = firstRow;
        data = await request<Rows>("view_rows", { table: table.id, firstRow: start });
        // (Another table or page may have been picked meanwhile)
        if (selected !== table.id || firstRow !== start)
            return;
    }
    const scroll = element("div", undefined, "scroll");
    if (table.hat !== null)
        scroll.append(hat(table.hat.content));
    scroll.append(grid(table, typeof data === "string" || data === null ? [] : data.rows));
    if (typeof data === "string")
        scroll.append(element("p", data, "table-error"));
    const parts: HTMLElement[] = [scroll];
    if (data !== null && typeof data !== "string")
        parts.push(pager(table, data.rows.length));
    // (Kept scrolled where it was, if this is the same table drawn again after a change)
    const old = main.querySelector<HTMLElement>(".scroll");
    const place = main.dataset["shows"] === `${table.id}/${firstRow}` && old !== null ? [old.scrollLeft, old.scrollTop] as const : null;
    main.dataset["shows"] = `${table.id}/${firstRow}`;
    main.replaceChildren(...parts);
    if (place !== null)
        [scroll.scrollLeft, scroll.scrollTop] = place;
}

// The widths of the digits and the point in the number styles (as cellDisplay.ts measures them), once
// the fonts have loaded
let sizes: DigitSizes | null = null;

function digitSizes(): DigitSizes
{
    if (sizes !== null)
        return sizes;
    const root = element("div", undefined, "stf-cell-number");
    root.style.cssText = "position: absolute; visibility: hidden; white-space: pre;";
    document.body.append(root);
    const measure = (className: string, text: string): number =>
    {
        const span = element("span", text, className);
        root.append(span);
        return span.getBoundingClientRect().width / 20;
    };
    sizes = { left: measure("stf-number-int", "0".repeat(20)), right: measure("stf-number-frac", "0".repeat(20)), dot: measure("stf-number-dot", ".".repeat(22)) };
    root.remove();
    return sizes;
}

// A column's cells, as the app shows them: numbers lined up on their decimal points
function columnCells(contents: readonly (CellContent | undefined)[], isNumber: boolean, editable: boolean, styles: readonly string[], width: number): HTMLElement[]
{
    const parts = !isNumber || !editable ? []
        : layoutNumbers(contents.map(c => c?.kind === "value" ? c.text : null), width, digitSizes());
    return contents.map((content, r) =>
    {
        const cell = element("div", undefined, ["cell", ...styles].join(" "));
        cell.style.width = width + "px";
        if (isNumber)
            cell.classList.add("align-right");
        if (content !== undefined && content.kind !== "value")
            cell.classList.add("has-error");
        const number = parts[r];
        if (number)
        {
            cell.append(element("span", number.integer, "stf-number-int"),
                element("span", number.dot, number.dotVisible ? "stf-number-dot" : "stf-number-dot stf-number-dot-invisible"),
                element("span", number.fraction, "stf-number-frac"));
        }
        else if (content !== undefined && content.kind !== "error" && content.plain === true)
            cell.append(...textSpans(content.text).map(span => element("span", span.text, span.classes.join(" "))));
        else
            cell.textContent = content?.text ?? "";
        if (content?.kind === "error")
            cell.title = content.text;
        return cell;
    });
}

// The table as the app's grid draws it
function grid(table: ViewTable, rows: readonly (readonly CellContent[])[]): HTMLElement
{
    const result = element("div", undefined, "sheet");
    const title = element("div", table.id, "title " + kindClass(table));
    result.append(title);
    if (table.check !== null)
    {
        result.classList.add("check");
        result.append(element("div", table.check.text, "check-result"));
        return result;
    }
    // (As wide as the columns, or wide enough to read the title and any error)
    result.style.width = Math.max(table.columnWidths.reduce((a, b) => a + b, 0), table.error === null ? 100 : 300) + "px";
    const header = (className: string, texts: readonly string[]): HTMLElement =>
    {
        const row = element("div", undefined, "header-row");
        row.append(...texts.map((text, c) =>
        {
            const heading = element("div", text, [className, ...(className === "column-name" ? table.columnHeaderClasses[c] ?? [] : [])].join(" "));
            heading.style.width = table.columnWidths[c] + "px";
            heading.title = text;
            return heading;
        }));
        return row;
    };
    const head = element("div", undefined, "head");
    head.append(header("column-name", table.columnNames), header("column-type", table.columnTypes));
    result.append(head);
    if (table.error !== null)
        result.append(element("p", table.error, "table-error"));
    const columns = table.columnNames.map((_, c) => columnCells(rows.map(r => r[c]), table.columnNumber[c] ?? false, table.columnEditable[c] ?? false, table.columnStyles[c] ?? [], table.columnWidths[c]!));
    const labelWidth = `calc(${String(table.rowCount ?? 0).length}ch + 8px)`;
    result.style.setProperty("--label-width", labelWidth);
    result.append(...rows.map((_, r) =>
    {
        const row = element("div", undefined, "row");
        row.append(element("div", String(firstRow + r + 1), "row-label"),
            ...columns.map(column => column[r]!));
        return row;
    }));
    return result;
}

function pager(table: ViewTable, shown: number): HTMLElement
{
    const total = table.rowCount ?? shown;
    const pager = element("p", undefined, "pager");
    const move = (label: string, to: number, enabled: boolean): HTMLButtonElement =>
    {
        const button = element("button", label);
        button.disabled = !enabled;
        button.onclick = () =>
        {
            firstRow = to;
            void renderTable();
        };
        return button;
    };
    pager.append(move("Previous", firstRow - PAGE, firstRow > 0),
        element("span", total === 0 ? "No rows" : `Rows ${firstRow + 1}–${firstRow + shown} of ${total}`),
        move("Next", firstRow + PAGE, firstRow + shown < total));
    return pager;
}

// A newer extension has been released
function showUpdate(update: NonNullable<State["update"]>): void
{
    const notice = byId("update");
    const [text, url] = notice.querySelectorAll("span");
    text!.textContent = `A newer Columnal extension (${update.version}) is available.`;
    url!.textContent = update.download;
    notice.querySelector("button")!.onclick = () => void app.openLink({ url: update.download }).catch(e => console.warn("Could not open the link", e));
    notice.hidden = false;
}

// Has the server open the project in the web app; the status says what happened, with the file's path
// in case it needs opening by hand
async function openInApp(): Promise<void>
{
    const status = byId("status");
    status.textContent = "Opening…";
    const result = await request<{ readonly opened: boolean, readonly file: string, readonly problem?: string }>("open_in_app", {});
    if (typeof result === "string")
        status.textContent = result;
    else if (result.opened)
        status.textContent = "Opened in your browser";
    else
        status.textContent = `${result.problem} Use "Upload a file" in Columnal: ${result.file}`;
    status.title = status.textContent;
}

async function refresh(): Promise<void>
{
    if (source === null)
        return;
    const state = await request<State>("view_state", { since: version });
    if (typeof state === "string")
    {
        showProblem(state);
        // (So that it is drawn again once the trouble has passed)
        version = "";
        return;
    }
    if (state.update !== undefined)
        showUpdate(state.update);
    if (state.tables === undefined)
        return;
    version = state.version;
    tables = state.tables;
    byId("open").hidden = false;
    byId("file").textContent = state.file ?? "";
    if (!tables.some(t => t.id === selected))
    {
        selected = tables[0]?.id ?? null;
        firstRow = 0;
    }
    renderList();
    await renderTable();
}

function report(e: unknown): void
{
    console.error(e);
    showProblem(String(e));
    version = "";
}

// The app's fonts, given to the browser as bytes: AI apps may not let a view load a font from a URL,
// even a data: one.
async function loadFonts(): Promise<void>
{
    const faces = [["Noto Sans", notoSans, "normal"], ["Noto Sans", notoSansBold, "bold"], ["Noto Mono", notoMono, "normal"]] as const;
    for (const [family, url, weight] of faces)
    {
        const bytes = Uint8Array.from(atob(url.substring(url.indexOf(",") + 1)), c => c.charCodeAt(0));
        const face = new FontFace(family, bytes, { weight });
        document.fonts.add(face);
        await face.load();
    }
}

function applyContext(): void
{
    const context = app.getHostContext();
    const full = byId("fullscreen");
    full.hidden = !(context?.availableDisplayModes ?? []).includes("fullscreen");
    full.textContent = context?.displayMode === "fullscreen" ? "Exit full screen" : "Full screen";
}

async function start(): Promise<void>
{
    app.onhostcontextchanged = () => applyContext();
    // (Before any numbers are laid out, which needs the digits' widths; without the fonts it looks less
    // like the app, but still works)
    const fonts = loadFonts().catch((e: unknown) => console.warn("Could not load the fonts", e));
    // (Set before connecting, as the result may come at once)
    app.ontoolresult = result =>
    {
        const shown = valueOf<{ path?: string, savePath?: string }>(result);
        if (shown?.path !== undefined && shown.savePath !== undefined)
        {
            source = { path: shown.path, savePath: shown.savePath };
            version = "";
            void fonts.then(refresh).catch(report);
        }
    };
    const waiting = setTimeout(() => showProblem("Still waiting for the app to connect to this view."), 5000);
    await app.connect();
    clearTimeout(waiting);
    setTimeout(() =>
    {
        if (source === null)
            showProblem("The app hasn't said which project to show. Ask for it to be shown again.");
    }, 5000);
    applyContext();
    byId("open").onclick = () => void openInApp().catch(e => { byId("status").textContent = String(e); });
    byId("fullscreen").onclick = async () =>
    {
        await app.requestDisplayMode({ mode: app.getHostContext()?.displayMode === "fullscreen" ? "inline" : "fullscreen" });
        applyContext();
    };
    await fonts;
    // (One refresh at a time, the next a while after it ends)
    const poll = async (): Promise<void> =>
    {
        if (!document.hidden)
            await refresh().catch(report);
        setTimeout(() => void poll(), POLL_MS);
    };
    await poll();
}

void start().catch(report);
