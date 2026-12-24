import { execute, defineCommand } from "crustjs";
import { help } from "crustjs/extensions";

const deploy = defineCommand(
	"deploy",
	// [!code highlight]
	{ description: "Deploy a release", examples: ["my-cli deploy --memory 512M"] },
)
	.flags({ force: { type: "boolean", description: "Skip checks" } })
	// [!code highlight]
	.group("Resources", (g) =>
		g.flags({ memory: { type: "string", valueName: "bytes", description: "Memory limit" } }),
	)
	.action(() => {});

const app = defineCommand("my-cli")
	.extend(help())
	// [!code highlight]
	.group("Core commands", (g) => g.add(deploy))
	.add(defineCommand("doctor", { description: "Check the setup" }).action(() => {}));

await execute(app);
