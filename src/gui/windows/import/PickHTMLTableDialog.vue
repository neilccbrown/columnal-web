<script setup lang="ts">
// Java: HTMLImporter.PickHTMLTableDialog: "Click any red-bordered table to import it", above the page
// (Java: a WebView), in which each table that can be imported is outlined in red (redder while hovered);
// clicking one picks it.  Cancel only.  A tickbox, ticked at first, leaves out the tables which have
// tables inside them (Java always did, with a TODO for the tickbox).
//
// PORT-NOTE: the page parses the file and reads the table picked here (HTMLImporter.prepareForPicking and
// readTable), as the engine's Web Worker has no DOM.  The page is shown in a sandboxed iframe (no
// scripts, which Java's WebView ran), with htmlimport.css's rules inline (Java linked the stylesheet);
// clicking its other links does nothing (Java's WebView followed them).  WebKit runs no event listeners
// at all in a frame without scripts (not even this page's), so a transparent layer over the frame takes
// the pointer: it picks the table under a click, marks the one under the pointer (Java: :hover), and
// scrolls the frame by the wheel.
import { computed, shallowRef, useTemplateRef, watch } from "vue";
import { HTMLImporter } from "../../../engine/importers/importers/HTMLImporter.js";
import { JavaFile } from "../../../engine/java/JavaFile.js";
import LightDialog from "../../components/dialogs/LightDialog.vue";
import { t } from "../../i18n.js";

const open = defineModel<boolean>("open", { required: true });
const props = defineProps<{ fileName: string, bytes: Uint8Array, source: string }>();
const emit = defineEmits<{
    // The table's rows and column names:
    chosen: [picked: { readonly vals: string[][], readonly columnNames: string[] }],
}>();

// htmlimport.scss
const IMPORT_STYLES = `
.gui_import { display: block; position: relative; }
.gui_import > table { display: block; width: 100%; height: auto; }
.gui_import > .overlay { position: absolute; top: 0; bottom: 0; left: 0; right: 0; height: 100%; width: 100%; border: 3px solid red; transition: .5s ease; background-color: rgba(255, 64, 64, 0.3); color: white; }
.gui_import.hover > .overlay { background-color: rgba(255, 64, 64, 0.8); }
`;

const excludeOuterTables = shallowRef(true);
const page = computed(() =>
{
    const { doc, tables } = HTMLImporter.prepareForPicking(new JavaFile(props.fileName, props.bytes), new URL(props.source), excludeOuterTables.value);
    doc.head.querySelector(`link[href="${HTMLImporter.IMPORT_STYLESHEET}"]`)?.remove();
    const style = doc.createElement("style");
    style.textContent = IMPORT_STYLES;
    doc.head.appendChild(style);
    return { html: "<!DOCTYPE html>" + doc.documentElement.outerHTML, tables };
});

const frame = useTemplateRef<HTMLIFrameElement>("frame");
const loaded = shallowRef(false);
const overLink = shallowRef(false);
// The frame shows the page afresh:
watch(page, () =>
{
    loaded.value = false;
    overLink.value = false;
});

const PREFIX = "gui_import:id";

// The table's link (Java: enableGUIImportLinks: "gui_import:id<n>" for table n) at a point of this page
const addressOf = (link: Element): string => link.getAttribute("href") ?? link.getAttribute("data-href") ?? "";

function linkAt(clientX: number, clientY: number): Element | null
{
    const f = frame.value;
    const frameDoc = f?.contentDocument;
    if (f === null || f === undefined || frameDoc === null || frameDoc === undefined)
        return null;
    const box = f.getBoundingClientRect();
    // (The frame's elements are of its own window, so not instanceof this one's Element)
    const a = frameDoc.elementFromPoint(clientX - box.left, clientY - box.top)?.closest(".gui_import, a") ?? null;
    return a !== null && addressOf(a).startsWith(PREFIX) ? a : null;
}

function pick(e: MouseEvent): void
{
    const a = linkAt(e.clientX, e.clientY);
    if (a === null)
        return;
    const table = page.value.tables[Number.parseInt(addressOf(a).substring(PREFIX.length), 10)];
    if (table === undefined)
        return;
    const read = HTMLImporter.readTable(table);
    open.value = false;
    emit("chosen", { vals: read.getFirst(), columnNames: read.getSecond() });
}

// The table under the pointer is marked (Java: :hover), with the pointer cursor
function hover(e: PointerEvent | null): void
{
    const a = e === null ? null : linkAt(e.clientX, e.clientY);
    for (const link of frame.value?.contentDocument?.querySelectorAll(".gui_import.hover") ?? [])
    {
        if (link !== a)
            link.classList.remove("hover");
    }
    a?.classList.add("hover");
    overLink.value = a !== null;
}

function scroll(e: WheelEvent): void
{
    // (A line, if the wheel gives lines, as 16 pixels)
    const scale = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
    frame.value?.contentDocument?.scrollingElement?.scrollBy(e.deltaX * scale, e.deltaY * scale);
}

defineExpose({ _test_loaded: () => loaded.value, _test_frame: () => frame.value });
</script>

<template>
  <LightDialog
    v-model:open="open"
    :label="t('import.html.picktable.title')"
    :buttons="['cancel']"
    resizable
  >
    <div class="pick-html-table">
      <p class="pick-html-table-instruction">
        {{ t("import.html.picktable.instruction") }}
      </p>
      <label class="pick-html-table-exclude">
        <input
          v-model="excludeOuterTables"
          type="checkbox"
          class="check-box"
        >
        {{ t("import.html.picktable.excludeOuter") }}
      </label>
      <div class="pick-html-webview-wrapper">
        <iframe
          ref="frame"
          class="pick-html-table-frame"
          sandbox="allow-same-origin"
          :srcdoc="page.html"
          :title="t('import.html.picktable.title')"
          @load="loaded = true"
        />
        <div
          class="pick-html-table-layer"
          data-dialog-control
          :class="{ 'over-link': overLink }"
          @click="pick"
          @pointermove="hover"
          @pointerleave="hover(null)"
          @wheel.prevent="scroll"
        />
      </div>
    </div>
  </LightDialog>
</template>

<style scoped>
.pick-html-table {
    display: flex;
    flex-direction: column;
    width: min(900px, calc(100vw - 120px));
    height: min(700px, calc(100vh - 160px));
}
.pick-html-table-instruction {
    margin: 0;
    text-align: center;
}
.pick-html-table-exclude {
    align-self: center;
    margin-top: 6px;
}
.pick-html-webview-wrapper {
    flex: 1;
    margin-top: 10px;
    border: 1px solid var(--control-border);
    position: relative;
}
.pick-html-table-layer {
    position: absolute;
    inset: 0;
}
.pick-html-table-layer.over-link {
    cursor: pointer;
}
.pick-html-table-frame {
    width: 100%;
    height: 100%;
    border: none;
    background: white;
}
</style>
