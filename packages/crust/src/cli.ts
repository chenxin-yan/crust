#!/usr/bin/env node

import { defineCommand, execute } from "crustjs";
import { completion } from "crustjs/completion";
import { didYouMean, help, json, updateNotifier, version } from "crustjs/extensions";
import { man } from "crustjs/man";
import { skills } from "crustjs/skills";

import pkg from "../package.json" with { type: "json" };
import { buildCommand } from "./commands/build.ts";
import { combineCommand } from "./commands/combine.ts";
import { publishCommand } from "./commands/publish.ts";
import { usageTelemetry } from "./telemetry.ts";

const { description, name, version: currentVersion } = pkg;

const crustApp = defineCommand("crust", { description })
	.extend(
		version(currentVersion),
		updateNotifier({ currentVersion, packageName: name }),
		didYouMean(),
		json(),
		usageTelemetry(currentVersion),
		completion({ version: currentVersion }),
		man(),
		skills(),
		help({ onUnknownCommand: true }),
	)
	.add(buildCommand, combineCommand, publishCommand);

await execute(crustApp);
