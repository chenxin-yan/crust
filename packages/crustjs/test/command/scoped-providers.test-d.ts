import { defineContext } from "../../src/api/context.ts";
import { defineExtension } from "../../src/api/extension.ts";
import { defineCommand } from "../../src/command/crust.ts";
import { execute } from "../../src/command/execute-invocation.ts";
import { snapshot } from "../../src/command/invocation.ts";
import { at, run } from "../../src/command/run-invocation.ts";
import { confirmation, help, json, noColor, version } from "../../src/extensions/index.ts";
import type { Equal, Expect } from "../support/helpers.ts";

const client = defineContext("client").setup(() => ({ url: "https://example.com" }));
const incompatible = defineContext("client").setup(() => 42);
const service = defineExtension("service").provide(client());

function _useRequiresInstallation(names: Array<string>, id: string) {
	const db = defineContext("db").setup(() => 1);
	const policy = defineExtension("policy").provide(db());
	const hook = defineCommand("read")
		.use(policy)
		.provide(db())
		.action(async ({ ctx }) => await ctx.db);
	// @ts-expect-error -- supplying db alone does not install policy
	void run(hook, []);
	// @ts-expect-error -- installing on a sibling cannot cover the read
	void snapshot(defineCommand("app").add(hook, defineCommand("elsewhere").extend(policy)));
	void snapshot(defineCommand("app").add(hook.as("copy")).extend(policy));
	void run(hook.extend(policy), []);
	// Runtime ids need a preparation check instead of a false rejection.
	void run(hook.extend(defineExtension(id)), []);

	const dynamic = defineExtension("extra").add(...names.map((name) => defineCommand(name)));
	const missing = defineCommand("app").use(db).extend(dynamic);
	// @ts-expect-error -- an open command list cannot erase a known root read
	void run(missing, []);
	// @ts-expect-error -- snapshots require the same known supply
	void snapshot(missing);
	void snapshot(missing.provide(db()));
}

function _fixedExtensionIds(condition: boolean) {
	const db = defineContext("db").setup(() => 42);
	const policy = defineExtension("service").provide(db());
	const billing = defineCommand("billing").use(policy).provide(db());
	const host = defineCommand("cli")
		.extend(help(), json(), noColor(), version("1"), confirmation())
		.add(billing);
	// @ts-expect-error -- unrelated built-ins do not install service
	void snapshot(host);
	// @ts-expect-error -- missing service on the selected path
	void run(host, ["billing"]);
	// @ts-expect-error -- the same check applies at the CLI boundary
	void execute(host);
	void snapshot(host.extend(policy));

	const a = defineExtension("a");
	const b = defineExtension("b");
	const base = defineCommand("app").provide(db()).extend(a, b);
	const mixed = base.use(policy, condition ? a : b);
	// @ts-expect-error -- the fixed argument remains required beside a conditional one
	void snapshot(mixed);
	// @ts-expect-error -- splitting the declarations must not lose the same requirement
	void snapshot(base.use(policy).use(condition ? a : b));
	void snapshot(mixed.extend(policy));
	// @ts-expect-error -- a Context-only .use() must retain the earlier Extension id
	void snapshot(base.use(policy).use(db));
	void snapshot(base.use(policy).use(db).extend(policy));

	const bag = condition ? [db] : [];
	// @ts-expect-error -- policy is required even after an open spread
	void snapshot(base.use(a, ...bag, policy));
	// @ts-expect-error -- and before the spread
	void snapshot(base.use(policy, ...bag));
	void snapshot(base.extend(policy).use(a, ...bag, policy));
	// Neither alternative is guaranteed to be selected; check its id at preparation.
	void snapshot(base.use(a, ...bag, condition ? policy : b));
}

function _defaultBackedReads() {
	const child = defineCommand("child")
		.extend(service)
		.use(client)
		.action(async ({ ctx }) => (await ctx.client).url);
	void run(child, []);
	const root = defineCommand("root").provide(incompatible());
	// @ts-expect-error -- an explicit ancestor replaces the child's default
	root.add(child);
	// @ts-expect-error -- the same replacement in the opposite order
	defineCommand("root").add(child).provide(incompatible());
	// A more distant default does not replace the child's default.
	defineCommand("root").extend(defineExtension("other").provide(incompatible())).add(child);
	root.add(child.provide(client()));
	root.add(defineCommand("middle").provide(client()).add(child));
	root.add(defineCommand("unused").extend(service));

	const contributed = defineExtension("contribution").add(child);
	// @ts-expect-error -- Extension commands are placed under the same explicit provider
	root.extend(contributed);
	// @ts-expect-error -- a contributed child also constrains a later provider
	defineCommand("root").extend(contributed).provide(incompatible());
}

