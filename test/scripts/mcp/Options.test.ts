// The MCP server's settings (scripts/mcp/options.ts).
import { expect, test } from "vitest";
import { settings } from "../../../scripts/mcp/options.js";

test("Shares data and saves to a copy unless told otherwise", () =>
{
    expect(settings([], {})).toEqual({ allowData: true, overwrite: false, appUrl: undefined, file: undefined, checkUpdates: true });
});

test("Takes flags", () =>
{
    expect(settings(["--overwrite", "--no-data", "--app-url=http://a/", "x.clmnl"], {}))
        .toEqual({ allowData: false, overwrite: true, appUrl: "http://a/", file: "x.clmnl", checkUpdates: true });
    expect(settings(["--no-update-check"], {})).toMatchObject({ checkUpdates: false });
    expect(settings([], { COLUMNAL_CHECK_UPDATES: "false" })).toMatchObject({ checkUpdates: false });
    expect(settings(["--what"], {})).toBeNull();
    expect(settings(["a.clmnl", "b.clmnl"], {})).toBeNull();
});

test("Takes the extension's variables, carefully", () =>
{
    expect(settings([], { COLUMNAL_SHARE_DATA: "true", COLUMNAL_OVERWRITE: "true" })).toMatchObject({ allowData: true, overwrite: true });
    expect(settings([], { COLUMNAL_SHARE_DATA: "false", COLUMNAL_OVERWRITE: "false" })).toMatchObject({ allowData: false, overwrite: false });
    // (Not substituted)
    expect(settings([], { COLUMNAL_SHARE_DATA: "${user_config.share_data}", COLUMNAL_OVERWRITE: "${user_config.overwrite}" }))
        .toMatchObject({ allowData: false, overwrite: false });
});
