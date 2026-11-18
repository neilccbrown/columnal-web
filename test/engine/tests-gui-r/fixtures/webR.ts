// Not a port: sets up webR (WebRSession) for the engine tests that run R in Node.  Installed
// packages are kept in node_modules/.cache, so only the first run downloads them (from
// repo.r-wasm.org, as Java's tests downloaded them from CRAN).
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { WebRSession } from "../../../../src/engine/r-interop/rinterop/WebRSession.js";

export function configureWebR(): void
{
    const root = fileURLToPath(new URL("../../../../node_modules/.cache/columnal-webr-library", import.meta.url));
    mkdirSync(root, { recursive: true });
    WebRSession.configure({ library: { type: "NODEFS", root } });
}
