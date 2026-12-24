import { updateNotifier } from "../../src/extensions/update-notifier.ts";
import { defineCommand } from "../../src/index.ts";
import type { RootCommandMeta } from "../../src/index.ts";

function _updateNotifierVersionRequirements() {
	// @ts-expect-error updateNotifier() without currentVersion needs a guaranteed root version.
	defineCommand("app").extend(updateNotifier({ packageName: "app" }));
	defineCommand("app", { version: "1" }).extend(updateNotifier({ packageName: "app" }));
	defineCommand("app").extend(updateNotifier({ packageName: "app", currentVersion: "1" }));
	const maybe = Math.random() ? "1" : undefined;
	// @ts-expect-error Optional overrides conservatively need root metadata.
	defineCommand("app").extend(updateNotifier({ packageName: "app", currentVersion: maybe }));
	defineCommand("app", { version: "1" }).extend(
		updateNotifier({ packageName: "app", currentVersion: maybe }),
	);
	// @ts-expect-error A root version that may be undefined is not guaranteed.
	defineCommand("app", { version: maybe }).extend(updateNotifier({ packageName: "app" }));
}

function _updateNotifierRequiresGuaranteedRootMeta(meta: RootCommandMeta) {
	// @ts-expect-error Optional root metadata does not guarantee a version.
	defineCommand("app", meta).extend(updateNotifier({ packageName: "app" }));
}

function _updateNotifierVersionSource() {
	updateNotifier({ packageName: "app", currentVersion: "1", latestVersion: async () => "2" });
	updateNotifier({ packageName: "app", currentVersion: "1", registryUrl: "https://r.test" });
	// @ts-expect-error latestVersion replaces the registry, so a registryUrl would be ignored.
	updateNotifier({
		packageName: "app",
		currentVersion: "1",
		registryUrl: "https://r.test",
		latestVersion: async () => "2",
	});
}