function _conflictingReads() {
	const enabled = defineContext("state").setup(() => true);
	const count = defineContext("state").setup(() => 1);
	const parent = defineCommand("parent")
		.extend(defineExtension("state").provide(enabled()))
		.use(enabled);
	const child = defineCommand("child")
		.use(count)
		.action(async ({ ctx }) => (await ctx.state).toFixed());
	const conflict = parent.add(child);
	// @ts-expect-error -- the inherited boolean cannot satisfy the child's number read
	void run(conflict, ["child"]);
	// @ts-expect-error -- execute checks the same conflicting reads
	void execute(conflict);
	// @ts-expect-error -- mounting the conflict does not make the reads compatible
	void run(defineCommand("root").add(conflict), ["parent", "child"]);
	void run(parent.add(child.provide(count())), ["child"]);
}

function _replaceableDefaults() {
	const app = defineCommand("app");
	const read = defineCommand("read").use(incompatible);
	const pending = app.extend(service).use(incompatible);
	// @ts-expect-error -- without a replacement, the default has the wrong value type
	void run(pending, []);
	void run(pending.provide(incompatible()), []);
	void run(app.provide(incompatible()).extend(service).use(incompatible), []);
	void run(app.extend(service).add(read).provide(incompatible()), []);
	void run(app.add(read).extend(service).provide(incompatible()), []);
	void run(app.add(pending.as("child")).provide(incompatible()), []);
	// @ts-expect-error -- an ancestor default cannot replace a nearer default
	void run(app.extend(defineExtension("other").provide(incompatible())).add(pending), []);
	const hook = defineExtension("hook").use(incompatible);
	const hooked = app.extend(service, hook);
	// @ts-expect-error -- a default must satisfy the hook if not replaced
	void run(hooked, []);
	void run(hooked.provide(incompatible()), []);
	const parentHook = app.extend(hook).add(defineCommand("leaf").extend(service));
	// @ts-expect-error -- a child default cannot break an inherited hook
	void run(parentHook.extend(defineExtension("outer").provide(incompatible())), []);
	void run(parentHook.provide(incompatible()), []);
}

const url = defineContext("url")
	.use(client)
	.setup(async ({ ctx }) => (await ctx.client).url);

function _defaultSetupDependencies(condition: boolean) {
	const urls = defineExtension("urls").provide(url());
	const app = defineCommand("app").use(url);
	const local = url.of("local");
	const stub = defineExtension("stub").provide(local);
	const conditional = app.extend(condition ? urls : stub);
	// @ts-expect-error -- the live url setup still needs a client
	void run(conditional, []);
	// @ts-expect-error -- the fixed url cannot hide the live setup's client type
	void run(conditional.provide(incompatible()), []);
	void run(conditional.provide(client()), []);
	void run(conditional.provide(incompatible(), local), []);
	const optional = defineCommand("app").extend(condition ? urls : defineExtension("empty"));
	// @ts-expect-error -- the selected Extension may still need a client
	void run(optional, []);
	void run(optional.provide(local), []);
	void run(app.provide(local).extend(urls), []);
	void run(app.extend(urls).provide(local), []);
	void run(app.extend(urls).provide(incompatible(), local), []);
	const mixed = app.extend(urls, defineExtension("other").provide(incompatible()));
	// @ts-expect-error -- active defaults must satisfy each other's dependencies
	void run(mixed, []);
	void run(mixed.provide(client()), []);
	void run(mixed.provide(local), []);
	const two = defineExtension("two").provide(url(), incompatible());
	// @ts-expect-error -- the sibling default is also checked when contributed by the same Extension
	void run(app.extend(two), []);
	void run(app.extend(two).provide(client()), []);
	const child = app.extend(urls).as("child");
	const tools = defineExtension("tools").add(child);
	const extras = condition ? [json()] : [];
	// @ts-expect-error -- the contributed child always needs a client, even after a spread
	void run(defineCommand("root").extend(...extras, tools), ["child"]);
	void run(
		defineCommand("root")
			.extend(...extras, tools)
			.provide(client()),
		["child"],
	);
	// @ts-expect-error -- the active default needs a client
	void run(defineCommand("root").add(child), []);
	void run(defineCommand("root").add(child).provide(local), []);
	void run(defineCommand("root").extend(service).add(child), []);
	// @ts-expect-error -- an ancestor default cannot hide the child's setup
	void run(defineCommand("root").extend(defineExtension("outer").provide(local)).add(child), []);
	// @ts-expect-error -- replacing a default never erases a hook's independent demand
	void run(app.extend(urls.use(client)).provide(local), []);
	// @ts-expect-error -- replacing a default never erases a contributed command's demand
	void run(app.extend(urls.add(defineCommand("read").use(client))).provide(local), []);
}

