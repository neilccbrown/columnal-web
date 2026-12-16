// The book (book/asciidoc, Java's book/src/main/asciidoc, with a chapter from the tutorials' video
// scripts), rendered by Asciidoctor.js into book/index.html, which the Help menu opens (Phase 13
// step 6).  A Vite plugin: the dev server (and so the GUI tests) renders it on each request, and the
// build renders it into the page it builds (a second page, besides the app's index.html), so the built
// site serves plain HTML, styled with the app's fonts.
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadFile, LoggerManager, MemoryLogger } from "@asciidoctor/core";
import type { Plugin } from "vite";

const bookDir = fileURLToPath(new URL("../book/", import.meta.url));
const sourceDir = join(bookDir, "asciidoc");

export interface RenderedBook
{
    readonly title: string;
    // The author and the version, as Asciidoctor's own page shows them under the title:
    readonly byline: string;
    // The table of contents (Asciidoctor's outline), and the book itself:
    readonly contents: string;
    readonly body: string;
    // What Asciidoctor warned of (a missing include, say):
    readonly warnings: readonly string[];
}

function escape(text: string): string
{
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export async function renderBook(): Promise<RenderedBook>
{
    const logger = MemoryLogger.create();
    const previous: unknown = LoggerManager.getLogger();
    LoggerManager.setLogger(logger);
    try
    {
        const doc = await loadFile(join(sourceDir, "book.ad"), { safe: "safe" });
        const title = doc.getDoctitle({ sanitize: true });
        const revision = [doc.getRevisionNumber() === undefined ? null : "v" + doc.getRevisionNumber(), doc.getRevisionDate() ?? null].filter(s => s !== null).join(", ");
        // (The document's converter, made by loading it, has the outline of its sections, as its own
        // page's table of contents; the types don't say so)
        const converter = (doc as unknown as { converter: { convert(node: unknown, name: string): unknown } }).converter;
        const contents = String(await converter.convert(doc, "outline"));
        const body = String(await doc.convert());
        return {
            title: escape(typeof title === "string" ? title : String(title)),
            byline: escape([doc.getAuthor(), revision].filter(s => s !== null && s !== "").join(" · ")),
            contents,
            body,
            warnings: logger.getMessages().map(m => `${m.severity}: ${typeof m.message === "string" ? m.message : m.message.text}`),
        };
    }
    finally
    {
        LoggerManager.setLogger(previous);
    }
}

export function book(): Plugin
{
    return {
        name: "columnal-book",
        // The book's page is built too:
        config()
        {
            return { build: { rolldownOptions: { input: { main: fileURLToPath(new URL("../index.html", import.meta.url)), book: join(bookDir, "index.html") } } } };
        },
        // A change to the book's text reloads it:
        configureServer(server)
        {
            server.watcher.add(sourceDir);
            server.watcher.on("change", file =>
            {
                if (file.startsWith(sourceDir))
                    server.ws.send({ type: "full-reload" });
            });
        },
        transformIndexHtml: {
            order: "pre",
            async handler(html, ctx)
            {
                if (!ctx.filename.startsWith(bookDir))
                    return html;
                const rendered = await renderBook();
                if (rendered.warnings.length > 0)
                    throw new Error("The book: " + rendered.warnings.join("; "));
                const parts: Record<string, string> = { title: rendered.title, byline: rendered.byline, contents: rendered.contents, body: rendered.body };
                return html.replace(/<!--book:(\w+)-->/g, (whole, name: string) => parts[name] ?? whole);
            },
        },
    };
}
