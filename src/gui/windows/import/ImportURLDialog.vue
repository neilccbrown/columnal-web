<script setup lang="ts">
// Java: ImporterManager.ImportURLDialog: "Link:" (filled with the clipboard's text if it is a URL), "File
// type to import:" and the importers (the HTML one first selected; typing a link selects the one for its
// extension, if any), and the error.  OK checks the link (ImporterManager.checkURL), then downloads it
// (here fetch, so a site must allow it), giving the file and the importer picked.  While downloading, how
// much has arrived is shown (Java had a TODO for this), and closing the dialog stops the download.
import { computed, onUnmounted, shallowRef, useTemplateRef, watch } from "vue";
import { ImporterManager } from "../../../engine/importers/importers/manager/ImporterManager.js";
import { readClipboardText } from "../../clipboard.js";
import LightDialog from "../../components/dialogs/LightDialog.vue";
import ErrorLabel from "../../components/dialogs/ErrorLabel.vue";
import type { ImporterInfo } from "../../engine/protocol.js";
import { t } from "../../i18n.js";
import PickImporterPane from "./PickImporterPane.vue";

const open = defineModel<boolean>("open", { required: true });
const props = defineProps<{ importers: readonly ImporterInfo[] }>();
const emit = defineEmits<{
    // The file downloaded (its name and bytes), where from, and the importer picked:
    chosen: [file: { readonly name: string, readonly bytes: Uint8Array, readonly url: string, readonly importer: number }],
}>();

const link = shallowRef("");
const error = shallowRef<string | null>(null);
const field = useTemplateRef<HTMLInputElement>("field");

// Java: PickImporterPane.guessImporterFromFileExtension: the first importer for the extension (ignoring
// case), if any
const guess = (extension: string): number | null =>
{
    const i = props.importers.findIndex(imp => imp.fileTypes.some(ext => ext.toLowerCase() === ("*." + extension).toLowerCase()));
    return i === -1 ? null : i;
};
const selected = shallowRef<number | null>(guess("html") ?? (props.importers.length > 0 ? 0 : null));

// Java: FilenameUtils.getExtension: after the last dot, if it is after the last separator
function extensionOf(s: string): string
{
    const dot = s.lastIndexOf(".");
    const separator = Math.max(s.lastIndexOf("/"), s.lastIndexOf("\\"));
    return dot === -1 || separator > dot ? "" : s.substring(dot + 1);
}

watch(link, l =>
{
    // Will only set it if definitely recognised, otherwise will leave as-is:
    const g = guess(extensionOf(l));
    if (g !== null)
        selected.value = g;
});

// The download under way, if any: how to stop it, and how much has arrived (and of how much, if known)
let download: AbortController | null = null;
const progress = shallowRef<{ readonly received: number, readonly total: number | null } | null>(null);

function stopDownload(): void
{
    download?.abort();
    download = null;
    progress.value = null;
}
onUnmounted(stopDownload);

watch(open, isOpen =>
{
    if (!isOpen)
    {
        stopDownload();
        return;
    }
    // Java: setOnShowing: the clipboard's text, if it parses as a URL
    void readClipboardText().then(content =>
    {
        try
        {
            link.value = new URL(content).href;
        }
        catch (_e)
        {
            // Not a URL; never mind.
        }
    }).catch(() => {});
    setTimeout(() => field.value?.focus());
}, { immediate: true });

// The name of the file downloaded: the link's last part (or, if it has none, its host).
// PORT-NOTE: bug fix: Java downloaded to a temporary file, named from the link's path (only its letters
// and digits) with a random number and ".tmp", and the importers suggest the table's name from the
// file's, so a link's table was suggested a name like "dataxlsx1234567890".
function downloadName(url: URL): string
{
    const parts = url.pathname.split("/").filter(p => p !== "");
    let last = parts.at(-1) ?? "";
    try
    {
        last = decodeURIComponent(last);
    }
    catch (_e)
    {
        // (Not decodable: as it is)
    }
    return last !== "" ? last : url.hostname;
}

function sizeText(bytes: number): string
{
    if (bytes < 1024)
        return `${bytes} bytes`;
    if (bytes < 1024 * 1024)
        return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const progressText = computed(() =>
{
    const p = progress.value;
    if (p === null)
        return "";
    return p.total === null ? t("importer.downloading", sizeText(p.received)) : t("importer.downloading.of", sizeText(p.received), sizeText(p.total));
});

// The response's bytes, updating progress as they arrive
async function readWithProgress(response: Response, controller: AbortController): Promise<Uint8Array>
{
    // (Content-Length is that of the compressed body, if it is compressed, which a cross-origin response
    // needn't admit to; so it is forgotten once more than that has arrived.)
    const length = Number(response.headers.get("Content-Length") ?? "");
    let total = Number.isInteger(length) && length > 0 && response.headers.get("Content-Encoding") === null ? length : null;
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let received = 0;
    const reader = response.body?.getReader();
    while (reader !== undefined)
    {
        const { done, value } = await reader.read();
        if (done || controller.signal.aborted)
            break;
        chunks.push(new Uint8Array(value));
        received += value.length;
        if (total !== null && received > total)
            total = null;
        progress.value = { received, total };
    }
    return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

// Java: calculateResult (an ErrorableDialog's): the link checked, an importer picked, then downloaded
function okFilter(): boolean
{
    if (download !== null)
        return false;
    ImporterManager.checkURL(link.value).either_(e =>
    {
        error.value = e;
    }, url =>
    {
        const importer = selected.value;
        if (importer === null)
        {
            error.value = t("importer.noimporter");
            return;
        }
        const controller = new AbortController();
        download = controller;
        error.value = null;
        progress.value = { received: 0, total: null };
        void fetch(url.href, { signal: controller.signal }).then(async response =>
        {
            if (!response.ok)
                throw new Error(String(response.status) + " " + response.statusText);
            return await readWithProgress(response, controller);
        }).then(bytes =>
        {
            // Stopped (the dialog was closed):
            if (controller.signal.aborted)
                return;
            open.value = false;
            emit("chosen", { name: downloadName(url), bytes, url: url.href, importer });
        }, (e: unknown) =>
        {
            if (!controller.signal.aborted)
                error.value = t("importer.download.error", e instanceof Error ? e.message : String(e));
        }).finally(() =>
        {
            if (download === controller)
            {
                download = null;
                progress.value = null;
            }
        });
    });
    return false;
}
</script>

<template>
  <LightDialog
    v-model:open="open"
    :label="t('import.url')"
    resizable
    :ok-filter="okFilter"
    :ok-disabled="progress !== null"
  >
    <div class="import-link-contents">
      <label class="import-link-row">
        {{ t("importer.link") }}
        <input
          ref="field"
          v-model="link"
          type="text"
          class="text-field import-link-field"
        >
      </label>
      <label>{{ t("importer.importer") }}</label>
      <PickImporterPane
        v-model:selected="selected"
        :importers="importers"
      />
      <div
        v-if="progress !== null"
        class="import-link-progress"
        role="status"
      >
        <!-- (Without a value, it shows that something is happening) -->
        <progress
          :value="progress.total === null ? undefined : progress.received"
          :max="progress.total ?? undefined"
        />
        {{ progressText }}
      </div>
      <ErrorLabel :error="error ?? ''" />
    </div>
  </LightDialog>
</template>

<style scoped>
.import-link-contents {
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 28em;
}
.import-link-progress {
    display: flex;
    align-items: center;
    gap: 6px;
}
.import-link-row {
    display: flex;
    align-items: center;
    gap: 6px;
}
.import-link-field {
    flex: 1;
}
</style>
