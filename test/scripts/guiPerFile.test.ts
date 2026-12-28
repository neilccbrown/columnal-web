// scripts/gui-per-file.mjs, run on made-up test files, with a stand-in for Vitest.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { afterEach, describe, expect, test } from "vitest";

// Records each run, and behaves as the file's name says
const FAKE_VITEST = `
import { appendFileSync, readFileSync } from "node:fs";
const file = process.argv.at(-1);
appendFileSync("runs.txt", file + "\\n");
const runs = readFileSync("runs.txt", "utf8").split("\\n").filter(f => f === file).length;
if (file.includes("failing"))
{
    console.log("1 test failed");
    process.exit(1);
}
if (file.includes("neverLoads") || (file.includes("loadsSecond") && runs === 1))
{
    console.error("Failed to import test file\\nTypeError: Importing a module script failed");
    process.exit(1);
}
`;

let dir: string | null = null;
afterEach(() => { if (dir !== null) rmSync(dir, { recursive: true, force: true }); });

function run(files: readonly string[])
{
    dir = mkdtempSync(join(tmpdir(), "columnal-per-file-"));
    const write = (path: string, content: string): void =>
    {
        mkdirSync(dirname(join(dir!, path)), { recursive: true });
        writeFileSync(join(dir!, path), content);
    };
    mkdirSync(join(dir, "scripts"));
    copyFileSync(fileURLToPath(new URL("../../scripts/gui-per-file.mjs", import.meta.url)), join(dir, "scripts/gui-per-file.mjs"));
    write("node_modules/vitest/vitest.mjs", FAKE_VITEST);
    files.forEach(f => write(`test/gui/${f}.test.ts`, ""));
    const result = spawnSync(process.execPath, [join(dir, "scripts/gui-per-file.mjs"), "--browser=webkit"], { cwd: dir, encoding: "utf8" });
    const runs = readFileSync(join(dir, "runs.txt"), "utf8").trim().split("\n").map(f => f.replace(/^test\/gui\/|\.test\.ts$/g, ""));
    return { status: result.status, output: result.stdout, runs };
}

describe("gui-per-file", () =>
{
    test("runs a file which failed to load once more, and passes if it then does", () =>
    {
        const { status, output, runs } = run(["loadsSecond", "passing"]);
        expect(runs).toEqual(["loadsSecond", "loadsSecond", "passing"]);
        expect(status).toBe(0);
        expect(output).toContain("failed to load at first: test/gui/loadsSecond.test.ts");
    });

    test("does not run a failing test again, and tries a file which won't load only twice", () =>
    {
        const { status, runs } = run(["failing", "neverLoads"]);
        expect(runs).toEqual(["failing", "neverLoads", "neverLoads"]);
        expect(status).toBe(1);
    });
});
