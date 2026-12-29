# Projects and windows

Java: `app/.../InitialWindow.java`, `MainWindow.java`, `View.java` (saving, undo, column widths, the title),
`SaveMenuItem.java`, `UndoManager.java`, `utility/.../Utility.java` (`getNewAutoSaveFile`, `usedFile`,
`readRecentFilesList`), `dialogs-non-expression/.../AboutDialog.java`. Styles: `initial.scss`,
`mainview.scss` (`.banner-message`), `general.scss` (`.menu-bar`). Tests: `TestInitialWindow`,
`TestBlankMainWindow` (`testStartState`, `testNewClick`, `testCloseMenu`; the rest make tables). Web:
`src/gui/App.vue`, `src/gui/windows/`, `src/gui/project/` (`ProjectStore`, `ProjectSession`,
`projectLock`, `appContext`), `src/gui-logic/app/gui/UndoManager.ts`, `src/gui/components/menus/MenuBar.vue`,
`src/gui/components/dialogs/AboutDialog.vue` and `AlertHost.vue`. Tests: `test/gui/windows/`,
`test/gui-logic/app/UndoManager.test.ts`.

## Storage

Decided with the project owner (Phase 9): Java kept projects in files, each window saving its own; here
they are kept in the browser's storage (IndexedDB), each with a name, its saved content (the same text as
Java's file), when it was saved, and when it was last opened. Files come in by upload and go out by
download. Saving to real files isn't planned.

## Windows and tabs

Decided with the project owner (Phase 9): Java opened each project in a window of its own; here a browser
tab shows the initial window or one project. The project's id is in the URL (`#project=<id>`), so
reloading the tab opens it again.
- From the initial window, New and Open show the project in the same tab (Java: the initial window hides,
  and a main window shows).
- From a project's window, New and Open open the project in another tab (Java: another window).
- Close shows the initial window in the tab (Java: the window closes).
- A tab that has a project open holds it (a Web Lock) until it closes it; a project already open in
  another tab opens for reading only, with a red banner: "This project is open in another tab, so it is
  open here for reading only. Changes will not be saved."
- Java's Exit (Ctrl/Cmd+Q) is left out: closing the tab does it (as decided in Phase 7).

## Initial window

- The menu bar: Project (New project, Open project..., Open recent ▸), Help (Book, About).
- The title and logo images on white, a grey line below; "New project" (heading) with a "Create new"
  button and "After making a new project, you can import existing data (CSV files, etc)"; "Open existing
  project" (heading) with "Open existing..." and "Recent projects" (subheading) over a list of the recent
  projects (200 px high). Double-clicking a recent project, or Enter or Space on the selected one, opens
  it. The page's title is "Columnal".
- New: a new project named "Untitled-N", for the lowest N not in use (Java: `getNewAutoSaveFile`), empty.

## Project window

- The menu bar:
  - Project: New project... (Alt+Shift+N), Open project... (Ctrl/Cmd+O), Open recent ▸, Save (saved Ns
    ago) or "Saving" while a change is being saved (it saves now), Save as... (Ctrl/Cmd+Alt+S), Download,
    Close project (Alt+Shift+W).
  - Edit: Undo (Ctrl/Cmd+Z).
  - View: Goto row... (`tables.md`), then Types... and Units... (`types-and-units.md`), Task Manager...
    (Alt+Shift+Esc), then "Close left pane" and "All check results" (radio items: the checks pane,
    `transformations.md`).
  - Help: Book, About.
  - Java's Edit ▸ Settings is dropped (see Web differences). (Java's Find is commented out.)
