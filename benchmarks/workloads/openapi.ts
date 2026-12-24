import { defineCommand, execute } from "crustjs";
import { apiCommand, defineApi } from "crustjs/openapi";

const api = defineApi({
	command: apiCommand,
	spec: new URL("./spec.json", import.meta.url),
	baseUrl: "https://api.example.invalid/",
});

const app = defineCommand("bench").add(
	defineCommand("status").action(({ stdout }) => stdout("ready")),
);

await execute(api.command(app));
