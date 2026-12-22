import { execute, defineCommand, defineExtension } from "crustjs";

export const manifest = defineExtension("acme:manifest").build(({ snapshot, scope }) => [
	// [!code highlight:8]
	{
		path: `acme-manifest/${scope.path.join("-")}.json`,
		content: JSON.stringify({
			root: snapshot.meta.name,
			scope: scope.path,
			command: scope.command,
		}),
	},
]);

export const app = defineCommand("my-cli")
	.extend(manifest)
	.action(() => {});

await execute(app);
