import { defineCommand, defineContext, run } from "crustjs";
import { defineApi } from "crustjs/openapi";

const region = defineContext("region").setup(() => "west");
const service = defineApi({
	spec: { openapi: "3.1.0", paths: {} },
	baseUrl: "https://example.com",
}).use(region);

// Keep .command() inline: assigning the service command first can hide TS2321.
const host = defineCommand("host").provide(region());
void run(host.add(service.command("svc")), []);
void run(host.add(service.command(defineCommand("svc"))), []);
// @ts-expect-error -- the mounted service still requires region
void run(defineCommand("host").add(service.command("svc")), []);
