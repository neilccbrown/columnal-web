// The accessibility audit (Phase 13 step 5), run over the whole GUI suite when AXE_AUDIT=1 (with
// AXE_AUDIT_OUT naming the file for its findings): axe-core runs on the page shortly after a dialog, menu,
// list or tooltip appears (the first time each kind does in a test file), and otherwise at most twice a
// test, a few seconds apart, while the page changes (axe takes a while on a big grid), and what it finds
// is written out, with the test it was found in.  It also lists the elements that look clickable
// (a pointer cursor) that the keyboard can't reach (not focusable, and in nothing focusable).
// Off (the default), it does nothing.
import axe from "axe-core";
import { afterEach, beforeAll, beforeEach } from "vitest";
import { commands } from "vitest/browser";

declare module "vitest/browser"
{
    interface BrowserCommands
    {
        // (vitest.browser.config.ts)
        axeAuditEnabled(): Promise<boolean>;
        axeRecord(lines: string): Promise<void>;
    }
}

let enabled = false;
let testName = "";
let running: Promise<void> = Promise.resolve();
let timer: ReturnType<typeof setTimeout> | null = null;
let lastRun = 0;
let observer: MutationObserver | null = null;
const POPUP = "[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[role=tooltip],.light-dialog";
const GENERAL_INTERVAL = 3000;
const GENERAL_PER_TEST = 2;
let generalRuns = 0;
// The kinds of popup audited in this file (by their classes and role):
const popupsSeen = new Set<string>();

type Finding = { test: string, rule: string, impact: string | null, help: string, target: string, html: string, summary: string };

function describeTarget(e: Element): string
{
    const parts: string[] = [];
    for (let el: Element | null = e; el !== null && el !== document.body && parts.length < 4; el = el.parentElement)
    {
        const cls = [...el.classList].filter(c => !c.startsWith("v-") && !/^data-v-/.test(c)).slice(0, 2).map(c => "." + c).join("");
        const role = el.getAttribute("role");
        parts.unshift(el.tagName.toLowerCase() + cls + (role !== null ? `[role=${role}]` : ""));
    }
    return parts.join(" > ");
}

const FOCUSABLE = "a[href],button,input,select,textarea,summary,[tabindex],[contenteditable=true],[contenteditable=plaintext-only]";

// Elements with a pointer cursor (of their own, not inherited) that the keyboard can't reach
function clickableNotFocusable(): Finding[]
{
    const found: Finding[] = [];
    for (const e of document.body.querySelectorAll<HTMLElement>("*"))
    {
        if (e.closest(FOCUSABLE) !== null || !e.checkVisibility())
            continue;
        const cursor = getComputedStyle(e).cursor;
        if (cursor !== "pointer" || (e.parentElement !== null && getComputedStyle(e.parentElement).cursor === "pointer"))
            continue;
        found.push({ test: testName, rule: "x-clickable-not-focusable", impact: null, help: "Looks clickable (pointer cursor) but the keyboard can't reach it", target: describeTarget(e), html: e.outerHTML.slice(0, 200), summary: (e.textContent ?? "").trim().slice(0, 60) });
    }
    return found;
}

async function audit(): Promise<void>
{
    lastRun = Date.now();
    const findings: Finding[] = [];
    try
    {
        const results = await axe.run(document, { resultTypes: ["violations"] });
        for (const v of results.violations)
        {
            for (const node of v.nodes)
            {
                const el = document.querySelector(node.target.map(String).join(" "));
                findings.push({ test: testName, rule: v.id, impact: v.impact ?? null, help: v.help, target: el !== null ? describeTarget(el) : node.target.map(String).join(" "), html: node.html.slice(0, 200), summary: (node.failureSummary ?? "").slice(0, 300) });
            }
        }
        findings.push(...clickableNotFocusable());
    }
    catch (e)
    {
        // (The page changed under it, as the test went on: the next run has another go)
        findings.push({ test: testName, rule: "x-audit-error", impact: null, help: String(e), target: "", html: "", summary: "" });
    }
    if (findings.length > 0)
        await commands.axeRecord(findings.map(f => JSON.stringify(f)).join("\n") + "\n");
}

function schedule(soon: boolean): void
{
    if (timer !== null)
        return;
    if (!soon)
    {
        if (generalRuns >= GENERAL_PER_TEST || Date.now() - lastRun < GENERAL_INTERVAL)
            return;
        generalRuns++;
    }
    timer = setTimeout(() =>
    {
        timer = null;
        running = running.then(audit);
    }, 400);
}

beforeAll(async () =>
{
    enabled = await commands.axeAuditEnabled();
    if (!enabled)
        return;
    observer = new MutationObserver(records =>
    {
        let newPopup = false;
        for (const r of records)
        {
            for (const n of r.addedNodes)
            {
                if (!(n instanceof Element))
                    continue;
                for (const p of [...(n.matches(POPUP) ? [n] : []), ...n.querySelectorAll(POPUP)])
                {
                    const kind = [...p.classList].sort().join(".") + "[" + (p.getAttribute("role") ?? "") + "]";
                    if (!popupsSeen.has(kind))
                    {
                        popupsSeen.add(kind);
                        newPopup = true;
                    }
                }
            }
        }
        schedule(newPopup);
    });
    observer.observe(document.body, { childList: true, subtree: true });
});

beforeEach(ctx =>
{
    testName = (ctx.task.file?.name ?? "") + " > " + ctx.task.name;
    generalRuns = 0;
});

afterEach(async () =>
{
    if (!enabled)
        return;
    if (timer !== null)
    {
        clearTimeout(timer);
        timer = null;
    }
    await running;
});
