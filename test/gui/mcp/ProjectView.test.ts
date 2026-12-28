// The MCP server's view of a project (scripts/mcp/view/), drawn in the browser, with the AI app it
// would be in replaced by a fake which answers the view's requests.
import { describe, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import viewHtml from "../../../scripts/mcp/view/view.html?raw";

const server = vi.hoisted(() => ({
    version: "1",
    tables: [] as Record<string, unknown>[],
    calls: [] as { name: string, arguments: Record<string, unknown> }[],
    modes: [] as string[],
}));

vi.mock("@modelcontextprotocol/ext-apps", () => ({
    App: class
    {
        public ontoolresult: (result: object) => void = () => {};
        public onhostcontextchanged = (): void => {};
        private mode = "inline";

        public async connect(): Promise<void>
        {
            // As the app does: passes on show_project's result
            setTimeout(() => this.ontoolresult({ content: [], structuredContent: { path: "/p/a.clmnl", savePath: "/p/a-ai.clmnl" } }));
        }

        public getHostContext(): object
        {
            return { availableDisplayModes: ["inline", "fullscreen"], displayMode: this.mode };
        }

        public async requestDisplayMode({ mode }: { mode: string }): Promise<void>
        {
            server.modes.push(mode);
            this.mode = mode;
        }

        public async callServerTool(call: { name: string, arguments: Record<string, unknown> }): Promise<object>
        {
            server.calls.push(call);
            const args = call.arguments;
            const reply = (structuredContent: object): object => ({ content: [], structuredContent });
            if (call.name === "view_state")
                return reply(args["since"] === server.version ? { version: server.version } : { version: server.version, file: "a-ai.clmnl", tables: server.tables });
            if (call.name === "open_in_app")
                return reply({ opened: false, file: "/p/a-ai.clmnl", problem: "No browser." });
            const first = args["firstRow"] as number;
            const value = (text: string, plain: boolean = false): object => ({ kind: "value", text, plain });
            const count = Math.min(100, 150 - first);
            return reply({
                rows: Array.from({ length: count }, (_, i) => first + i).map(r => [
                    value(r === 0 ? "  <b>x</b> " : "n" + r, true),
                    r === 1 ? { kind: "error", text: "Not a number" } : value(r === 0 ? "1.5" : "10.25"),
                ]),
            });
        }
    },
}));

const table = (id: string, more: Record<string, unknown> = {}): Record<string, unknown> => ({
    id, kind: "data", sources: [], check: null, error: null, hat: null,
    columnNames: ["Name", "Size"], columnTypes: ["Text", "Number"], columnNumber: [false, true], columnEditable: [true, true],
    columnStyles: [[], []], columnHeaderClasses: [[], []], columnWidths: [150, 100], rowCount: 150,
    ...more,
});

const main = (): HTMLElement => document.getElementById("table")!;
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const texts = (selector: string): string[] => all(selector).map(e => e.textContent);
const button = (text: string): HTMLButtonElement => all("button").find(b => b.textContent === text) as HTMLButtonElement;

describe("The MCP server's project view", () =>
{
    test("draws the tables and their graph, pages rows, follows changes and opens in the app", async () =>
    {
        server.tables = [
            table("Sorted", { kind: "transformation", sources: ["Source"], hat: { content: [{ text: "Sort ", classes: [], link: null }, { text: "Source", classes: [], link: { kind: "source", tableId: "Source" } }] } }),
            table("Source"),
            table("Checked", { kind: "transformation", sources: ["Source"], check: { failing: true, passed: false, text: "Fail" } }),
        ];
        const page = new DOMParser().parseFromString(viewHtml, "text/html");
        document.head.append(...page.querySelectorAll("style"));
        page.querySelectorAll("script").forEach(s => s.remove());
        document.body.innerHTML = page.body.innerHTML;
        await import("../../../scripts/mcp/view/view.js");

        // The list, sources first, with a line from the source to each table made from it:
        await vi.waitUntil(() => all(".row").length === 100);
        expect(texts("#tables button")).toEqual(["Source", "Checked", "Sorted"]);
        expect(all("#tables .edge")).toHaveLength(2);
        expect(all("#tables circle").map(c => c.getAttribute("class"))).toEqual(["data", "check-failing", "transformation"]);
        expect(button("Checked").classList.contains("problem")).toBe(true);
        expect(document.getElementById("file")!.textContent).toBe("a-ai.clmnl");

        // The first table listed by the server is shown, with its hat, headings and cells:
        expect(texts(".title")).toEqual(["Sorted"]);
        expect(texts(".column-name")).toEqual(["Name", "Size"]);
        expect(texts(".column-type")).toEqual(["Text", "Number"]);
        const [first, second] = all(".row");
        const cells = [...first!.querySelectorAll<HTMLElement>(".cell")];
        // (A project's text is never read as HTML; its outer spaces are marked)
        expect(cells[0]!.textContent).toBe("  <b>x</b> ");
        expect(main().querySelector("b")).toBeNull();
        expect(cells[0]!.querySelectorAll(".stf-text-space")).toHaveLength(2);
        // Numbers line up on their decimal points:
        const dot = (row: HTMLElement): number => row.querySelector(".stf-number-dot")!.getBoundingClientRect().left;
        expect(Math.abs(dot(first!) - dot(all(".row")[2]!))).toBeLessThan(1);
        expect(second!.querySelector<HTMLElement>(".has-error")!.title).toBe("Not a number");

        // Pages of rows:
        expect(button("Previous").disabled).toBe(true);
        expect(main().textContent).toContain("Rows 1–100 of 150");
        await userEvent.click(button("Next"));
        await vi.waitUntil(() => all(".row").length === 50);
        expect(texts(".row-label")[0]).toBe("101");
        expect(button("Next").disabled).toBe(true);

        // A source's link in the hat selects it, from its first row:
        await userEvent.click(main().querySelector("button.source")!);
        await vi.waitUntil(() => texts(".title")[0] === "Source" && all(".row").length === 100);
        expect(button("Source").getAttribute("aria-pressed")).toBe("true");

        // A check shows its result, not rows:
        await userEvent.click(button("Checked"));
        await vi.waitUntil(() => texts(".check-result")[0] === "Fail");
        expect(all(".row")).toHaveLength(0);

        // A change in the file is picked up by polling; a table with an error shows it:
        server.tables = [table("Broken", { error: "Missing column", rowCount: null })];
        server.version = "2";
        await vi.waitUntil(() => texts("#tables button").join() === "Broken", { timeout: 5000 });
        await vi.waitUntil(() => texts(".table-error")[0] === "Missing column");

        await userEvent.click(button("Open in Columnal"));
        await vi.waitUntil(() => document.getElementById("status")!.textContent === 'No browser. Use "Upload a file" in Columnal: /p/a-ai.clmnl');
        expect(server.calls.find(c => c.name === "open_in_app")!.arguments).toEqual({ path: "/p/a.clmnl", savePath: "/p/a-ai.clmnl" });

        await userEvent.click(button("Full screen"));
        await vi.waitUntil(() => button("Exit full screen") !== undefined);
        expect(server.modes).toEqual(["fullscreen"]);
    });
});
