#!/usr/bin/env node

import { defineCommand, defineExtension, execute } from "crustjs";
import { completion } from "crustjs/completion";
import { didYouMean, help, json, updateNotifier, version } from "crustjs/extensions";
import { man } from "crustjs/man";
import { skills } from "crustjs/skills";

import pkg from "../package.json" with { type: "json" };
import { buildCommand } from "./commands/build.ts";
import { combineCommand } from "./commands/combine.ts";
import { publishCommand } from "./commands/publish.ts";
import { measureCommand, usageTelemetry } from "./telemetry.ts";

const { description, name, version: currentVersion } = pkg;

// postRun unwinds in reverse order. Only the eligible sender inspects the
// exception, under its existing timeout and after the disclosure check.
const observeFailure = defineExtension("crust-cli:failure").postRun((ctx, outcome) => {
	if (outcome.status !== "failed" || !Error.isError(outcome.error)) {
		return;
	}
	const ref = new WeakRef(outcome.error);
	measureCommand(ctx.signal).exception = async () => {
		const error = ref.deref();
		if (!error) {
			return undefined;
		}
		const { cliException } = await import("./exception.ts");
		return cliException(error);
	};
});

const crustApp = defineCommand("crust", { description })
	.extend(
		version(currentVersion),
		updateNotifier({ currentVersion, packageName: name }),
		didYouMean(),
		json(),
		usageTelemetry(currentVersion),
		observeFailure,
		completion({ version: currentVersion }),
		man(),
		skills(),
		help({ onUnknownCommand: true }),
	)
	.add(buildCommand, combineCommand, publishCommand);

await execute(crustApp);
