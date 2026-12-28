// Writes resources/examples/sunspots.clmnl, the "Sunspot cycles" example project, from NOAA SWPC's
// observed solar cycle indices (a US government work, so public domain):
//
//   curl -o obs.json https://services.swpc.noaa.gov/json/solar-cycle/observed-solar-cycle-indices.json
//   node scripts/examples/gen-sunspots.mjs obs.json
//
// The monthly mean sunspot number ("ssn") of every complete year is kept, as Year, Month and Sunspots.
// Tables are laid out left to right in the order of the chain, one blank column between them.
// The solar cycles' start years are the cycles' minima as listed by NOAA and SIDC (typed here).
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const CYCLE_STARTS = [1755, 1766, 1775, 1784, 1798, 1810, 1823, 1833, 1843, 1855, 1867, 1878, 1889,
    1902, 1913, 1923, 1933, 1944, 1954, 1964, 1976, 1986, 1996, 2008, 2019];

const input = process.argv[2];
if (input === undefined)
{
    console.error("Usage: node scripts/examples/gen-sunspots.mjs obs.json");
    process.exit(2);
}
const rows = JSON.parse(readFileSync(input, "utf8")).map(r => ({ year: Number(r["time-tag"].slice(0, 4)), month: Number(r["time-tag"].slice(5)), ssn: r.ssn }));
const complete = new Set([...new Set(rows.map(r => r.year))].filter(y => rows.filter(r => r.year === y).length === 12));
const kept = rows.filter(r => complete.has(r.year));
if (kept.some(r => r.ssn < 0))
    throw new Error("Missing values (-1) in the data");

const lines = [];
const add = (prefix, ...ls) => ls.forEach(l => lines.push(prefix + " " + l));
lines.push("COLUMNAL", "VERSION 2", "");
lines.push("DATA @BEGIN SSS");
add("SSS", "Sunspots",
    "FORMAT @BEGIN",
    "@COLUMN Year @TYPE Number @DEFAULT 0",
    "@COLUMN Month @TYPE Number @DEFAULT 0",
    "@COLUMN Sunspots @TYPE Number @DEFAULT 0",
    "@END FORMAT",
    "VALUES @BEGIN",
    ...kept.map(r => `${r.year}, ${r.month}, ${r.ssn}`),
    "@END VALUES",
    "DISPLAY @BEGIN", "POSITION 1 1", "SHOWCOLUMNS ALL", "@END DISPLAY");
lines.push("@END SSS DATA", "");
lines.push("DATA @BEGIN CCC");
add("CCC", "Cycles",
    "FORMAT @BEGIN",
    "@COLUMN Number @TYPE Number @DEFAULT 0",
    "@COLUMN Start @TYPE Number @DEFAULT 0",
    "@END FORMAT",
    "VALUES @BEGIN",
    ...CYCLE_STARTS.map((y, i) => `${i + 1}, ${y}`),
    "@END VALUES",
    "DISPLAY @BEGIN", "POSITION 5 1", "SHOWCOLUMNS ALL", "@END DISPLAY");
lines.push("@END CCC DATA", "");

function transformation(prefix, name, kind, source, body, row, col)
{
    lines.push(`TRANSFORMATION @BEGIN ${prefix}`);
    add(prefix, name, kind, `SOURCE ${source}`, "@BEGIN", ...body, "@END",
        "DISPLAY @BEGIN", `POSITION ${col} ${row}`, "SHOWCOLUMNS ALL", "@END DISPLAY");
    lines.push(`@END ${prefix} TRANSFORMATION`, "");
}

transformation("YYY", "Yearly", "aggregate", "Sunspots", [
    "SUMMARY Mean @EXPRESSION @call @function round decimal(@call @function sum(Sunspots) / group count, 1)",
    "SPLIT Year"], 1, 8);
transformation("NNN", "Numbered", "calculate", "Yearly", [
    "CALCULATE Cycle @EXPRESSION @call @function count where(@entire Cycles\\Start, ? <= Year)"], 1, 11);
transformation("FFF", "InCycle", "filter", "Numbered", [
    "KEEPIF Cycle > 0"], 1, 15);
lines.push("TRANSFORMATION @BEGIN JJJ");
add("JJJ", "Joined", "join", "SOURCE InCycle Cycles", "@BEGIN",
    "INNERJOIN", '"Cycle" EQUALS "Number"', "@END",
    "DISPLAY @BEGIN", "POSITION 19 1", "SHOWCOLUMNS ALL", "@END DISPLAY");
lines.push("@END JJJ TRANSFORMATION", "");
transformation("PPP", "ByCycle", "aggregate", "Joined", [
    "SUMMARY Peak @EXPRESSION @call @function maximum(Mean)",
    "SUMMARY Years @EXPRESSION group count",
    "SPLIT Cycle"], 1, 25);
transformation("RRR", "Ranked", "sort", "ByCycle", [
    "DESCENDING Peak"], 1, 29);
transformation("KKK", "\"Years in cycle\"", "check", "Joined", [
    "CHECK ALLROWS @EXPRESSION Year >= Start"], 1, 33);

writeFileSync(fileURLToPath(new URL("../../resources/examples/sunspots.clmnl", import.meta.url)), lines.join("\n") + "\n");
console.log(`Wrote ${kept.length} months of ${complete.size} years`);
