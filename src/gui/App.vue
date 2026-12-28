<script setup lang="ts">
// The app's root: the tab shows the initial window, or a project (whose id is in the URL's fragment,
// so reloading the tab opens it again), with the alerts.  (docs/gui-spec/projects.md)
import { onBeforeUnmount, shallowRef, useTemplateRef } from "vue";
import AlertHost from "./components/dialogs/AlertHost.vue";
import UpdateBanner from "./components/UpdateBanner.vue";
import DocWindowHost from "./lexeditor/DocWindowHost.vue";
import { WorkerTransport, type EngineTransport } from "./engine/transports.js";
import { projectHash, projectInHash, provideAppContext } from "./project/appContext.js";
import { importLinkedProject, linkedProjectInHash } from "./project/linkImport.js";
import { ProjectStore } from "./project/ProjectStore.js";
import InitialWindow from "./windows/InitialWindow.vue";
import MainWindow from "./windows/MainWindow.vue";

const props = defineProps<{
    // For tests: each project's engine (InPageTransport, to read the engine's objects directly)
    makeTransport?: () => EngineTransport,
    // For tests: the project storage's name, and opening a project in another tab
    storeName?: string,
    openInNewTab?: (id: string) => void,
}>();

const store = shallowRef<ProjectStore | null>(null);
const opening = ProjectStore.open(props.storeName);
void opening.then(s => { store.value = s; });
// (After the project's last save, which may still be going)
onBeforeUnmount(() =>
{
    const s = store.value;
    const session = mainWindow.value?.session() ?? null;
    void (async () =>
    {
        await session?.close();
        s?.close();
    })();
});

// The project this tab shows, if any:
const project = shallowRef<string | null>(projectInHash(location.hash));
const hashChanged = (): void =>
{
    project.value = projectInHash(location.hash);
    importLink();
};
// A link carrying a project: taken out of the URL at once, so that reloading doesn't import it again
function importLink(): void
{
    const linked = linkedProjectInHash(location.hash);
    if (linked === null)
        return;
    history.replaceState(null, "", location.pathname + location.search);
    void opening.then(s => importLinkedProject(linked, s, id =>
    {
        history.replaceState(null, "", projectHash(id));
        hashChanged();
    }));
}
window.addEventListener("hashchange", hashChanged);
importLink();
onBeforeUnmount(() => window.removeEventListener("hashchange", hashChanged));

provideAppContext({
    get store(): ProjectStore
    {
        return store.value!;
    },
    makeTransport: () => props.makeTransport?.() ?? new WorkerTransport(),
    showProject: id =>
    {
        location.hash = projectHash(id);
        hashChanged();
    },
    openProjectInNewTab: id =>
    {
        if (props.openInNewTab !== undefined)
            props.openInNewTab(id);
        else
            window.open(location.pathname + location.search + projectHash(id), "_blank");
    },
    showInitial: () =>
    {
        history.pushState(null, "", location.pathname + location.search);
        hashChanged();
    },
    setProjectInUrl: id => history.replaceState(null, "", projectHash(id)),
});

const mainWindow = useTemplateRef<InstanceType<typeof MainWindow>>("mainWindow");
// For tests:
defineExpose({ mainWindow: () => mainWindow.value });
</script>

<template>
  <template v-if="store !== null">
    <InitialWindow v-if="project === null" />
    <MainWindow
      v-else
      ref="mainWindow"
      :key="project"
      :project-id="project"
    />
  </template>
  <AlertHost />
  <DocWindowHost />
  <UpdateBanner />
</template>
