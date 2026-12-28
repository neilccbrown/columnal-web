// Opening a project carried in a link's fragment, "#import=<data>&name=<name>": the data is the
// project's saved content, gzipped then base64url encoded.  The fragment isn't sent to the web
// server.  The project becomes a stored one, as an uploaded file does.  (Not in the Java original;
// the MCP server makes these links: scripts/mcp/openInApp.ts)
import { showAlert } from "../alerts.js";
import { t } from "../i18n.js";
import type { ProjectStore } from "./ProjectStore.js";

export interface LinkedProject
{
    readonly data: string;
    readonly name: string;
}

export function linkedProjectInHash(hash: string): LinkedProject | null
{
    const m = /^#import=([^&]*)(?:&name=(.*))?$/.exec(hash);
    if (m === null)
        return null;
    let name = "";
    try
    {
        name = decodeURIComponent(m[2] ?? "");
    }
    catch
    {
        // (A badly made link's name isn't worth refusing it for)
    }
    return { data: m[1]!, name: name === "" ? "Untitled" : name };
}

async function content(data: string): Promise<string>
{
    const binary = atob(data.replaceAll("-", "+").replaceAll("_", "/"));
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}

/**
 * Stores the linked project and shows it, using one already stored if it is the same.  A project's R
 * code runs as soon as it is opened, and could reach the other stored projects, and anyone can make a
 * link: so a project which may have R is only opened if the user agrees.
 */
export async function importLinkedProject(linked: LinkedProject, store: ProjectStore, show: (id: string) => void): Promise<void>
{
    let text: string;
    try
    {
        text = await content(linked.data);
        if (!text.startsWith("COLUMNAL"))
            throw new Error("Not a Columnal project");
    }
    catch
    {
        showAlert({ title: t("project.link.title"), message: t("project.link.bad") });
        return;
    }
    const open = async (): Promise<void> =>
    {
        for (const project of await store.list())
        {
            if (project.name === linked.name && (await store.get(project.id))?.content === text)
            {
                show(project.id);
                return;
            }
        }
        show(await store.create(linked.name, text));
    };
    // (Any mention of the R transformation's name, rather than parsing, to err on the side of asking)
    if (/runr/i.test(text))
        showAlert({ title: t("project.link.title"), message: t("project.link.r", linked.name), onYes: () => void open() });
    else
        await open();
}
