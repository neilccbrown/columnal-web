// A project for measuring performance (Phase 13 step 4): a data table of N rows ("Data": a number id,
// a text group of 100, a decimal value, a date and a boolean), a 100-row table to join it with
// ("Groups"), and a transformation of each common kind on Data: Calculate, Filter, Sort, Aggregate
// (split by group) and Join.  The values are from a fixed seed, so each run measures the same file.
//   node --import tsx --import ./scripts/cli/register-resources.mjs scripts/perf/genProject.ts <rows> <out.clmnl>
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// (A small fixed-seed generator: mulberry32)
function random(seed: number): () => number
{
    return () =>
    {
        seed = (seed + 0x6D2B79F5) | 0;
        let t = seed;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const display = (prefix: string, column: number, row: number): string[] => [
    `${prefix} DISPLAY @BEGIN`,
    `${prefix} POSITION ${column} ${row}`,
    `${prefix} SHOWCOLUMNS ALL`,
    `${prefix} @END DISPLAY`,
];

function transformation(prefix: string, name: string, kind: string, sources: string, detail: readonly string[], column: number): string[]
{
    return [
        `TRANSFORMATION @BEGIN ${prefix}`,
        `${prefix} "${name}"`,
        `${prefix} ${kind}`,
        `${prefix} SOURCE ${sources}`,
        `${prefix} @BEGIN`,
        ...detail.map(d => `${prefix} ${d}`),
        `${prefix} @END`,
        ...display(prefix, column, 1),
        `@END ${prefix} TRANSFORMATION`,
        "",
    ];
}

export function generateProject(rows: number, functions = false): string
{
    const r = random(42);
    const lines: string[] = ["COLUMNAL", "VERSION 3", ""];
    lines.push(
        "DATA @BEGIN DAT",
        'DAT "Data"',
        "DAT FORMAT @BEGIN",
        "DAT @COLUMN Id @TYPE Number @DEFAULT 0",
        'DAT @COLUMN Group @TYPE Text @DEFAULT ""',
        "DAT @COLUMN Value @TYPE Number @DEFAULT 0",
        "DAT @COLUMN When @TYPE Date @DEFAULT 2000-01-01",
        "DAT @COLUMN Flag @TYPE Boolean @DEFAULT false",
        "DAT @END FORMAT",
        "DAT VALUES @BEGIN",
    );
    for (let i = 0; i < rows; i++)
    {
        const value = (Math.floor(r() * 2_000_000) - 1_000_000) / 1000;
        const day = new Date(Date.UTC(1990, 0, 1) + Math.floor(r() * 12_000) * 86_400_000).toISOString().substring(0, 10);
        lines.push(`DAT   ${i} , "G${Math.floor(r() * 100)}" , ${value} , ${day} , ${r() < 0.5 ? "true" : "false"}`);
    }
    lines.push("DAT @END VALUES", ...display("DAT", 1, 1), "@END DAT DATA", "");
    lines.push(
        "DATA @BEGIN GRP",
        'GRP "Groups"',
        "GRP FORMAT @BEGIN",
        'GRP @COLUMN Group @TYPE Text @DEFAULT ""',
        'GRP @COLUMN Region @TYPE Text @DEFAULT ""',
        "GRP @END FORMAT",
        "GRP VALUES @BEGIN",
    );
    for (let g = 0; g < 100; g++)
        lines.push(`GRP   "G${g}" , "Region ${g % 7}"`);
    lines.push("GRP @END VALUES", ...display("GRP", 8, 1), "@END GRP DATA", "");
    lines.push(
        ...transformation("CAL", "Calc", "calculate", '"Data"', [
            'CALCULATE "Double" @EXPRESSION column\\\\Value * 2',
            'CALCULATE "Positive" @EXPRESSION column\\\\Value > 0',
        ], 12),
        ...transformation("FIL", "Filtered", "filter", '"Data"', ["KEEPIF column\\\\Value > 0"], 21),
        ...transformation("SRT", "Sorted", "sort", '"Data"', ['ASCENDING "Group"', 'DESCENDING "Value"'], 28),
        ...transformation("AGG", "Totals", "aggregate", '"Data"', [
            'SUMMARY "Total" @EXPRESSION @call function\\\\number\\sum(column\\\\Value)',
            'SUMMARY "Count" @EXPRESSION @call function\\\\list\\list length(column\\\\Value)',
            'SPLIT "Group"',
        ], 35),
        ...transformation("JON", "Joined", "join", '"Data" "Groups"', ["INNERJOIN", '"Group" EQUALS "Group"'], 40),
    );
    if (functions)
    {
        lines.push(...transformation("FUN", "Functions", "calculate", '"Data"', [
            'CALCULATE "Rounded" @EXPRESSION @call function\\\\number\\round(column\\\\Value)',
            'CALCULATE "Abs" @EXPRESSION @call function\\\\number\\abs(column\\\\Value)',
            'CALCULATE "Length" @EXPRESSION @call function\\\\text\\text length(column\\\\Group)',
            'CALCULATE "Days" @EXPRESSION @call function\\\\datetime\\days between(column\\\\When, column\\\\When)',
            'CALCULATE "Sign" @EXPRESSION @if column\\\\Flag @then 1 @else 0 - 1 @endif',
        ], 48));
    }
    return lines.join("\n") + "\n";
}

// (Only when run itself: engine.ts imports it, and is bundled with it)
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href && /genProject\.ts$/.test(process.argv[1] ?? ""))
{
    const [rows, out, option] = process.argv.slice(2);
    if (rows === undefined || out === undefined)
    {
        console.error("Usage: genProject.ts <rows> <out.clmnl>");
        process.exit(2);
    }
    writeFileSync(out, generateProject(Number(rows), option === "--functions"));
}
