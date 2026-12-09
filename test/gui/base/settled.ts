// Waiting for the cause of a change on the page, rather than for a time or polling for the change: once
// the engine has done its work and the page has caught up, a test checks once, however slow the machine.
import { nextTick } from "vue";
import type { EngineClient } from "../../../src/gui/engine/EngineClient.js";
import { _test_liveEngines } from "../../../src/gui/engine/useEngine.js";

// A frame drawn (with a fallback, in case the browser holds frames back for a page out of view)
const frame = (): Promise<void> => new Promise(resolve =>
{
    const fallback = setTimeout(resolve, 200);
    requestAnimationFrame(() =>
    {
        clearTimeout(fallback);
        resolve();
    });
});

// The timers already set have run (a timer of 0 ms; the browser runs them in the order they were set)
const timers = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

/**
 * Resolves once Vue has updated the page, and two frames have been drawn (ResizeObservers, and what
 * they change, run between them), each followed by the timers set by then: the dialogs focus their
 * fields in a timer after an update.  (Firefox can draw two frames within a few milliseconds, before
 * such a timer has run.)
 */
export async function pageUpdated(): Promise<void>
{
    await nextTick();
    await frame();
    await timers();
    await frame();
    await timers();
}

/**
 * Resolves once the engine is idle (with its events all received: they come before idle's answer), and
 * the page has caught up (pageUpdated); again while the page asked the engine for more meanwhile (a
 * changed table's rows, or a dialog's next request before it shows), even if answered meanwhile.
 * Fails if the engine isn't idle within 30 s (idle waits for the requests before it, so one never
 * answered would otherwise hold the test until its own time is up), naming the requests waiting.
 */
export async function engineSettled(client: EngineClient): Promise<void>
{
    for (let round = 0; round < 50; round++)
    {
        const sentBefore = client._test_sentCount();
        await idleWithin(client, 30_000);
        await pageUpdated();
        // (Only the idle request sent this round)
        if (client._test_waiting().length === 0 && client._test_sentCount() === sentBefore + 1)
            return;
    }
    throw new Error("The page kept asking the engine for more");
}

async function idleWithin(client: EngineClient, ms: number): Promise<void>
{
    let timer: ReturnType<typeof setTimeout> | undefined;
    try
    {
        await Promise.race([client.whenIdle(), new Promise<never>((_, reject) =>
        {
            timer = setTimeout(() => reject(new Error("The engine wasn't idle after " + String(ms / 1000) + " s; waiting: " + client._test_waiting().join(", "))), ms);
        })]);
    }
    finally
    {
        clearTimeout(timer);
    }
}

/** engineSettled for each engine running (a project window's, a grid's), or pageUpdated if none is. */
export async function settled(): Promise<void>
{
    const engines = _test_liveEngines();
    if (engines.length === 0)
        await pageUpdated();
    for (const client of engines)
        await engineSettled(client);
}
