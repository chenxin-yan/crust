import { configDir, createDocumentStore } from "@crustjs/store";

const store = createDocumentStore({
	dirPath: configDir("acme"),
	name: "telemetry",
	access: "private",
	fields: {
		telemetry: { type: "string", choices: ["on", "off"] },
	},
});

console.log(store.path);
