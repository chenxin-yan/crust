import { Crust, defineCommand, defineContext, defineExtension, defineFlag } from "../index.ts";
import type { AnyCrust, RunOutcome } from "../index.ts";
import { run } from "./run-invocation.ts";

interface JsonPayload {
	name: string;
}

function _runOutcome(
	condition: boolean,
	payload: JsonPayload,
	broad: string,
	mode: "safe" | "fast",
) {
	const app = new Crust("app")
		.flags({ mode: { type: "string", choices: ["safe", "fast"], required: true } })
		.action(({ flags }) => flags.mode);
	const valid: Promise<RunOutcome<"safe" | "fast">> = run(app, [], {
		flags: { mode: "safe" },
	});
	void valid;
	const validUnion: Promise<RunOutcome<"safe" | "fast">> = run(
		app,
		[],
		condition ? { flags: { mode: "safe" } } : { flags: { mode: "fast" } },
	);
	void validUnion;
	const jsonApp = app.flags({ config: { type: "json" } });
	void run(
		jsonApp,
		[],
		condition
			? { flags: { mode: "safe", config: payload } }
			: { flags: { mode: "fast", config: payload } },
	);
	// @ts-expect-error one invalid union branch cannot bypass compatibility validation
	void run(app, [], condition ? { flags: { mode: "safe" } } : { flags: { mode: "wrong" } });
	// @ts-expect-error a union branch must still supply the required flag
	void run(app, [], condition ? { flags: { mode: "safe" } } : { flags: { mdoe: "fast" } });
	void run(
		app,
		[],
		// @ts-expect-error a fresh union branch cannot add a typo beside valid required fields
		condition ? { flags: { mode: "safe" } } : { flags: { mode: "fast", mdoe: "fast" } },
	);
	// @ts-expect-error explicit IO cannot bypass an invalid union branch
	void run(app, [], condition ? { flags: { mode: "safe" } } : { flags: { mode: "wrong" } }, {});
	void run(app, [], { flags: { mode } });
	if (broad === "safe" || broad === "fast") {
		void run(app, [], { flags: { mode: broad } });
	}
	// @ts-expect-error broad strings are not known choices
	void run(app, [], { flags: { mode: broad } });
	// @ts-expect-error wrong choice
	void run(app, [], { flags: { mode: "wrong" } });
	// @ts-expect-error explicit IO cannot bypass known choices through the compatibility overload
	void run(app, [], { flags: { mode: broad } }, { stdout: () => {} });
	// @ts-expect-error explicit IO cannot bypass excess-key checks
	void run(app, [], { flags: { mode: "safe", mdoe: "fast" } }, {});
	// @ts-expect-error typo beside otherwise valid required input
	void run(app, [], { flags: { mode: "safe", mdoe: "fast" } });
	// @ts-expect-error unknown top-level section beside otherwise valid required input
	void run(app, [], { flags: { mode: "safe" }, flgas: { mode: "fast" } });
	// Unknown keys holding `undefined` are omitted at runtime, so they stay allowed.
	const undefinedUnknown = { flags: { mode, mdoe: undefined }, flgas: undefined };
	void run(app, [], undefinedUnknown);
	const broadVariableInput = { flags: { mode: broad } };
	// @ts-expect-error variable values must still satisfy known choices
	void run(app, [], broadVariableInput);
	const missingVariableInput = { flags: { mdoe: "fast" } };
	// @ts-expect-error variables must still supply known required fields
	void run(app, [], missingVariableInput);
	// @ts-expect-error no such path
	void run(app, ["missing"], { flags: { mode: "safe" } });
	const erased: AnyCrust = app;
	const unknownResult: Promise<RunOutcome<unknown>> = run(erased, [broad], {
		flags: { mode: broad },
	});
	void unknownResult;
	// @ts-expect-error erased inspection view is not authoring authority
	erased.flags({ other: { type: "boolean" } });
	const dynamicFlag = defineFlag({ type: "string" });
	new Crust(broad).flags({ [broad]: dynamicFlag });

	const partial = new Crust("partial").flags({
		[broad]: dynamicFlag,
		mode: {
			type: "string",
			choices: ["safe", "fast"],
			required: true,
		},
	});
	void run(partial, [], { flags: { mode: "safe", other: "dynamic" } });
	// @ts-expect-error an open neighbor cannot erase a known required flag
	void run(partial, []);
	// @ts-expect-error an open neighbor cannot widen known choices
	void run(partial, [], { flags: { mode: "wrong" } });
	// @ts-expect-error a known field still rejects broad strings beside dynamic fields
	void run(partial, [], { flags: { mode: broad } });
}

function _localProviders(condition: boolean) {
	const text = defineContext("db").setup(() => "text");
	const demand = defineExtension("demand").use(text);
	const root = new Crust("app").provide(text()).extend(demand);
	root.command("inline", (c) => (condition ? c.provide(text()) : c));
	root.add(defineCommand("sealed", (c) => (condition ? c.provide(text()) : c)));
	defineCommand("local", (c) => c.use(text).provide(text()));
	// @ts-expect-error duplicate actual local providers remain rejected
	defineCommand("duplicate", (c) => c.provide(text()).provide(text()));
	// @ts-expect-error same-call duplicates remain rejected
	defineCommand("duplicate", (c) => c.provide(text(), text()));
	// @ts-expect-error root duplicate providers remain rejected
	root.provide(text());
}
