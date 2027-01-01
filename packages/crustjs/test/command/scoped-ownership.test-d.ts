import { configFlags, defineConfig } from "../../src/config/index.ts";
import { prompts } from "../../src/extensions/prompts.ts";
import type {
	AnyContextInstance,
	Extension,
	FlagDef,
	NoKeys,
	OwnedKeyRule,
	OwnedKeysConfig,
} from "../../src/index.ts";
import {
	at,
	defineCommand,
	defineContext,
	defineExtension,
	execute,
	run,
	snapshot,
} from "../../src/index.ts";

// An augmented project can still build ordinary flags from generic values.
function _choices<const C extends readonly [string, ...Array<string>]>(choices: C) {
	const options = { env: { type: "string", choices } } as const;
	const child = defineCommand("child").flags(options);
	void execute(child);
	void execute(defineCommand("app").add(child));
	void execute(defineCommand("app").group("Common", (group) => group.flags(options)));
	void execute(defineCommand("app").extend(defineExtension("env").globalFlags(options)));
	const context = defineContext("env")
		.flags(options)
		.setup(() => 1);
	void execute(defineCommand("app").provide(context()).use(context));
	void execute(defineCommand("app").provide(context()).add(defineCommand("sub").use(context)));
}

// Open Context providers do not erase the Extensions installed on a subtree.
declare const providers: ReadonlyArray<AnyContextInstance>;
const open = defineExtension("open").provide(...providers);
const question = { name: { type: "string", prompt: "Name?" } } as const;
const subtree = defineCommand("child")
	.flags(question)
	.extend(prompts(), open)
	.provide(...providers)
	.add(defineCommand("leaf").flags(question));
void snapshot(defineCommand("app").add(subtree));

declare const wide: Extension<NoKeys, typeof providers, NoKeys, []>;
const withQuestions = defineCommand("child")
	.flags(question)
	.add(defineCommand("leaf").flags(question));
void execute(defineCommand("root").add(withQuestions.extend(wide).provide(...providers)));

// Untyped registrations must not close the path or rule out a possible owner.
declare const untyped: any;
void execute(defineCommand("root").add(withQuestions.extend(untyped)));
const dynamic = defineCommand("app").add(defineCommand("child").use(untyped));
void run(dynamic, ["child"]);
at(dynamic, ["child"]);

// A command can be declared and mounted before its parent installs the owner.
const deploy = defineCommand("deploy").args({ name: "target", type: "string", prompt: "Target?" });
const app = defineCommand("app").add(deploy);
// @ts-expect-error -- the prompt has no owner
void execute(app);
const siblings = app.add(defineCommand("init").extend(prompts()));
// @ts-expect-error -- init's owner is not in scope for deploy
void run(siblings, ["deploy"]);
// @ts-expect-error -- snapshots check the same scope
void snapshot(siblings);
void execute(app.extend(prompts()));

declare const interactive: boolean;
// Preparation checks which Extension was actually installed.
void snapshot(app.extend(interactive ? prompts() : defineExtension("other")));

const config = defineConfig({ name: "app", user: { region: { type: "string" } } });
const configured = defineCommand("app").flags({ region: config.flag("region") });
// @ts-expect-error -- prompts owns a different flag key
void run(configured.extend(prompts()), []);
void run(configured.extend(configFlags(config)), []);

declare module "crustjs" {
	interface ArgExtras {
		caption?: string;
	}
	interface FlagExtras {
		caption?: string;
	}
	interface CommandExtras {
		caption?: string;
	}
}

// @ts-expect-error -- inferring an owner must not hide a misspelling beside a valid key
defineExtension("typo").owns({ flags: { caption: true, captino: true } });
// A conditional definition can omit the key entirely. Check the chosen branch in preparation.
const hinted = { type: "string", caption: "Name" } as const;
const plain = { type: "string" } as const;
void snapshot(
	defineCommand("maybe", interactive ? { caption: "App" } : {})
		.flags({ name: interactive ? hinted : plain })
		.args(interactive ? { name: "file", ...hinted } : { name: "file", ...plain }),
);
void snapshot(defineCommand("maybe").flags(interactive ? { name: hinted } : { name: plain }));

const args = defineExtension("args").owns({ args: { caption: true } });
const flags = defineExtension("flags").owns({ flags: { caption: true } });
const commands = defineExtension("commands").owns({ commands: { caption: true } });
const arg = defineCommand("app").args({ name: "file", type: "string", caption: "File" });
const flag = defineCommand("app").flags({ file: { type: "string", caption: "File" } });
const command = defineCommand("app", { caption: "App" });
void snapshot(arg.extend(args));
void snapshot(flag.extend(flags));
const optionalOwner = defineExtension("optional").owns({
	flags: interactive ? { caption: true } : {},
});
void snapshot(flag.extend(optionalOwner));
const flagClaims = { flags: { caption: true } } as const;
const argClaims = { args: { caption: true } } as const;
void snapshot(flag.extend(defineExtension("union").owns(interactive ? flagClaims : argClaims)));
function _generic<C extends OwnedKeysConfig>(claims: C, rules: Record<string, true>) {
	void snapshot(flag.extend(defineExtension("generic").owns(claims)));
	void snapshot(flag.extend(defineExtension("open").owns({ flags: rules })));
}
defineExtension("typo").owns({
	// @ts-expect-error -- a conditional entry must not hide a misspelt validator option
	flags: { caption: interactive ? { shared: true, sahred: true } : true },
});
void snapshot(flag.extend(defineExtension("dynamic").owns({ flags: { caption: untyped } })));
function withCaption<R extends OwnedKeyRule<FlagDef>>(rule: R) {
	return defineExtension("caption-flag").owns({ flags: { caption: rule } });
}
void snapshot(flag.extend(withCaption(true)));
// @ts-expect-error -- a generic flag rule cannot own an argument key
void snapshot(arg.extend(withCaption(true)));

// @ts-expect-error -- an undefined rule is skipped
void snapshot(flag.extend(defineExtension("absent").owns({ flags: { caption: undefined } })));
// @ts-expect-error -- no names means no claims
void snapshot(flag.extend(defineExtension("empty").owns()));
declare const other: string;
// @ts-expect-error -- the dynamic flag doesn't erase the known file flag
void snapshot(flag.flags({ [other]: { type: "boolean" } }));
void snapshot(command.extend(commands));
// The name form covers every surface, including members of exclusive flags.
const group = defineCommand("pick").flags({
	scope: { type: "exclusive", flags: { file: { type: "string", caption: "File" } } },
});
// @ts-expect-error -- the member, not the exclusive group, sets caption
void snapshot(group);
const caption = defineExtension("caption")
	.owns("caption")
	.factory((ext) => ext.preRun(() => {}));
void snapshot(group.extend(caption()));
const renamed = command.as("child");
// @ts-expect-error -- metadata survives attachment and renaming
void snapshot(defineCommand("root").add(renamed));
void snapshot(defineCommand("root").add(renamed).extend(commands));
// Runtime-only command paths defer metadata checks just like arguments and flags.
declare const dynamicName: string;
void snapshot(defineCommand("root").add(command.as(dynamicName)));
// @ts-expect-error -- flag ownership does not cover arguments
void snapshot(arg.extend(flags));
// @ts-expect-error -- command ownership does not cover flags
void snapshot(flag.extend(commands));
// @ts-expect-error -- argument ownership does not cover command metadata
void snapshot(command.extend(args));
