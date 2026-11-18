// Golden values for R's as.character of doubles, which RRead needs to read an R "deferred string"
// (the compact form as.character of numbers gives, which saveRDS keeps: the numbers, and the scipen
// option).  Runs R in webR (from node_modules, the R the app runs), and writes
// test/engine/r-interop/golden/r-as-character.txt: each line is the double's bits (hex, big-endian)
// |scipen|as.character.  (R's own as.character differs between builds in its last digit for some
// numbers, as it works in long double; webR's is quad precision.)
// Usage: node scripts/golden/r-as-character.mjs
import { writeFileSync } from "node:fs";
import { WebR } from "webr";

const R = String.raw`
set.seed(20261118)
special <- c(0, -0, 1, -1, 0.1, 0.5, 1/3, 2/3, 0.1 + 0.2, pi, exp(1), 100, 99999, 1e5, 123456, 1e15, 1e16,
             2^53, 2^53 + 2, 2^63, 2^64, 1e22, 1e23, 123456789012, 1234567890123456, 1234567890123455,
             0.0001, 0.001234, 1e-5, 1.5e300, 123456.7, 1e5 + 0.1, -2.5, 1e-300, 5e-324, .Machine$double.xmax,
             .Machine$double.eps, 12345678901234567890, 999999999999999, 9999999999999998, 0.30000000000000004,
             1.5e-99, -1e-99, 1.5e-100, Inf, -Inf, NaN)
random <- c(
    # Across the whole range, with full precision:
    runif(800, -1, 1) * 10^sample(-320:308, 800, replace = TRUE),
    # Whole numbers, around where they stop being shown exactly:
    round(runif(400) * 10^sample(0:22, 400, replace = TRUE)) * sample(c(-1, 1), 400, replace = TRUE),
    # Few significant digits, at every scale (where fixed and scientific are close in width):
    round(runif(400) * 10^sample(1:6, 400, replace = TRUE)) * 10^sample(-12:12, 400, replace = TRUE),
    # 16-digit whole numbers ending in 5 (ties at 15 digits):
    (round(runif(200) * 1e14) * 10 + 5) * sample(c(1, 10, 100), 200, replace = TRUE),
    # Ties at 15 digits between whole and fraction:
    (round(runif(200) * 1e14) + 0.5) / 10^sample(0:14, 200, replace = TRUE))
hex <- function(x) paste(as.character(writeBin(x, raw(), endian = "big")), collapse = "")
lines <- character()
for (scipen in c(0, 5, -5, 20, -9)) {  # (R uses -9 for anything lower)
    options(scipen = scipen)
    xs <- if (scipen == 0) c(special, random) else c(special, random[seq(1, length(random), by = 7)])
    lines <- c(lines, vapply(xs, function(x) paste0(hex(x), "|", scipen, "|", as.character(x)), ""))
}
lines
`;

const webR = new WebR();
await webR.init();
const lines = (await (await webR.evalR(R)).toJs()).values;
const out = new URL("../../test/engine/r-interop/golden/r-as-character.txt", import.meta.url);
writeFileSync(out, lines.join("\n") + "\n");
console.log(lines.length + " lines written to " + out.pathname);
webR.close();
process.exit(0);
