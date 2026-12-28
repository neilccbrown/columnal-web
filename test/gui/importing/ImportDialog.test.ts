// The import dialog and how importing starts (docs/gui-spec/importing.md): Import File (a text file, an
// HTML file's table picked, an Excel file, an R file's tables picked, or a file whose importer is
// picked), Import URL, and pasting text into an empty cell; the dialog's choices, area and preview.
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { RectangleBounds } from "../../../src/gui-logic/stf/gui/grid/RectangleBounds.js";
import { clickOnItemInBounds } from "../base/clickTableLocation.js";
import { selectGivenComboBoxItem } from "../base/comboUtil.js";
import { keyboardMoveTo } from "../base/scrollTo.js";
import { sleep } from "../base/util.js";
import { setClipboardText } from "../base/clipboard.js";
import type { RenderedApp } from "../fixtures/app.js";
import { closeStarted, start } from "../transformations/fixtures.js";
import { cells, description, dialogShowing, drag, importFile, newTables, ok, PEOPLE, ROW, tableValues, TARGET, texts, WIDTH } from "./fixtures.js";
import { settled } from "../base/settled.js";

afterEach(closeStarted);


describe("Importing a text file", () =>
{
    test("the dialog: its choices, the original with its area outlined, and a preview level with it; OK imports it at the cell", async () =>
    {
        const a = await start();
        await importFile(a, "people.csv", PEOPLE);
        await vi.waitUntil(() => description() !== "" && cells(".import-dest-grid").length === 3, { timeout: 5000 });
        expect(texts(".import-choice-label")).toEqual(["Encoding", "Column separator", "Column quote"]);
        expect(texts(".import-choice-combo")).toEqual(["UTF-8", ",", "None"]);
        expect(texts(".import-src-grid .import-column-name")).toEqual(["Col 1", "Col 2"]);
        expect(cells(".import-src-grid")).toEqual([["Name", "Age"], ["Alice", "30"], ["Bob", "41"], ["Carol", "25"]]);
        // (The first row is the column names, so the area is below it)
        expect(description()).toBe("Rows ↕ 2-4 of 4.  Columns ↔ 1-2 of 2.");
        expect(texts(".import-dest-grid .import-column-name")).toEqual(["Name", "Age"]);
        expect(texts(".import-dest-grid .import-column-type")).toEqual(["Text", "Number"]);
        expect(cells(".import-dest-grid")).toEqual([["Alice", "30"], ["Bob", "41"], ["Carol", "25"]]);
        // The preview's rows are level with the area's:
        const area = document.querySelector(".prospective-import-rectangle")!.getBoundingClientRect();
        const firstPreviewRow = document.querySelector(".import-dest-grid .import-data-cell")!.getBoundingClientRect();
        expect(Math.abs(area.top - firstPreviewRow.top)).toBeLessThan(2);
        await ok();
        await vi.waitUntil(() => newTables(a).length === 1, { timeout: 5000 });
        expect(newTables(a)).toEqual(["people"]);
        expect(tableValues(a, "people")).toEqual([["\"Alice\"", "30"], ["\"Bob\"", "41"], ["\"Carol\"", "25"]]);
        await vi.waitUntil(() => a.mainWindow()!.grid()!.displays().find(d => d.info.id === "people")?.getPosition().equals(TARGET) === true, { timeout: 5000 });
    });

    test("the preview marks a Text column's empty text and outer spaces", async () =>
    {
        const a = await start();
        await importFile(a, "marks.csv", "Name,Age\nBob,41\n  Alice ,30\n,25\n");
        await vi.waitUntil(() => cells(".import-dest-grid").length === 3, { timeout: 5000 });
        const preview = (selector: string): (string | null)[] => [...document.querySelectorAll(`.import-dest-grid ${selector}`)].map(e => e.textContent);
        expect(preview(".stf-text-space")).toEqual(["  ", " "]);
        expect(preview(".stf-text-empty")).toEqual([""]);
    });

    test("Cancel imports nothing; Enter and Escape don't close it", async () =>
    {
        const a = await start();
        await importFile(a, "people.csv", PEOPLE);
        await vi.waitUntil(() => cells(".import-dest-grid").length === 3, { timeout: 5000 });
        // (With nothing focused: Enter on a combo box opens it)
        (document.activeElement as HTMLElement | null)?.blur();
        await userEvent.keyboard("{Escape}");
        await userEvent.keyboard("{Enter}");
        await settled();
        expect(dialogShowing()).toBe(true);
        await userEvent.click(document.querySelector(".guess-format-content")!.closest("[role=dialog]")!.querySelector(".cancel-button")!);
        await vi.waitUntil(() => !dialogShowing());
        await settled();
        expect(newTables(a)).toEqual([]);
    });

    test("a choice changed reloads the original: another separator, or one typed as Other... (an error, until it is one character)", async () =>
    {
        const a = await start();
        await importFile(a, "people.csv", PEOPLE);
        await vi.waitUntil(() => cells(".import-dest-grid").length === 3, { timeout: 5000 });
        const separator = page.getByRole("combobox", { name: "Column separator" });
        await selectGivenComboBoxItem(separator, "Space");
        await vi.waitUntil(() => texts(".import-src-grid .import-column-name").length === 1, { timeout: 5000 });
        // (A different number of columns, so the area guessed for it: no row of names now)
        expect(description()).toBe("Rows ↕ 1-4 of 4.  Columns ↔ 1-1 of 1.");
        await selectGivenComboBoxItem(separator, "Other...");
        const other = await vi.waitUntil(() => document.querySelector<HTMLInputElement>(".import-choice-other"));
        await userEvent.type(other, "ab");
        await vi.waitUntil(() => document.querySelector(".import-choice .error-label") !== null);
        // (No separator then: one column)
        await vi.waitUntil(() => texts(".import-src-grid .import-column-name").length === 1, { timeout: 5000 });
        await userEvent.clear(other);
        await userEvent.type(other, ",");
        await vi.waitUntil(() => texts(".import-src-grid .import-column-name").length === 2 && cells(".import-dest-grid").length === 3, { timeout: 5000 });
        expect(document.querySelector(".import-choice .error-label")).toBeNull();
        expect(newTables(a)).toEqual([]);
    });
});


