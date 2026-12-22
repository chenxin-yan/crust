import { defineCommand, defineExtension } from "crustjs";
import type { Extension, NoKeys } from "crustjs";

const id = "acme:stamp";
type Stamp<MetaKeys extends "version"> = Extension<
	NoKeys,
	[],
	NoKeys,
	[],
	MetaKeys,
	NoKeys,
	NoKeys,
	typeof id,
	"root"
>;

export interface StampFactory {
	(version: string): Stamp<never>; // an explicit value needs no root metadata
	(version?: string): Stamp<"version">; // an omitted value requires it
	readonly id: typeof id;
}

// [!code highlight]
export const stamp: StampFactory = defineExtension(id, { scope: "root" }).factory(
	(extension, version?: string) =>
		extension.preRun((ctx) => {
			// The overloads guarantee root `version` whenever `version` is omitted.
			const resolved = version ?? ctx.rootCommand.meta.version;
			ctx.stdout(`version ${resolved}`);
		}),
);

defineCommand("my-cli").extend(stamp("1.2.3"));
defineCommand("my-cli", { version: "1.2.3" }).extend(stamp());
// defineCommand("my-cli").extend(stamp());
// Type error: the root metadata does not guarantee "version".