- The Task Manager (Java: `TaskManagerWindow`; web: `src/gui/windows/TaskManagerWindow.vue`, the engine's
  `tasks`): not modal, a list of the engine's tasks, running then waiting, with columns "Task Name" and
  "Priority" ("SAVE", "LOAD_FROM_DISK" or "FETCH"; "No content in table" when there are none; while R
  runs, "Running R for <table>" at FETCH for each R transformation waiting for it, where Java listed the
  task that was running R), refreshed
  every 3 seconds while it shows; OK closes it. Test: `test/gui/windows/TaskManager.test.ts`.
  - The menus have the class `id-menu-…` (Java: their id); their items too (Java: `GUI.makeId`). Menus show
    no mnemonics (the browser keeps Alt and a letter); they can be used by keyboard once one is open.
    Items' shortcuts work anywhere in the page, unless the focused control takes the key (the cell and
    lex editors take every key, as in Java) or a dialog is open (Java's dialogs were windows of their own).
- The page's title is the project's name (Java: the file's name and directory).
- While loading, a beige banner at the top: "Loading...". If the project can't be loaded, an alert ("Error
  loading <name>": `Error loading file "<name>": <error>`) and a red banner: "This file is open for reading
  only, due to a loading error. Changes will not be saved."
- A project that no longer exists (deleted, in another tab): an alert, and the initial window.
- Closing a project (or the tab) while a change is being saved shows no error for the save the engine
  didn't finish.

## Saving

- After loading, writing is enabled: an empty project is saved at once; otherwise the content loaded is
  kept for undo (Java: `enableWriting`).
- Each change is saved straight away (Java: `View.modified`, and its table listener): editing or deleting
  cells, moving a table, adding or removing a table or comment, changing a comment's text or size (Java
  didn't save those: see `comments.md`). Changing a column's width is saved after 5
  seconds without another change of width. The file includes the customised column widths
  (`COLUMNWIDTH <column> <width>` in its display section), which loading sets again.
- Before each save after a change, the previous save is kept for undo: up to 20, one of any run of the
  same content (Java: `UndoManager`, which copied the file; here the content is kept in memory, so, as in
  Java, it lasts while the project is open).
- Undo goes back to the save before the last (skipping any the same as the current one), loading it and
  saving it. With nothing to undo, nothing happens. (Java bug, fixed: with nothing to undo, Java left writing
  off, so nothing more was saved.) Undo does nothing while the project is read-only (Java's would make a
  project read-only after a loading error writable).
  If the earlier save can't be loaded, it is saved as a new project, "emergency<time>", and an alert says
  so (Java: a file in the home directory, or else the clipboard).

## Open dialog

- The stored projects, the most recently saved first, with when each was saved; one is chosen by
  double-clicking it, or selecting it (click, or Up and Down) and OK. Opening a project puts it at the top
  of the recent list (Java: `usedFile`); recent holds the 12 last opened, not new ones (as in Java).
- "Upload a file..." makes a stored project of a file (named after it, without `.clmnl`) and opens it.
- Delete removes the selected project, after a confirmation ("Delete the project "<name>"? This can't be
  undone."); not a project open in a tab.

## Save as and Download

- Save as asks for a name (the current one, selected), then saves the project as a new project of that
  name, which is then the one open (in the URL, the title, and at the top of the recent list); later
  changes go to it (Java: `setDiskFileAndSave`).
- Download downloads the project as `<name>.clmnl` (Java: "Save a copy...", saving to a chosen file, keeping this one
  open).

## About

- The title and logo images, then (read-only) "Version: <version>" and "Browser: <user agent>" (Java: the
  operating system and the app's directory), and Close.

## Web differences

- Installable, and working offline once loaded (Phase 13 step 7): a web app manifest and a service worker
  (`src/sw/sw.ts`) caching the app's files; webR's once R has run. When a new version has been
  downloaded, a banner (bottom right, "A new version of Columnal is available." and Reload) offers to
  reload into it; until then the tab carries on with the old one. Making, uploading or opening a new
  project asks the browser to keep the app's storage (`navigator.storage.persist`; Firefox asks the
  user).
- Help ▸ Book (not in Java, whose book was on its website) opens the book in a new tab, at
  `<base>book/`: a page of its own, built from `book/asciidoc` (Java's `book/src/main/asciidoc`, with the
  tutorials' video scripts as the chapters "Columnal in a minute" and "Columnal's three key features") by
  Asciidoctor.js (`scripts/book.ts`), in the app's fonts, with a table of contents.
- Edit ▸ Settings is dropped (decided in Phase 12; Java: `EditSettingsDialog`, `View.editSettings`). Its
  two settings, "R executable" and "R libraries" ("Per-user directory (recommended)"), mean nothing with webR, which
  is R in the browser, installing packages into its own library (kept in IndexedDB). Java re-ran the
  R transformations after a change; nothing here does.
- Java's hashes of saved files are dropped (decided in Phase 12; Java: `View.recordFileHash` on saving,
  `View.checkHashMatch` on opening). Java opened a file whose hash it hadn't recorded (one not saved by
  Columnal on that computer) with all its R banned, each R transformation showing "R expression in
  untrusted file; click the circular arrow above to run" until Re-evaluate unbanned it. webR runs in the
  browser's sandbox, so R is never banned.
- Not done: the upgrade banner (Java checked for a newer version).

## Browsers

Chrome, Firefox and Safari are supported (decided in Phase 13). What differs between them on purpose:
- Copying: Chromium puts Columnal's own content on the clipboard as a "web " custom format, so that pasting
  (in any tab) keeps the values' types. Firefox and Safari have no custom formats, so the page keeps that
  content itself (in localStorage, shared by its tabs), with the text it put on the clipboard, and uses it
  when that same text is pasted; text from elsewhere is pasted as text, as in Chromium
  (`src/gui/clipboard.ts`). Safari only lets a page write to the clipboard during a click or key press,
  so the grid's copies (Ctrl/Cmd+C, a cell's Copy and Cut, a table's Copy values) begin the write then,
  and the engine's content fills it in when it comes (`writeClipboardLater`; Java wrote once it had the
  content, which Safari refused on a slow machine).
- Pasting: Firefox and Safari ask the user (a "Paste" button by the pointer) before a page reads the
  clipboard, unless the content came from the page (to check by hand in Phase 13 step 8; the tests turn
  Firefox's prompt off).
- Tab: Safari's moves only between text fields, unless its "Press Tab to highlight each item" setting is
  on; Option+Tab reaches every control. The app follows the setting.
- F11 (Java's copy, which the grid still takes in Chromium) is the browser's full screen in Firefox; Ctrl/Cmd+C
  copies in each.