function _inheritedSetupDependencies() {
	const root = defineCommand("root").provide(client(), url());
	const local = defineCommand("child").provide(incompatible());
	void run(root.add(local.use(incompatible)), []);
	const read = local.use(url);
	// @ts-expect-error -- the inherited url setup reads the child's incompatible client
	root.add(read);
	// @ts-expect-error -- later providers must check existing descendants too
	defineCommand("root").add(read).provide(client(), url());
	// @ts-expect-error -- a hook also runs the inherited setup under the child
	root.extend(defineExtension("hook").use(url)).add(local);
	const nested = local.add(defineCommand("leaf").use(url));
	// @ts-expect-error -- a descendant can still read url through an intervening shadow
	root.add(nested);
	const repaired = defineCommand("leaf").provide(client()).use(url);
	void run(root.add(local.add(defineCommand("middle").add(repaired))), []);
	// @ts-expect-error -- fixing the leaf cannot fix a read on the intervening command
	root.add(local.add(defineCommand("middle").use(url).add(repaired)));
	const childDefault = defineCommand("other").extend(defineExtension("urls").provide(url()));
	// @ts-expect-error -- a bad client is not valid for this active default
	void run(defineCommand("app").provide(incompatible()).add(childDefault), []);
	void run(
		defineCommand("app").provide(incompatible()).add(childDefault).provide(url.of("local")),
		[],
	);
	void run(root.add(read.provide(url.of("local"))), []);
	void run(defineCommand("root").provide(url.of("local")).add(read), []);

	// A same-value replacement can introduce dependencies the original factory did not have.
	const fixed = defineContext("url").setup(() => "fixed");
	const link = defineContext("link")
		.use(fixed)
		.setup(async ({ ctx }) => await ctx.url);
	// @ts-expect-error -- link runs the effective url setup, which needs a compatible client
	root.provide(link()).add(local.use(link));
	void run(root.provide(link()).add(local.provide(fixed()).use(link)), []);
}

function _nestedScopes(condition: boolean) {
	const fetch = defineCommand("fetch", { aliases: ["get"] }).defer((c) =>
		c.use(service).action(async ({ ctx }) => (await ctx.client).url),
	);
	const branch = defineCommand("branch", { aliases: ["b"] })
		.add(fetch)
		.extend(
			service.flags({ local: { type: "boolean" } }).globalFlags({ trace: { type: "boolean" } }),
		);
	const middle = defineCommand("middle").add(branch);
	const root = defineCommand("root").provide(incompatible());
	// @ts-expect-error -- the default covers the leaf, but an explicit ancestor would replace it
	root.add(middle);
	const grouped = defineCommand("root").group("tools", (g) => g.add(middle.as("other")));
	// @ts-expect-error -- rename and grouping preserve the replacement check
	grouped.provide(incompatible());
	// @ts-expect-error -- a conditional deferred body can still take the incompatible branch
	root.add(defineCommand("maybe").defer((c) => (condition ? c.add(branch) : c)));
	const app = defineCommand("root").add(middle, defineCommand("sibling")).provide(client());
	void run(app, ["middle", "b"], { flags: { local: true, trace: true } });
	const handle = at(app, ["middle", "b", "get"]);
	const outcome = handle.run({ flags: { trace: true } });
	type _Result = Expect<
		Equal<Extract<Awaited<typeof outcome>, { status: "completed" }>["result"], string>
	>;
	// @ts-expect-error -- local flags stop at the attachment point
	void handle.run({ flags: { local: true } });
	// @ts-expect-error -- global flags stay in the subtree
	void run(app, ["sibling"], { flags: { trace: true } });
}

function _runtimePaths(condition: boolean, name: string) {
	const child = defineCommand("child").extend(service).use(service);
	const other = defineCommand(name);
	const root = defineCommand("root").provide(incompatible());
	// @ts-expect-error -- the selected command may read client
	root.add(condition ? child : other);
	const open = defineCommand("root").add(other).add(child);
	// @ts-expect-error -- the string index must not hide a known sibling
	open.provide(incompatible());
	const renamed = defineCommand("root").add(child.as(name));
	// @ts-expect-error -- dynamic spelling does not erase a known demand
	renamed.provide(incompatible());
	void run(renamed, ["dynamic"], { flags: { arbitrary: true } });
}

function _setupAndHookReads() {
	const hook = service.use(client).preRun(async ({ ctx }) => {
		(await ctx.client).url.toUpperCase();
	});
	const feature = defineCommand("feature").extend(hook);
	const root = defineCommand("root").provide(incompatible());
	// @ts-expect-error -- even without an action, a hook reads the replaced client
	root.add(feature);
	const setup = defineCommand("setup").extend(service).provide(url()).use(url);
	// @ts-expect-error -- the replaced client is read during Context setup
	defineCommand("root").add(setup).provide(incompatible());
	root.add(feature.provide(client()));
	// @ts-expect-error -- an explicit descendant still has to satisfy the ancestor hook
	feature.add(defineCommand("local").provide(incompatible()));
	const unused = defineCommand("unused").extend(defineExtension("other").provide(incompatible()));
	feature.provide(client()).add(unused);
}
