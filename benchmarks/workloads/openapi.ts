import { defineCommand, execute } from "crustjs";
import { defineApi } from "crustjs/openapi";

const api = defineApi({
	spec: new URL("./spec.json", import.meta.url),
	baseUrl: "https://api.example.invalid/",
});

const app = defineCommand("bench")
	.extend(api.extension)
	.add(...api.commands)
	.add(defineCommand("status").action(({ stdout }) => stdout("ready")));

await execute(app);
