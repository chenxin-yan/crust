import { run, Crust, defineCommand } from "../index.ts";
import type { Extension, NoKeys } from "../index.ts";
import { completion } from "./index.ts";

function host() {
	const deploy = defineCommand("deploy", (command) =>
		command.flags({ force: { type: "boolean" } }).action(() => {}),
	);
	return new Crust("cli", { version: "1.0.0" }).add(deploy);
}

type Expect<T extends true> = T;
type Equal<A, B> =
	(<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

// Compile-time regression checks; intentionally never invoked.
// `complete` is typed on arguments and flags and never reaches the action's values
function _typecheckCompleteKey() {
	defineCommand("deploy", (command) =>
		command
			.args({ name: "service", type: "string", complete: async (typed) => [`${typed}-api`] })
			.flags({ region: { type: "string", complete: (typed) => [typed] } })
			.action(({ args, flags }) => {
				const service: string | undefined = args.service;
				const region: string | undefined = flags.region;
				// @ts-expect-error -- the key never reaches the action's flags
				const _complete = flags.complete;
				return [service, region];
			}),
	);
	// @ts-expect-error -- a completer returns strings
	defineCommand("bad", (command) => command.flags({ x: { type: "string", complete: () => [1] } }));
	// Value-taking exclusive members accept complete, while boolean, count, and exclusive groups do not.
	defineCommand("exclusive-ok", (command) =>
		command.flags({
			scope: { type: "exclusive", flags: { team: { type: "string", complete: () => ["a"] } } },
		}),
	);
	defineCommand("bad-targets", (command) =>
		command.flags({
			// @ts-expect-error -- boolean flags take no value
			quiet: { type: "boolean", complete: () => [] },
			// @ts-expect-error -- count flags take no value
			verbose: { type: "count", complete: () => [] },
			// @ts-expect-error -- exclusive group flags take no value
			group: { type: "exclusive", complete: () => [], flags: { a: { type: "string" } } },
		}),
	);
}

// the default `completion` command keeps the host's command tree closed
function _typecheckDefaultNameKeepsHostTreeClosed() {
	const app = host().extend(completion());

	void run(app, ["deploy"], { flags: { force: true } });
	void run(app, ["completion"], { args: { shell: "zsh" } });
	void run(app, ["completion"], { args: { shell: "bash" }, flags: { "output-dir": "out" } });
	// @ts-expect-error -- unknown command paths stay rejected after extend()
	void run(app, ["deplyo"]);
	// @ts-expect-error -- unknown flags on host commands stay rejected
	void run(app, ["deploy"], { flags: { forse: true } });
	// @ts-expect-error -- the contributed command keeps its shell choices
	void run(app, ["completion"], { args: { shell: "nushell" } });
}

// a literal `commandName` option renames the contributed command without opening the tree
function _typecheckLiteralNameKeepsHostTreeClosed() {
	const app = host().extend(completion({ commandName: "completions" }));

	void run(app, ["completions"], { args: { shell: "fish" } });
	// @ts-expect-error -- the default name is not contributed when renamed
	void run(app, ["completion"], { args: { shell: "fish" } });
	// @ts-expect-error -- unknown command paths stay rejected after extend()
	void run(app, ["deplyo"]);
	// @ts-expect-error -- unknown flags on host commands stay rejected
	void run(app, ["deploy"], { flags: { forse: true } });
}

// a dynamic `commandName` cannot be known statically, so the tree stays open
function _typecheckDynamicNameOpensTree(commandName: string) {
	const app = host().extend(completion({ commandName }));

	void run(app, [commandName]);
	void run(app, ["deploy"], { flags: { force: true } });

	// The open command list: omitted `Commands` is `ReadonlyArray<AnyCommandDefinition>`.
	const open = completion({ commandName, version: "1.0.0" });
	type _exact = Expect<Equal<typeof open, Extension<NoKeys, [], NoKeys>>>;
}

// the name stays `completion` unless a `commandName` is guaranteed present
function _typecheckOmittedNameKeepsDefault(options: { commandName?: "completions" }) {
	const app = host().extend(completion({ commandName: undefined }));
	void run(app, ["completion"], { args: { shell: "zsh" } });
	// @ts-expect-error -- an explicit name argument cannot rename the runtime default
	completion<"completions">();
	// An optional literal may be absent at runtime, so the tree stays open.
	void run(host().extend(completion(options)), ["completion"]);
}

// scripts embed a version, so like version() the root needs one unless completion() gets it
function _typecheckVersionRequirement(maybe: string | undefined, options: { version?: string }) {
	// @ts-expect-error -- no root version and no explicit version
	new Crust("cli").extend(completion());
	// @ts-expect-error -- a renamed command still needs a version
	new Crust("cli").extend(completion({ commandName: "completions" }));
	// @ts-expect-error -- a possibly absent version is not enough
	new Crust("cli").extend(completion({ version: maybe }));
	// @ts-expect-error -- neither is an optional one
	new Crust("cli").extend(completion(options));

	new Crust("cli", { version: "1.0.0" }).extend(completion());
	new Crust("cli", { version: "1.0.0" }).extend(completion({ version: maybe }));
	new Crust("cli").extend(completion({ version: "1.0.0" }));
	const renamed = new Crust("cli").extend(
		completion({ commandName: "completions", version: "1.0.0" }),
	);
	void run(renamed, ["completions"], { args: { shell: "bash" } });
	// @ts-expect-error -- the explicit-version overload keeps the renamed tree closed
	void run(renamed, ["completion"], { args: { shell: "bash" } });
}
