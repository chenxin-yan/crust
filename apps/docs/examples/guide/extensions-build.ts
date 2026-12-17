import { execute, Crust, defineExtension } from "crustjs";

export const manifest = defineExtension("acme:manifest").build(({ snapshot }) => [
	// [!code highlight]
	{ path: "acme-manifest/manifest.json", content: JSON.stringify(snapshot) },
]);

export const app = new Crust("my-cli").extend(manifest).action(() => {});

await execute(app);