describe("The area of the original", () =>
{
    test("its edge dragged leaves out more (the cursor shows which edge); the preview follows", async () =>
    {
        await start().then(a => importFile(a, "people.csv", PEOPLE));
        await vi.waitUntil(() => cells(".import-dest-grid").length === 3, { timeout: 5000 });
        // The area's top edge is at row 3 (below the names):
        const pane = document.querySelector<HTMLElement>(".import-mouse-pane")!;
        const box = pane.getBoundingClientRect();
        pane.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: box.left + 1.5 * WIDTH, clientY: box.top + 3 * ROW }));
        await vi.waitUntil(() => pane.style.cursor === "n-resize");
        await drag({ x: 1.5 * WIDTH, y: 3 * ROW }, { x: 1.5 * WIDTH, y: 4 * ROW + 3 });
        expect(description()).toBe("Rows ↕ 3-4 of 4.  Columns ↔ 1-2 of 2.");
        await vi.waitUntil(() => cells(".import-dest-grid").length === 2, { timeout: 5000 });
        // The right edge, in a column:
        await drag({ x: 3 * WIDTH, y: 4.5 * ROW }, { x: 2 * WIDTH + 10, y: 4.5 * ROW });
        expect(description()).toBe("Rows ↕ 3-4 of 4.  Columns ↔ 1-1 of 2.");
        await vi.waitUntil(() => cells(".import-dest-grid")[0]?.length === 1, { timeout: 5000 });
    });

    test("dragged elsewhere, a new area from where the mouse was pressed", async () =>
    {
        await start().then(a => importFile(a, "people.csv", PEOPLE));
        await vi.waitUntil(() => cells(".import-dest-grid").length === 3, { timeout: 5000 });
        // From the top left of Bob's age to the top left of Carol's (Java: the cell whose top left corner
        // is nearest the mouse):
        await drag({ x: 2 * WIDTH + 5, y: 4 * ROW + 5 }, { x: 2 * WIDTH + 10, y: 5 * ROW + 5 });
        expect(description()).toBe("Rows ↕ 3-4 of 4.  Columns ↔ 2-2 of 2.");
        await vi.waitUntil(() => cells(".import-dest-grid").length === 2 && cells(".import-dest-grid")[0]?.length === 1, { timeout: 5000 });
    });

    test("Undo area goes back to the area before, and Reset area to the one guessed, each remaking the preview", async () =>
    {
        await start().then(a => importFile(a, "people.csv", PEOPLE));
        await vi.waitUntil(() => cells(".import-dest-grid").length === 3, { timeout: 5000 });
        await drag({ x: 1.5 * WIDTH, y: 3 * ROW }, { x: 1.5 * WIDTH, y: 4 * ROW + 3 });
        await vi.waitUntil(() => cells(".import-dest-grid").length === 2, { timeout: 5000 });
        await userEvent.click(document.querySelector(".id-undo-import-selection-change")!);
        expect(description()).toBe("Rows \u2195 2-4 of 4.  Columns \u2194 1-2 of 2.");
        await vi.waitUntil(() => cells(".import-dest-grid").length === 3, { timeout: 5000 });
        await drag({ x: 1.5 * WIDTH, y: 3 * ROW }, { x: 1.5 * WIDTH, y: 5 * ROW + 3 });
        expect(description()).toBe("Rows \u2195 4-4 of 4.  Columns \u2194 1-2 of 2.");
        await vi.waitUntil(() => cells(".import-dest-grid").length === 1, { timeout: 5000 });
        await userEvent.click(document.querySelector(".id-reset-import-selection")!);
        expect(description()).toBe("Rows \u2195 2-4 of 4.  Columns \u2194 1-2 of 2.");
        await vi.waitUntil(() => cells(".import-dest-grid").length === 3, { timeout: 5000 });
    });
});

