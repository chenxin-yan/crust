import { Crust } from "@crustjs/core";
import { defineApi } from "@crustjs/openapi";

const api = defineApi({
	spec: new URL("./spec.json", import.meta.url),
	baseUrl: "https://api.example.invalid/",
});

await new Crust("bench")
	.extend(api.extension)
	.add(...api.commands)
	.command("status", (command) => command.action(({ stdout }) => stdout("ready")))
	.execute();
