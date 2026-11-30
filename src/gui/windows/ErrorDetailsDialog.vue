<script setup lang="ts">
// Java: TableDisplay.ErrorDetailsDialog, which clicking a table's error shows: the error in a scroll
// pane, with OK and Copy (which copies its text, and leaves it showing).  It isn't modal.
// (docs/gui-spec/tables.md)
import LightDialog from "../components/dialogs/LightDialog.vue";
import { writeClipboard } from "../clipboard.js";
import { t } from "../i18n.js";

const open = defineModel<boolean>("open", { required: true });
defineProps<{
    error: string,
}>();
</script>

<template>
  <LightDialog
    v-model:open="open"
    :label="t('error.details.dialog')"
    :buttons="['ok']"
    :modal="false"
    resizable
  >
    <!-- (On one line: the error's own line breaks show) -->
    <!-- eslint-disable-next-line vue/singleline-html-element-content-newline -->
    <div class="error-details">{{ error }}</div>
    <template #otherButtons>
      <button
        type="button"
        class="copy-button"
        @click="void writeClipboard({ 'text/plain': error })"
      >
        Copy
      </button>
    </template>
  </LightDialog>
</template>

<style scoped>
/* Java: a ScrollPaneFill of the error's TextFlow */
.error-details {
    min-width: 300px;
    max-width: 600px;
    max-height: 400px;
    overflow: auto;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}
</style>