describe("Importing other files", () =>
{
    test("HTML: its tables that can be imported are outlined to pick from; the one clicked goes to the dialog, with its check box", async () =>
    {
        const a = await start();
        const html = "<html><body><p>Two tables</p><table><tr><th>A</th></tr><tr><td>1</td></tr></table>"
            + "<table><tr><th>Animal</th><th>Legs</th></tr><tr><td> Cat </td><td>4</td></tr><tr><td>Bird</td><td>2</td></tr></table></body></html>";
        await importFile(a, "zoo.html", html);
        const frame = await vi.waitUntil(() => document.querySelector<HTMLIFrameElement>(".pick-html-table-frame"), { timeout: 5000 });
        expect(document.querySelector(".pick-html-table-instruction")?.textContent.trim()).toBe("Click any red-bordered table to import it");
        const links = await vi.waitUntil(() =>
        {
            const found = [...frame.contentDocument?.querySelectorAll<HTMLElement>("a.gui_import") ?? []];
            return found.length === 2 ? found : null;
        }, { timeout: 5000 });
        // (Outlined in red)
        const overlay = links[1]!.querySelector(".overlay")!;
        expect(frame.contentWindow!.getComputedStyle(overlay).borderTopColor).toBe("rgb(255, 0, 0)");
        // (Clicked where it shows: the layer over the frame takes the pointer)
        const cell = links[1]!.querySelector("td")!.getBoundingClientRect();
        const frameBox = frame.getBoundingClientRect();
        const layer = document.querySelector<HTMLElement>(".pick-html-table-layer")!;
        const layerBox = layer.getBoundingClientRect();
        await userEvent.click(layer, { position: { x: frameBox.left + cell.left + 5 - layerBox.left, y: frameBox.top + cell.top + 5 - layerBox.top } });
        await vi.waitUntil(() => cells(".import-dest-grid").length === 2, { timeout: 5000 });
        expect(document.querySelector(".pick-html-table-frame")).toBeNull();
        expect(texts(".import-choice-label")).toEqual(["Remove leading/trailing spaces from values"]);
        expect(document.querySelector<HTMLInputElement>(".import-choice .check-box")!.checked).toBe(true);
        expect(texts(".import-dest-grid .import-column-name")).toEqual(["Animal", "Legs"]);
        expect(cells(".import-dest-grid")).toEqual([["Cat", "4"], ["Bird", "2"]]);
        // Without trimming, Cat has its spaces:
        await userEvent.click(document.querySelector(".import-choice .check-box")!);
        // (Not cells(), which trims: a Text cell shows its spaces)
        await vi.waitUntil(() => document.querySelector(".import-dest-grid .import-data-cell")?.textContent === " Cat ", { timeout: 5000 });
        await ok();
        await vi.waitUntil(() => newTables(a).length === 1, { timeout: 5000 });
        expect(tableValues(a, newTables(a)[0]!)).toEqual([["\" Cat \"", "4"], ["\"Bird\"", "2"]]);
    });

    test("HTML: a table with tables inside it can be picked only when they aren't excluded", async () =>
    {
        const a = await start();
        const html = "<table><tr><th>Outer</th><th>Inner</th></tr><tr><td>1</td><td>"
            + "<table><tr><th>B</th></tr><tr><td>2</td></tr></table></td></tr></table>";
        await importFile(a, "nested.html", html);
        const frame = await vi.waitUntil(() => document.querySelector<HTMLIFrameElement>(".pick-html-table-frame"), { timeout: 5000 });
        const links = (count: number) => vi.waitUntil(() =>
        {
            const found = [...frame.contentDocument?.querySelectorAll<HTMLElement>(".gui_import") ?? []];
            return found.length === count ? found : null;
        }, { timeout: 5000 });
        await links(1);
        const exclude = document.querySelector<HTMLInputElement>(".pick-html-table-exclude input")!;
        expect(exclude.checked).toBe(true);
        await userEvent.click(exclude);
        const [outer] = await links(2);
        // Ticking it again leaves the outer table out again, and unticking brings it back:
        await userEvent.click(exclude);
        await links(1);
        await userEvent.click(exclude);
        await links(2);
        const shown = (await links(2))[0]!;
        expect(shown.querySelector("table td")!.textContent).toBe(outer!.querySelector("table td")!.textContent);
        // Clicked on the outer table's own cell:
        const cell = shown.querySelector("td")!.getBoundingClientRect();
        const frameBox = frame.getBoundingClientRect();
        const layer = document.querySelector<HTMLElement>(".pick-html-table-layer")!;
        const layerBox = layer.getBoundingClientRect();
        await userEvent.click(layer, { position: { x: frameBox.left + cell.left + 5 - layerBox.left, y: frameBox.top + cell.top + 5 - layerBox.top } });
        await vi.waitUntil(() => cells(".import-dest-grid").length === 1, { timeout: 5000 });
        expect(texts(".import-dest-grid .import-column-name")).toEqual(["Outer", "Inner"]);
    });

    test("HTML: Cancel in the table picker imports nothing", async () =>
    {
        const a = await start();
        await importFile(a, "one.html", "<table><tr><td>1</td></tr></table>");
        await vi.waitUntil(() => document.querySelector(".pick-html-table-frame") !== null, { timeout: 5000 });
        await userEvent.click(document.querySelector(".pick-html-table")!.closest("[role=dialog]")!.querySelector(".cancel-button")!);
        await vi.waitUntil(() => document.querySelector(".pick-html-table-frame") === null);
        await settled();
        expect(dialogShowing()).toBe(false);
        expect(newTables(a)).toEqual([]);
    });

    test("Excel: the dialog, with no choices", async () =>
    {
        const a = await start();
        const XLSX = await import("xlsx");
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["City", "Pop"], ["Leeds", 800], ["York", 200]]), "Sheet1");
        const bytes = XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
        await importFile(a, "cities.xlsx", bytes);
        await vi.waitUntil(() => cells(".import-dest-grid").length === 2, { timeout: 5000 });
        expect(texts(".import-choice-label")).toEqual([]);
        expect(texts(".import-dest-grid .import-column-name")).toEqual(["City", "Pop"]);
        await ok();
        await vi.waitUntil(() => newTables(a).length === 1, { timeout: 5000 });
        expect(tableValues(a, newTables(a)[0]!)).toEqual([["\"Leeds\"", "800"], ["\"York\"", "200"]]);
    });

    test("Excel with several sheets: a choice of which (not the hidden or empty ones), each with its own area", async () =>
    {
        const a = await start();
        const XLSX = await import("xlsx");
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["City", "Pop"], ["Leeds", 800], ["York", 200]]), "Cities");
        XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([]), "Empty");
        XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Secret"], [1]]), "Hidden");
        // (The same number of columns as the first, so only the sheet changing gives a new area)
        XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["River", "Miles"], ["Aire", 71], ["Ouse", 52], ["Ure", 74]]), "Rivers");
        book.Workbook = { Sheets: [{}, {}, { Hidden: 1 }, {}] };
        const bytes = XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
        await importFile(a, "places.xlsx", bytes);
        await vi.waitUntil(() => cells(".import-dest-grid").length === 2, { timeout: 5000 });
        expect(texts(".import-choice-label")).toEqual(["Sheet"]);
        expect(texts(".import-choice-combo")).toEqual(["Cities"]);
        const sheet = page.getByRole("combobox", { name: "Sheet" });
        await selectGivenComboBoxItem(sheet, "Rivers");
        await vi.waitUntil(() => cells(".import-dest-grid").length === 3, { timeout: 5000 });
        expect(description()).toBe("Rows ↕ 2-4 of 4.  Columns ↔ 1-2 of 2.");
        expect(texts(".import-dest-grid .import-column-name")).toEqual(["River", "Miles"]);
        await ok();
        await vi.waitUntil(() => newTables(a).length === 1, { timeout: 5000 });
        expect(tableValues(a, newTables(a)[0]!)).toEqual([["\"Aire\"", "71"], ["\"Ouse\"", "52"], ["\"Ure\"", "74"]]);
    });

    test("R, with several tables: they're picked (all at first; OK needs one), then imported side by side", async () =>
    {
        const a = await start();
        const bytes = await (await fetch(new URL("../../engine/tests-gui-r/importExport/resources/df-df2.Rdata", import.meta.url))).arrayBuffer();
        await importFile(a, "df-df2.Rdata", bytes);
        const items = await vi.waitUntil(() =>
        {
            const found = [...document.querySelectorAll<HTMLElement>(".r-table-item")];
            return found.length > 1 ? found : null;
        }, { timeout: 5000 });
        expect(document.querySelector(".pick-r-tables label")?.textContent.trim()).toBe("Choose tables to import");
        expect(items.every(i => i.getAttribute("aria-selected") === "true")).toBe(true);
        const ok = document.querySelector(".pick-r-tables")!.closest("[role=dialog]")!.querySelector<HTMLButtonElement>(".ok-button")!;
        // Only the first, then none (Ctrl/Cmd+click), then the first again:
        await userEvent.click(items[0]!);
        expect(items.map(i => i.getAttribute("aria-selected"))).toEqual(["true", ...items.slice(1).map(() => "false")]);
        await userEvent.click(items[0]!, { modifiers: [navigator.platform.includes("Mac") ? "Meta" : "Control"] });
        await vi.waitUntil(() => ok.disabled);
        await userEvent.click(items[0]!);
        await userEvent.click(ok);
        await vi.waitUntil(() => newTables(a).length === 1, { timeout: 5000 });
        expect(newTables(a)).toEqual([items[0]!.textContent.trim()]);
    });

    test("a file no importer handles: the importer is picked first (none picked: an error)", async () =>
    {
        const a = await start();
        await importFile(a, "people.dat", PEOPLE);
        await vi.waitUntil(() => document.querySelector(".importer-list") !== null, { timeout: 5000 });
        expect(document.querySelector(".pick-importer label")?.textContent.trim()).toBe("Pick importer for people.dat");
        expect(texts(".importer-item")).toEqual(["Text files [CSV] (*.txt, *.csv)", "HTML files (*.html, *.htm)", "Excel files (*.xls, *.xlsx, *.xlsm)", "R data files (*.rds, *.Rdata)"]);
        expect(document.querySelector(".importer-item.selected")?.textContent.trim()).toBe("Text files [CSV] (*.txt, *.csv)");
        await userEvent.click(document.querySelector(".importer-list")!.closest("[role=dialog]")!.querySelector(".ok-button")!);
        await vi.waitUntil(() => cells(".import-dest-grid").length === 3, { timeout: 5000 });
        await ok();
        await vi.waitUntil(() => newTables(a).length === 1, { timeout: 5000 });
    });
});

