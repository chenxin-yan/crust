#!/usr/bin/env node

import { execute } from "crustjs";

import { crustBase } from "./app.ts";
import { buildCommand } from "./commands/build.ts";
import { combineCommand } from "./commands/combine.ts";
import { publishCommand } from "./commands/publish.ts";

/**
 * The root `crust` CLI command.
 *
 * Built entirely with `crustjs`.
 * When invoked without a subcommand, displays help listing available commands.
 *
 * Subcommands:
 * - `crust build` - Build your CLI for Bun or Node into staged npm packages
 * - `crust combine` - Combine binary stages built on separate runners
 * - `crust publish` - Publish staged npm packages in manifest order
 */
const crustApp = crustBase.add(buildCommand, combineCommand, publishCommand);

await execute(crustApp);
