// Measures the app (Phase 13 step 4), as built for production, in each browser: opening a project
// made by genProject.ts (until its tables show, and until the cells in view have their values),
// scrolling down its tables (frame times, and how long the rows take to arrive), an edit to Data's
// first Value (until Calc's Double shows the change), and the page's memory.
// Needs the production build served: npm run build, then npm run preview -- --port 4173.  Then
//   node scripts/perf/app.mjs <file.clmnl> [chromium|firefox|webkit ...]
import { readFileSync } from "node:fs";
import { chromium, firefox, webkit } from "playwright";

const file = process.argv[2];
const browsers = process.argv.length > 3 ? process.argv.slice(3) : ["chromium", "firefox", "webkit"];
const url = process.env.PERF_URL ?? "http://localhost:4173/";
const content = readFileSync(file, "utf8");
const fmt = ms => ms >= 1000 ? (ms / 1000).toFixed(2) + " s" : ms.toFixed(0) + " ms";

// In the page: frame times while scrolling the grid by dy each frame, for frames frames, and how many
// frames had cells waiting for their content
const scrollBenchmark = ([dy, frames]) => new Promise(resolve =>
{
    const grid = document.querySelector("[data-testid=grid]");
    const times = [];
    let waiting = 0;
    let last = performance.now();
    let n = 0;
    const step = now =>
    {
        times.push(now - last);
        last = now;
        if (document.querySelector(".cell.loading") !== null)
            waiting++;
        if (n++ < frames)
        {
            grid.scrollTop += dy;
            requestAnimationFrame(step);
        }
        else
        {
            const sorted = [...times.slice(1)].sort((a, b) => a - b);
            resolve({ frames: sorted.length, mean: sorted.reduce((a, b) => a + b, 0) / sorted.length, p95: sorted[Math.floor(sorted.length * 0.95)], max: sorted.at(-1), over50: sorted.filter(t => t > 50).length, waiting, scrollTop: grid.scrollTop });
        }
    };
    requestAnimationFrame(step);
});

// In the page: scrolls across to a table (its left edge at the view's), or back to the start
const scrollToTable = name =>
{
    const grid = document.querySelector("[data-testid=grid]");
    const table = name === null ? null : document.querySelector(`.table[data-table="${name}"]`);
    grid.scrollLeft = table === null ? 0 : grid.scrollLeft + table.getBoundingClientRect().left - grid.getBoundingClientRect().left - 20;
};

// The time until a table out of view shows its cells, once scrolled to
async function visit(page, names)
{
    const times = [];
    for (const name of names)
    {
        await page.evaluate(scrollToTable, name);
        times.push(`${name} ${fmt(await page.evaluate(untilLoaded, name))}`);
    }
    await page.evaluate(scrollToTable, null);
    await page.evaluate(untilLoaded);
    return times.join(", ");
}

// In the page: how long until no cell in view waits for its content (after two frames, for the page to
// show what changed), and the table named (if any) shows cells
const untilLoaded = name => new Promise(resolve =>
{
    const start = performance.now();
    let frames = 0;
    const check = () =>
    {
        const cells = name === undefined || name === null ? ".cell" : `.table[data-table="${name}"] .cell`;
        if (++frames > 2 && document.querySelector(".cell.loading") === null && document.querySelector(cells) !== null)
            resolve(performance.now() - start);
        else
            requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
});

for (const name of browsers)
{
    const type = { chromium, firefox, webkit }[name];
    const browser = await type.launch();
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    page.on("pageerror", e => console.log("  pageerror:", e.message));
    await page.goto(url);
    // The project, put straight into the app's storage (ProjectStore), then opened as a link to it does
    await page.evaluate(text => new Promise((resolve, reject) =>
    {
        const request = indexedDB.open("columnal", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("projects", { keyPath: "id" });
        request.onsuccess = () =>
        {
            const tx = request.result.transaction("projects", "readwrite");
            tx.objectStore("projects").put({ id: "perf", name: "Perf", content: text, saved: Date.now(), lastOpened: null });
            tx.oncomplete = () => { request.result.close(); resolve(); };
            tx.onerror = () => reject(tx.error);
        };
        request.onerror = () => reject(request.error);
    }), content);
    const tableCount = (content.match(/^(DATA|TRANSFORMATION) @BEGIN/gm) ?? []).length;
    console.log(`${name}: ${file} (${(content.length / 1e6).toFixed(1)} MB, ${tableCount} tables)`);

    const t0 = Date.now();
    await page.evaluate(() => { location.hash = "#project=perf"; });
    await page.waitForFunction(n => document.querySelectorAll(".table").length === n, tableCount, { timeout: 600_000, polling: 50 });
    const tablesMs = Date.now() - t0;
    await page.evaluate(untilLoaded);
    console.log(`  open: tables shown after ${fmt(tablesMs)}, the cells in view after ${fmt(Date.now() - t0)}`);
    // (From the right, so that each adds one table to those in view: the view is wider than a table)
    const others = ["Joined", "Totals", "Sorted", "Filtered"];
    console.log(`  scrolled across to each other table, its cells after: ${await visit(page, others)}`);

    for (const [label, dy, frames] of [["down 100 px a frame", 100, 300], ["down 2,000 px a frame", 2000, 300]])
    {
        const r = await page.evaluate(scrollBenchmark, [dy, frames]);
        const settle = await page.evaluate(untilLoaded);
        console.log(`  scroll ${label}: ${r.frames} frames, mean ${r.mean.toFixed(1)} ms, p95 ${r.p95.toFixed(1)} ms, max ${r.max.toFixed(0)} ms, ${r.over50} over 50 ms; cells waiting in ${r.waiting} frames; all there ${fmt(settle)} after`);
    }
    await page.evaluate(() => { document.querySelector("[data-testid=grid]").scrollTop = 0; });
    await page.evaluate(untilLoaded, "Data");

    // An edit: Data's first Value, then until Calc's Double shows it
    const value = await page.evaluate(() => document.querySelector('.table[data-table="Data"] .row[data-row="0"] .cell[data-col="2"]')?.textContent?.trim() ?? null);
    if (value !== null)
    {
        const newValue = String(Number(value) + 1);
        await page.click('.table[data-table="Data"] .row[data-row="0"] .cell[data-col="2"]');
        await page.keyboard.press("Enter");
        await page.keyboard.press(process.platform === "darwin" ? "Meta+a" : "Control+a");
        await page.keyboard.type(newValue);
        const doubled = String(2 * Number(newValue));
        const e0 = Date.now();
        await page.keyboard.press("Enter");
        // (A re-run replaces Calc, which shows no rows until they arrive)
        await page.waitForFunction(d => document.querySelector('.table[data-table="Calc"] .row[data-row="0"] .cell[data-col="5"]')?.textContent?.trim() === d, doubled, { timeout: 600_000, polling: 10 });
        const editMs = Date.now() - e0;
        await page.evaluate(untilLoaded);
        console.log(`  edit: Calc's Double showed it after ${fmt(editMs)}, every cell in view after ${fmt(Date.now() - e0)}`);
        console.log(`  then scrolled across to each other table, its cells after: ${await visit(page, others)}`);
    }
    const memory = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
    const nodes = await page.evaluate(() => document.getElementsByTagName("*").length);
    console.log(`  page: ${nodes} elements${memory !== null ? `, JS heap ${(memory / 1e6).toFixed(0)} MB (the page's; the engine's worker has its own)` : ""}`);
    await browser.close();
}
