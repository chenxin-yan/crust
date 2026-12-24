import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parseJsonText } from "@crustjs/utils/json";
import { describe, expect, it } from "vite-plus/test";

import { schema } from "../../src/extensions/index.ts";
import { defineCommand } from "../../src/index.ts";
import { defineApi } from "../../src/openapi/index.ts";
import { writeSkills } from "../../src/skills/index.ts";
import { captureExecute } from "../../src/testing/index.ts";
import { acmeApi, requestBodySchema, userSchema } from "./fixtures/consumers.ts";
import { jsonObject } from "./helpers.ts";

const acme = defineApi(acmeApi).override({ listUsers: { hidden: true } });
const app = defineCommand("acme", { description: "Acme" })
	.extend(schema(), acme.extension)
	.add(...acme.commands);

describe("generated commands in their consumers", () => {
	it("schema() prints the standalone body and output schemas", async () => {
		const { stdout } = await captureExecute(app, ["schema", "users", "create-user"]);
		const printed = jsonObject(parseJsonText(stdout), "the printed schemas");
		const { properties } = jsonObject(printed.input, "the input schema");
		const inputs = jsonObject(properties, "the input schema's properties");

		expect(inputs["request-body"]).toEqual(requestBodySchema);
		expect(inputs.name).toEqual({ type: "string" });
		expect(printed.output).toEqual(userSchema);
	});

	it("--llms indexes the visible generated commands, not a hidden one", async () => {
		const { stdout } = await captureExecute(app, ["--llms"]);

		expect(stdout).toContain("users create-user");
		expect(stdout).not.toContain("list-users");
	});

	it("skills render the visible generated commands", async () => {
		const root = mkdtempSync(join(tmpdir(), "crust-openapi-skills-"));
		const outDir = join(root, "skills");
		try {
			await writeSkills({ app, outDir });
			const text = readdirSync(outDir, { recursive: true, withFileTypes: true })
				.filter((entry) => entry.isFile())
				.map((entry) => readFileSync(join(entry.parentPath, entry.name), "utf8"))
				.join("\n");

			expect(text).toContain("users create-user");
			expect(text).not.toContain("list-users");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
