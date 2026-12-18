// Crust's own writer: Bun leaves fd 1 non-blocking, so a raw `writeSync` throws EAGAIN when the
// parent drains the pipe slowly, and the markers must stay in order with Crust's output.
import { writeProcessOutput } from "@crustjs/utils/terminal";

import { didYouMean, help, noColor, version } from "../../src/extensions/index.ts";
import { execute, Crust, defineCommand, defineExtension } from "../../src/index.ts";
import { defined } from "./helpers.ts";

// One argv case per process; every `.extend()` order runs in turn, separated by
// markers on both streams, so the parent compares them byte for byte.
const argv: Array<string> = JSON.parse(
	defined(process.argv[2], "the argv case as the first argument"),
);

const preview = defineExtension("acme:preview")
	.globalFlags({ preview: { type: "boolean", description: "Show the plan" } })
	.handle("preview", (ctx) => ctx.stdout("nothing changed"));

const stage = defineExtension("acme:stage").setup(({ defer }) => {
	const previous = process.env.ACME_STAGE;
	process.env.ACME_STAGE = "staging";
	defer(() => {
		if (previous === undefined) {
			delete process.env.ACME_STAGE;
		} else {
			process.env.ACME_STAGE = previous;
		}
	});
});

// A gate must run before every action, after setups, and never when a handler or fallback takes over.
const gate = defineExtension("acme:gate").preRun((ctx) => {
	if (process.env.ACME_STAGE !== "staging") {
		throw new Error("gate ran before setup");
	}
	ctx.stderr("[gate] checked");
});

const wrap = defineExtension("acme:wrap").postRun((ctx, outcome) =>
	ctx.stderr(`[wrap] ${outcome.status}`),
);

const deploy = defineCommand("deploy", { description: "Deploy the app" }, (command) =>
	command.action(({ stdout }) => stdout(`deployed to ${process.env.ACME_STAGE}`)),
);
const db = defineCommand("db", { description: "Database tasks" }, (command) =>
	command.add(
		defineCommand("migrate", { description: "Run migrations" }, (child) =>
			child.action(({ stdout }) => stdout("migrated")),
		),
	),
);

const extensions = [
	noColor(),
	help(),
	version(),
	didYouMean(),
	preview,
	stage,
	gate,
	wrap,
] as const;

/** Each rotation of `items` and its reverse: every relative order of any pair or triple, and every position. */
function* orders<T>(items: ReadonlyArray<T>): Generator<Array<T>> {
	for (let shift = 0; shift < items.length; shift++) {
		const rotation = [...items.slice(shift), ...items.slice(0, shift)];
		yield rotation;
		yield rotation.toReversed();
	}
}

let index = 0;
for (const order of orders<(typeof extensions)[number]>(extensions)) {
	const marker = `@@${index++} ${order.map((extension) => extension.id).join(",")}@@\n`;
	writeProcessOutput(1, marker);
	writeProcessOutput(2, marker);
	const app = new Crust("my-cli", { version: "0.2.0" })
		.add(deploy, db)
		.extend(...order)
		.action(({ stdout }) => stdout("hello"));
	const code = await execute(app, { argv });
	writeProcessOutput(1, `@@exit ${code}@@\n`);
	process.exitCode = 0;
}
