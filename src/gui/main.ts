import { createApp } from "vue";
import App from "./App.vue";
import { registerServiceWorker } from "./offline.js";
import "./styles/global.css";

createApp(App).mount("#app");
registerServiceWorker();
