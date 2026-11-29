import { Crust, defineExtension } from "@crustjs/core";
import type { Extension, NoKeys } from "@crustjs/core";

type Stamp<MetaKeys extends "version"> = Extension<NoKeys, [], NoKeys, [], MetaKeys>;

export interface StampFactory {
	(version: string): Stamp<never>; // an explicit value needs no root metadata
	(version?: string): Stamp<"version">; // an omitted value requires it
	readonly id: string;
}

// [!code highlight]
export const stamp: StampFactory = defineExtension("acme:stamp").factory(
	(extension, version?: string) =>
		extension.preRun((ctx) => {
			// The overloads guarantee root `version` whenever `version` is omitted.
			const resolved = version ?? ctx.rootCommand.meta.version;
			ctx.stdout(`version ${resolved}`);
		}),
);

new Crust("my-cli").extend(stamp("1.2.3"));
new Crust("my-cli", { version: "1.2.3" }).extend(stamp());
// new Crust("my-cli").extend(stamp());
// Type error: the root metadata does not guarantee "version".
