import { execute, run, defineCommand } from "crustjs";

//#region validation
export const declared = defineCommand("greet")
	.flags({
		name: {
			type: "string",
			// [!code highlight:2]
			required: true,
			choices: ["Ada", "Grace"],
		},
	})
	.action(({ flags, stdout }) => stdout(`Hello, ${flags.name}`));
//#endregion

//#region cleanup
import { defineContext } from "crustjs";

const database = defineContext("database").setup(({ stderr }) => ({
	// [!code highlight:2]
	[Symbol.dispose]() {
		stderr("Closed database");
	},
}));
function deployRelease() {
	throw new Error("Deployment service is unavailable. Try again later.");
}
export const deploy = defineCommand("deploy")
	.provide(database())
	.use(database)
	.action(async ({ ctx }) => {
		// [!code highlight:2]
		await ctx.database;
		deployRelease();
	});
//#endregion

//#region cancellation
import { mkdir, writeFile } from "node:fs/promises";

import { input } from "@crustjs/prompts";

async function createProject() {
	const name = await input({ message: "Project name?" });
	await mkdir(name);
	await writeFile(`${name}/package.json`, "{}");
}

const prompted = defineCommand("scaffold").action(createProject);
//#endregion

//#region error-class
import { readFile } from "node:fs/promises";

import { defineError } from "crustjs";

// [!code highlight:8]
export const ConfigNotFoundError = defineError(
	"CONFIG_NOT_FOUND",
	(path: string, cause: unknown) => ({
		message: `No ${path} found. Run \`app init\` to create one.`,
		details: { path },
		cause,
	}),
);

async function loadConfig(path: string) {
	try {
		return await readFile(path, "utf8");
	} catch (error) {
		// Only a missing file means "run init"; rethrow permission and other failures as is.
		const missing =
			typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
		if (!missing) {
			throw error;
		}
		// [!code highlight:1]
		throw new ConfigNotFoundError(path, error);
	}
}

const configured = defineCommand("app").action(async () => {
	await loadConfig("app.config.json");
});
//#endregion

//#region exit-code
// Like `grep`: 0 when a line matches, 1 when none does, 2 for a usage error.
export const search = defineCommand("search")
	.args(
		{ name: "pattern", type: "string", required: true },
		{ name: "lines", type: "string", variadic: true },
	)
	.action(({ args, stdout, exitCode }) => {
		const matches = args.lines.filter((line) => line.includes(args.pattern));
		for (const line of matches) {
			stdout(line);
		}
		// [!code highlight:3]
		if (matches.length === 0) {
			exitCode(1);
		}
	});
//#endregion

//#region debug
import { defineExtension } from "crustjs";

export const debug = defineExtension("acme:debug")
	.globalFlags({
		debug: { type: "boolean", description: "Print errors with their stack and causes" },
	})
	// [!code highlight:25]
	.onError((error, { flags, stderr }) => {
		if (flags.debug !== true) {
			return undefined;
		}
		// Stacks and messages only: other fields, such as a request's headers, can hold secrets.
		return () => {
			const printed = new Set<unknown>();
			for (let current: unknown = error; current !== undefined && !printed.has(current);) {
				const text =
					current instanceof Error
						? (current.stack ?? current.message)
						: typeof current === "string"
							? current
							: typeof current === "number" ||
								  typeof current === "bigint" ||
								  typeof current === "boolean" ||
								  typeof current === "symbol"
								? String(current)
								: current === null
									? "null"
									: `a ${typeof current} that is not an Error`;
				stderr(printed.size === 0 ? text : `Caused by: ${text}`);
				printed.add(current);
				current = current instanceof Error ? current.cause : undefined;
			}
		};
	});

const traced = defineCommand("app")
	.extend(debug)
	.action(async () => {
		await loadConfig("app.config.json");
	});
//#endregion

//#region quiet
// [!code highlight:10]
const quiet = defineContext("quiet")
	.flags({
		quiet: {
			type: "boolean",
			short: "q",
			negatable: true,
			description: "Print less",
			env: "APP_QUIET",
		},
	})
	.setup(({ flags }) => flags.quiet === true);

const publish = defineCommand("publish")
	.use(quiet)
	.action(async ({ ctx, stdout }) => {
		// [!code highlight:3]
		if (!(await ctx.quiet)) {
			stdout("Uploading 3 files...");
		}
		stdout("Published v1.2.0");
	});

const quieted = defineCommand("app").provide(quiet()).add(publish);
//#endregion

const cancelled = defineCommand("app").action(() => {
	throw new DOMException("Cancelled", "AbortError");
});
async function inspectFailure() {
	//#region tests
	const outcome = await run(configured, []);
	if (outcome.status === "failed" && outcome.error instanceof ConfigNotFoundError) {
		console.log(outcome.error.details.path); // app.config.json
	}
	//#endregion
}

if (import.meta.main) {
	const example = {
		validate: declared,
		cleanup: deploy,
		config: configured,
		search,
		debug: traced,
		quiet: quieted,
		cancel: cancelled,
		prompt: prompted,
	}[process.argv[2] ?? ""];
	if (example) {
		await execute(example, { argv: process.argv.slice(3) });
	} else if (process.argv[2] === "inspect") {
		await inspectFailure();
	}
}
