import { execute, defineCommand } from "crustjs";
import { noColor } from "crustjs/extensions";

const app = defineCommand("my-cli")
	.extend(noColor())
	.action(({ stdout }) =>
		stdout(
			`FORCE_COLOR=${process.env.FORCE_COLOR ?? "unset"} NO_COLOR=${process.env.NO_COLOR ?? "unset"}`,
		),
	);

await execute(app);
