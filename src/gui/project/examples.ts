// The example projects offered on the initial window: each is a saved project bundled with the app
// (resources/examples/), loaded only when chosen and copied into a new project of the user's.
import type { LocalizableKey } from "../../engine/anns/Annotations.js";

export interface ExampleProject
{
    readonly id: string;
    // The i18n keys of its name (also the new project's name) and its description
    readonly name: LocalizableKey;
    readonly detail: LocalizableKey;
    readonly load: () => Promise<string>;
}

export const EXAMPLE_PROJECTS: readonly ExampleProject[] = [
    {
        id: "sunspots",
        name: "initial.example.sunspots",
        detail: "initial.example.sunspots.detail",
        load: async () => (await import("@resources/examples/sunspots.clmnl?raw")).default,
    },
];
