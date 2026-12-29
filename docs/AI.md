# Using Columnal from an AI app

`columnal-mcp` is a local [MCP](https://modelcontextprotocol.io/) server: it lets an AI app, running
on your own AI subscription, open a `.clmnl` file and add to it with Columnal's transformations.

## Setting it up

### Claude Desktop extension

```sh
npm install
npm run mcp:pack         # makes dist-mcp/columnal.mcpb
```

Double-click `columnal.mcpb` (or drag it onto Claude Desktop) and choose Install.  Claude Desktop
runs it with its own copy of Node, so nothing else is needed.  Its settings are whether Claude may
read table values, and whether to save over the file opened.  To update, pack it again and install
over the old one.

Released versions are on [GitHub](https://github.com/neilccbrown/columnal-web/releases): download
`columnal.mcpb` from the latest one.

### Releasing a new version

The version is the one in `package.json`.  Raise it (`npm version patch --no-git-tag-version`) and
push to `main`: once all of CI passes, it releases the extension as `extension-v<version>`, then
publishes the site, whose `extension.json` says it is the latest.  Without a new version, nothing is
released, and nobody is told to update.

An installed extension asks the site for that file, at most once a day, and says if there is a newer
version, in its view and to the AI.  Its setting (or `--no-update-check`) turns this off.  Nothing is
sent but the request.

If you set the server up by hand before (below), remove that, or Claude will have
two copies of each tool.

### Other AI apps, or by hand

Build it (it is then one file which needs only Node 24 or later):

```sh
npm install
npm run mcp:build        # makes dist-mcp/columnal-mcp.mjs
```

Claude Desktop: in Settings ▸ Developer ▸ Edit Config, add this, then restart it:

```json
{
  "mcpServers": {
    "columnal": { "command": "node", "args": ["/full/path/to/columnal-mcp.mjs"] }
  }
}
```

Claude Code: `claude mcp add columnal -- node /full/path/to/columnal-mcp.mjs`

Then ask it, for example, "Open /Users/me/sales.clmnl and summarise revenue by region. Show me the
project."

## What happens to your file and data

- Changes are saved to a copy, `<name>-ai.clmnl`, after each one.  `--overwrite` saves over the file
  itself instead (unless some of it failed to load).
- `--no-data` stops the AI reading table values through these tools.  It still sees table and column
  names, types, expressions and error messages (which can quote values).  An AI app which can read
  your files can read the project file whatever this says.
- R transformations are never run.
- The server can open any `.clmnl` file the AI names, and create new ones.

To move a project from the web app to this, use Save a Copy there to download it.  To go the other
way, use the view's "Open in Columnal" (below), or Upload a file.

## Seeing the project

In an app which supports [MCP Apps](https://modelcontextprotocol.io/extensions/apps/overview), the
AI can show a read-only view of the tables, how each is made, and their rows, which keeps itself up
to date.  Its rows go to the view, not to the AI.  Claude Code in a terminal can't show it.

"Open in Columnal" in the view opens the project in the web app, as a copy kept by the browser:
changes made there don't come back to the file.  The server writes a temporary page and opens it,
which forwards to the app with the whole project after the `#` of the link, which isn't sent to the
web server (but may stay in the browser's history).  A project too big for a link (about 2MB
compressed) has to be uploaded by hand; the view gives the file's path.  A project with R code is
only opened if you agree.  By default the app is at `https://web.columnal.xyz/`;
`--app-url=URL` uses another.

## Code

- `src/ai/`: the tools, over the same engine requests as the GUI.
- `scripts/mcp/`: the server, its view (`view/`) and its build.
