<script setup lang="ts">
// Not in Java: when a new version of the app has been downloaded (its service worker waiting), a banner
// offers to reload into it (src/gui/offline.ts).  Projects are saved as they change, so nothing is lost.
import { t } from "../i18n.js";
import { applyUpdate, updateAvailable } from "../offline.js";
</script>

<template>
  <div
    v-if="updateAvailable"
    class="update-banner"
    role="status"
  >
    <span>{{ t("update.available") }}</span>
    <button
      type="button"
      class="update-reload"
      @click="applyUpdate"
    >
      {{ t("update.reload") }}
    </button>
  </div>
</template>

<style scoped>
.update-banner {
    position: fixed;
    right: 16px;
    bottom: 16px;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 12px;
    background: beige;
    color: black;
    border: 1px solid var(--control-border);
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.25);
    font-family: var(--font-main);
    z-index: 100;
}
</style>