describe("Import URL", () =>
{
    async function importURL(a: RenderedApp): Promise<HTMLInputElement>
    {
        const grid = a.mainWindow()!.grid()!.grid;
        await keyboardMoveTo(grid, TARGET);
        await clickOnItemInBounds("[data-testid=grid]", grid, new RectangleBounds(TARGET, TARGET));
        await userEvent.click(await vi.waitUntil(() => document.querySelector(".id-import-url")));
        return vi.waitUntil(() => document.querySelector<HTMLInputElement>(".import-link-field"), { timeout: 5000 });
    }
    const selectedImporter = (): string => document.querySelector(".importer-item.selected")?.textContent.trim() ?? "";
    const okButton = (): HTMLElement => document.querySelector(".import-link-contents")!.closest("[role=dialog]")!.querySelector(".ok-button")!;

    test("the clipboard's URL is filled in, and the importer follows its extension; OK downloads it, to import (named after the link's file)", async () =>
    {
        const a = await start();
        const url = new URL("resources/people.csv", import.meta.url).href;
        await setClipboardText(url);
        const field = await importURL(a);
        await vi.waitUntil(() => field.value === url, { timeout: 5000 });
        expect(selectedImporter()).toBe("Text files [CSV] (*.txt, *.csv)");
        await userEvent.click(okButton());
        await vi.waitUntil(() => cells(".import-dest-grid").length === 3, { timeout: 5000 });
        await ok();
        await vi.waitUntil(() => newTables(a).length === 1, { timeout: 5000 });
        expect(newTables(a)).toEqual(["people"]);
        expect(tableValues(a, newTables(a)[0]!)).toEqual([["\"Alice\"", "30"], ["\"Bob\"", "41"], ["\"Carol\"", "25"]]);
    });

    test("not the clipboard's text if it isn't a URL; typed, the importer follows the extension; the errors", async () =>
    {
        const a = await start();
        await setClipboardText("not a link");
        const field = await importURL(a);
        // (The dialog reads the clipboard, which gives no sign of having been read: Java's sleep)
        await sleep(300);
        expect(field.value).toBe("");
        // (HTML first selected)
        expect(selectedImporter()).toBe("HTML files (*.html, *.htm)");
        await userEvent.click(okButton());
        await vi.waitUntil(() => document.querySelector(".import-link-contents .error-label")?.textContent.trim() === "URL cannot be blank");
        await userEvent.type(field, "localhost:1/data.XLSX");
        await vi.waitUntil(() => selectedImporter() === "Excel files (*.xls, *.xlsx, *.xlsm)");
        // (http:// is added; nothing answers there)
        await userEvent.click(okButton());
        await vi.waitUntil(() => document.querySelector(".import-link-contents .error-label")?.textContent.trim().startsWith("Problem downloading: ") === true, { timeout: 10_000 });
        expect(newTables(a)).toEqual([]);
    });
});

