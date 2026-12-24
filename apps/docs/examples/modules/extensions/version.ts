import { execute, defineCommand } from "crustjs";
import { version } from "crustjs/extensions";

const app = defineCommand("my-cli", { version: "1.2.3" })
	.extend(version())
	.action(() => {});

await execute(app);
