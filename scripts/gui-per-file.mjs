// Runs the GUI tests (vitest.browser.config.ts) one test file at a time, each in a browser of its own:
//   node scripts/gui-per-file.mjs --browser=webkit [--shard=2/2] [more arguments for Vitest]
// WebKit keeps the memory of each test file's frame after the file has finished (measured in Phase 13: about
// 90 MB a file that renders the app, against Chromium, which frees it), so a run of a shard's 40 files
// grew past 5 GB, and on CI's macOS machines the page crashed (or slowed until tests timed out).  A run per
// file starts each with a new browser, for about 3 s more a file.  The files are this shard's share of
// test/gui's (vitest.browser.config.ts's include), in path order, every nth from the shard's index.
// A file which the browser failed to load (CI's WebKit: "Importing a module script failed", so none of its
// tests ran) is run once more; a file with a failing test is not.
import { spawn } from "node:child_process";
import { globSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

let browser = null;
let shard = { index: 1, count: 1 };
const passOn = [];
for (const arg of process.argv.slice(2))
{
    const b = /^--browser(?:\.name)?=(.+)$/.exec(arg);
    const s = /^--shard=(\d+)\/(\d+)$/.exec(arg);
    if (b !== null)
        browser = b[1];
    else if (s !== null)
        shard = { index: Number(s[1]), count: Number(s[2]) };
    else
        passOn.push(arg);
}
if (browser === null || shard.index < 1 || shard.index > shard.count)
{
    console.error("Usage: node scripts/gui-per-file.mjs --browser=<chromium|firefox|webkit> [--shard=<i>/<n>] [Vitest's arguments]");
    process.exit(2);
}

const all = globSync("test/gui/**/*.test.ts", { cwd: root }).map(f => f.split("\\").join("/")).sort();
// (Vitest takes a file argument as a filter, matching any path that contains it: no path may contain another)
for (const f of all)
{
    const clash = all.find(g => g !== f && g.includes(f));
    if (clash !== undefined)
    {
        console.error(`${f} would also run ${clash}`);
        process.exit(2);
    }
}
const files = all.filter((_f, i) => i % shard.count === shard.index - 1);

const vitest = join(root, "node_modules", "vitest", "vitest.mjs");
// Runs Vitest on the file, passing its output on as it comes, and saying whether the file failed to load
function run(file)
{
    const env = process.stdout.isTTY || process.env.CI ? { ...process.env, FORCE_COLOR: "1" } : process.env;
    const child = spawn(process.execPath, [vitest, "run", "--config", "vitest.browser.config.ts", `--browser.name=${browser}`, ...passOn, file], { cwd: root, env, stdio: ["inherit", "pipe", "pipe"] });
    let output = "";
    for (const [from, to] of [[child.stdout, process.stdout], [child.stderr, process.stderr]])
    {
        from.setEncoding("utf8");
        from.on("data", text =>
        {
            output += text;
            to.write(text);
        });
    }
    return new Promise(resolve => child.on("close", (status, signal) =>
        resolve({ status, signal, notLoaded: status !== 0 && output.includes("Failed to import test file") && output.includes("Importing a module script failed") })));
}

const results = [];
const started = Date.now();
for (const [i, file] of files.entries())
{
    console.log(`\n[${i + 1}/${files.length}] ${file} (${browser})`);
    const t = Date.now();
    let result = await run(file);
    const retried = result.notLoaded;
    if (retried)
    {
        console.log(`\n${file} failed to load: running it once more`);
        result = await run(file);
    }
    // (Interrupted: stop)
    if (result.signal !== null)
        process.exit(1);
    results.push({ file, retried, ok: result.status === 0, seconds: Math.round((Date.now() - t) / 1000) });
}

const failed = results.filter(r => !r.ok);
console.log(`\n${files.length} files in ${browser}, shard ${shard.index}/${shard.count}, one browser each: ${files.length - failed.length} passed, ${failed.length} failed, in ${Math.round((Date.now() - started) / 60000)} min`);
for (const r of results.filter(r => r.retried))
    console.log(`  failed to load at first: ${r.file}`);
for (const r of failed)
    console.log(`  failed: ${r.file} (${r.seconds} s)`);
process.exit(failed.length === 0 ? 0 : 1);
