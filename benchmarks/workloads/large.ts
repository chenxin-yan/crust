import { defineCommand, execute } from "crustjs";
import { completion } from "crustjs/completion";
import { help, schema, search } from "crustjs/extensions";

const resources = [
	"project",
	"release",
	"service",
	"job",
	"team",
	"user",
	"key",
	"region",
	"cluster",
	"log",
];
const verbs = [
	"create",
	"view",
	"deploy",
	"list",
	"remove",
	"edit",
	"rotate",
	"inspect",
	"export",
	"archive",
];
// Keep the 99 unselected bodies out of an ordinary action, as on the recipe-based baseline.
const commands = resources.flatMap((resource) =>
	verbs.map((verb) =>
		defineCommand(`${verb}-${resource}`, { description: `${verb} a ${resource}` }).defer(
			(command) =>
				command
					.args({ name: "name", type: "string", required: true })
					.flags({
						region: { type: "string", short: "r", choices: ["eu", "us"], default: "us" },
						retries: { type: "integer", default: 1, min: 0 },
						force: { type: "boolean", short: "f", description: "Skip confirmation" },
					})
					.action(({ args, flags, stdout }) => {
						stdout(
							`${verb} ${resource} ${args.name} ${flags.region} ${flags.retries} ${flags.force ?? false}`,
						);
					}),
		),
	),
);

const app = defineCommand("bench", { version: "1.2.3" })
	.extend(help(), completion(), search(), schema())
	.add(...commands);

await execute(app);
