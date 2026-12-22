import type { Equal, Expect } from "../../tests/helpers.ts";
import { defineContext } from "../api/context.ts";
import { defineExtension } from "../api/extension.ts";
import { defineCommand } from "./crust.ts";
import { at, run } from "./run-invocation.ts";

const client = defineContext("client").setup(() => ({ url: "https://example.com" }));
const incompatible = defineContext("client").setup(() => 42);
const service = defineExtension("service").provide(client());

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
	const url = defineContext("url")
		.use(client)
		.setup(async ({ ctx }) => (await ctx.client).url);
	const setup = defineCommand("setup").extend(service).provide(url()).use(url);
	// @ts-expect-error -- the replaced client is read during Context setup
	defineCommand("root").add(setup).provide(incompatible());
	root.add(feature.provide(client()));
	// @ts-expect-error -- an explicit descendant still has to satisfy the ancestor hook
	feature.add(defineCommand("local").provide(incompatible()));
	const unused = defineCommand("unused").extend(defineExtension("other").provide(incompatible()));
	feature.provide(client()).add(unused);
}
