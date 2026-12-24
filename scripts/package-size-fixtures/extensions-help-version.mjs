// The common pairing: tracks what help() and version() cost a shipped CLI, with
// the help renderer reachable only through its lazy import.
import { defineCommand, execute } from "crustjs";
import { help, version } from "crustjs/extensions";

const app = defineCommand("probe", { version: "1.0.0" })
	.extend(help(), version())
	.action(() => {});

await execute(app);