describe("Pasting text into an empty cell", () =>
{
    test("imports it as text: the dialog, then the table, selected", async () =>
    {
        const a = await start();
        const grid = a.mainWindow()!.grid()!.grid;
        await setClipboardText(PEOPLE);
        await keyboardMoveTo(grid, TARGET);
        await userEvent.keyboard("{ControlOrMeta>}v{/ControlOrMeta}");
        await vi.waitUntil(() => cells(".import-dest-grid").length === 3, { timeout: 5000 });
        await ok();
        await vi.waitUntil(() => newTables(a).length === 1, { timeout: 5000 });
        expect(newTables(a)).toEqual(["clipboard"]);
        const display = await vi.waitUntil(() => a.mainWindow()!.grid()!.displays().find(d => d.info.id === "clipboard"), { timeout: 5000 });
        expect(display.getPosition().equals(TARGET)).toBe(true);
        await vi.waitUntil(() => grid._test_getSelection()?.getActivateTarget().equals(TARGET) === true, { timeout: 5000 });
    });
});


// Not ports (Java's tests didn't drag near the edge, or move the split)
describe("Dragging in the dialog", () =>
{
    const dialogOf = (): HTMLElement => document.querySelector(".guess-format-content")!.closest<HTMLElement>("[role=dialog]")!;

    test("a drag with the mouse in the original changes the area, and doesn't move the dialog", async () =>
    {
        await start().then(a => importFile(a, "people.csv", PEOPLE));
        await vi.waitUntil(() => cells(".import-dest-grid").length === 3, { timeout: 5000 });
        const before = dialogOf().getBoundingClientRect();
        const pane = page.elementLocator(document.querySelector(".import-mouse-pane")!);
        // From the top left of Bob's age to the top left of Carol's, as in "dragged elsewhere" above
        await userEvent.dragAndDrop(pane, pane, { sourcePosition: { x: 2 * WIDTH + 5, y: 4 * ROW + 5 }, targetPosition: { x: 2 * WIDTH + 10, y: 5 * ROW + 5 } });
        await vi.waitUntil(() => description() === "Rows ↕ 3-4 of 4.  Columns ↔ 2-2 of 2.");
        const after = dialogOf().getBoundingClientRect();
        expect({ left: after.left, top: after.top }).toEqual({ left: before.left, top: before.top });
    });

    test("near the original's edge, it scrolls (the preview with it), and the area follows", async () =>
    {
        const numbers = Array.from({ length: 200 }, (_, i) => String(i)).join("\n");
        await start().then(a => importFile(a, "numbers.csv", "N\n" + numbers + "\n"));
        await vi.waitUntil(() => cells(".import-dest-grid").length > 0, { timeout: 5000 });
        const scroller = document.querySelector<HTMLElement>(".import-src-grid")!;
        const dest = document.querySelector<HTMLElement>(".import-dest-grid")!;
        const pane = document.querySelector<HTMLElement>(".import-mouse-pane")!;
        const view = scroller.getBoundingClientRect();
        const visibleRows = Math.floor(scroller.clientHeight / ROW);
        // The real pointer is moved too: WebKit sends a move from where it is when the grid scrolls under it.
        // force: the grid is scrolling, so it never passes Playwright's "stable" check and WebKit times out waiting
        const at = async (clientX: number, clientY: number, type: string, buttons: number): Promise<void> =>
        {
            await userEvent.hover(page.elementLocator(scroller), { position: { x: clientX - view.left, y: clientY - view.top }, force: true });
            pane.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, buttons, clientX, clientY }));
        };
        // A new area from the first number's cell, then down to within 5 px of the bottom (500 px/s):
        const x = view.left + WIDTH + 5;
        await at(x, view.top + 3 * ROW + 2, "pointermove", 0);
        await at(x, view.top + 3 * ROW + 2, "pointerdown", 1);
        const bottom = view.top + scroller.clientTop + scroller.clientHeight - 2;
        await at(x, bottom, "pointermove", 1);
        await vi.waitUntil(() => scroller.scrollTop >= 100, { timeout: 5000 });
        await vi.waitUntil(() => dest.scrollTop === scroller.scrollTop);
        // The area follows the pointer, which stays at the bottom as the original scrolls under it:
        const lastRow = (): number => Number(/Rows ↕ \d+-(\d+)/.exec(description())?.[1] ?? 0);
        expect(lastRow()).toBeGreaterThan(visibleRows);
        await at(x, bottom, "pointerup", 0);
        // Released, it stops:
        const stopped = scroller.scrollTop;
        await sleep(300);
        expect(scroller.scrollTop).toBe(stopped);
    });

    test("the split between the original and the preview can be moved, by the mouse or the keyboard", async () =>
    {
        await start().then(a => importFile(a, "people.csv", PEOPLE));
        await vi.waitUntil(() => cells(".import-dest-grid").length === 3, { timeout: 5000 });
        const src = document.querySelector<HTMLElement>(".import-src-grid")!;
        const dest = document.querySelector<HTMLElement>(".import-dest-grid")!;
        const divider = document.querySelector<HTMLElement>(".import-split-divider")!;
        // In the middle at first:
        expect(Math.abs(src.offsetWidth - dest.offsetWidth)).toBeLessThan(2);
        const before = { src: src.offsetWidth, dest: dest.offsetWidth, dialog: dialogOf().getBoundingClientRect() };
        const handle = page.elementLocator(divider);
        const middle = { x: divider.offsetWidth / 2, y: divider.offsetHeight / 2 };
        // (Dropped on the original, 100 px left of the divider; forced, as while dragging the splitter's
        // group takes the pointer, so the drop point isn't on the original)
        await userEvent.dragAndDrop(handle, page.elementLocator(src), { sourcePosition: middle, targetPosition: { x: src.offsetWidth - 100, y: middle.y }, force: true });
        await vi.waitUntil(() => src.offsetWidth < before.src - 80);
        expect(dest.offsetWidth).toBeGreaterThan(before.dest + 80);
        // (Not the dialog moved)
        expect(dialogOf().getBoundingClientRect().left).toBe(before.dialog.left);
        // By the keyboard (a separator):
        expect(divider.getAttribute("role")).toBe("separator");
        const moved = src.offsetWidth;
        divider.focus();
        await userEvent.keyboard("{ArrowRight}");
        await vi.waitUntil(() => src.offsetWidth > moved);
    });
});
