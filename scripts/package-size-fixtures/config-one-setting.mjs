// A config of one setting: tracks what defineConfig costs a shipped CLI, including the file access
// behind its lazy import of the store, which must stay without the store's field engine.
import { defineConfig } from "@crustjs/config";

export const config = defineConfig({ name: "acme", user: { region: { type: "string" } } });
