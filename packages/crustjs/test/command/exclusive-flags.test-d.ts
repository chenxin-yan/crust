import { defineCommand } from "../../src/command/crust.ts";
import { run } from "../../src/command/run-invocation.ts";
import type { Equal, Expect } from "../support/helpers.ts";

function _exclusiveValue() {
	defineCommand("cli")
		.flags({
			scope: {
				type: "exclusive",
				required: true,
				flags: {
					"org-id": { type: "string" },
					"project-id": { type: "integer", min: 1 },
					all: { type: "boolean" },
				},
			},
			format: {
				type: "exclusive",
				flags: { json: { type: "boolean" }, yaml: { type: "boolean" } },
			},
		})
		.action(({ flags }) => {
			type _scope = Expect<
				Equal<
					typeof flags.scope,
					| { flag: "org-id"; value: string }
					| { flag: "project-id"; value: number }
					| { flag: "all" }
				>
			>;
			type _format = Expect<
				Equal<typeof flags.format, { flag: "json" } | { flag: "yaml" } | undefined>
			>;
			switch (flags.scope.flag) {
				case "org-id":
					flags.scope.value.toUpperCase();
					break;
				case "project-id":
					flags.scope.value.toFixed();
					break;
				case "all": {
					// @ts-expect-error a boolean member has no value
					const _value = flags.scope.value;
					break;
				}
			}
		});
}

function _typedInput() {
	const app = defineCommand("cli").add(
		defineCommand("deploy")
			.flags({
				scope: {
					type: "exclusive",
					required: true,
					flags: { "org-id": { type: "string" }, all: { type: "boolean" } },
				},
			})
			.action(() => {}),
	);
	void run(app, ["deploy"], { flags: { scope: { flag: "org-id", value: "acme" } } });
	void run(app, ["deploy"], { flags: { scope: { flag: "all" } } });
	// @ts-expect-error a required group must be given
	void run(app, ["deploy"], { flags: {} });
	// @ts-expect-error two members cannot be written
	void run(app, ["deploy"], { flags: { scope: { flag: "org-id", value: "acme", all: true } } });
	// @ts-expect-error not a member
	void run(app, ["deploy"], { flags: { scope: { flag: "team", value: "x" } } });

	// A member's `env` may supply a required group, so typed input may omit it.
	const withEnv = defineCommand("cli").add(
		defineCommand("deploy")
			.flags({
				scope: {
					type: "exclusive",
					required: true,
					flags: { "org-id": { type: "string", env: "ORG_ID" }, all: { type: "boolean" } },
				},
			})
			.action(() => {}),
	);
	void run(withEnv, ["deploy"], { flags: {} });
}

function _conditionalMember(toggle: boolean) {
	const target = toggle ? { type: "boolean" as const } : { type: "string" as const };
	const app = defineCommand("cli")
		.flags({
			scope: { type: "exclusive", required: true, flags: { target, all: { type: "boolean" } } },
		})
		.action(({ flags }) => {
			type _scope = Expect<
				Equal<
					typeof flags.scope,
					{ flag: "target" } | { flag: "target"; value: string } | { flag: "all" }
				>
			>;
		});
	void run(app, [], { flags: { scope: { flag: "all" } } });
	// @ts-expect-error -- a conditional member cannot certify supplied input
	void run(app, [], { flags: { scope: { flag: "target" } } });
}

function _definitionErrors() {
	defineCommand("cli").flags({
		scope: {
			type: "exclusive",
			// @ts-expect-error a member cannot have a default
			flags: { "org-id": { type: "string", default: "acme" } },
		},
	});
	defineCommand("cli").flags({
		scope: {
			type: "exclusive",
			// @ts-expect-error a member cannot be required on its own
			flags: { all: { type: "boolean", required: true } },
		},
	});
	defineCommand("cli").flags({
		scope: {
			type: "exclusive",
			flags: {
				// @ts-expect-error `descripton` is not a flag property
				all: { type: "boolean", descripton: "All" },
			},
		},
	});
	defineCommand("cli").flags({
		// @ts-expect-error a group has no default
		scope: { type: "exclusive", default: { flag: "all" }, flags: { all: { type: "boolean" } } },
	});
	// @ts-expect-error only a group has members
	defineCommand("cli").flags({ out: { type: "string", flags: {} } });
}

function _requires() {
	defineCommand("cli").flags({
		jq: { type: "string", requires: ["json"] },
		json: { type: "boolean" },
		scope: { type: "exclusive", flags: { all: { type: "boolean" } } },
		web: { type: "boolean", requires: ["scope"] },
	});
	defineCommand("cli").flags({
		// @ts-expect-error `requires` names a flag of the same record
		jq: { type: "string", requires: ["jsno"] },
		json: { type: "boolean" },
	});
}

function _hiddenAndDeprecated() {
	defineCommand("cli")
		.flags({
			"kernel-memory": { type: "string", hidden: true, deprecated: "Use --memory instead." },
		})
		.add(defineCommand("scan", { deprecated: "Use `scout`." }).action(() => {}));
	// @ts-expect-error `deprecated` is a message
	defineCommand("cli").flags({ old: { type: "string", deprecated: true } });
}
