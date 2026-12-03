import { describe, expect, it } from "vite-plus/test";

import { Crust } from "./command/crust.ts";
import { CrustError } from "./errors.ts";

describe("CrustError instanceof", () => {
	it("keeps prototype-chain semantics for the class and subclasses", () => {
		class AppError extends CrustError<"PARSE"> {}
		const base = new CrustError("PARSE", "bad");
		const sub = new AppError("PARSE", "bad");

		expect(base instanceof CrustError).toBe(true);
		expect(sub instanceof CrustError).toBe(true);
		expect(sub instanceof AppError).toBe(true);
		expect(base instanceof AppError).toBe(false);
		expect(new Error("x") instanceof CrustError).toBe(false);
		expect({ code: "PARSE" } instanceof CrustError).toBe(false);
	});
});

describe("CrustError details", () => {
	it("keeps an unknown command's parent snapshot readable and out of the details' keys", async () => {
		const parentCommand = await new Crust("app").snapshot();
		// Frozen: the error must not need to change what it was given.
		const given = Object.freeze({
			input: "typo",
			available: [],
			commandPath: ["app"],
			parentCommand,
		});
		const error = new CrustError("COMMAND_NOT_FOUND", "Unknown command.", given);

		expect(Object.keys(error.details)).toEqual(["input", "available", "commandPath"]);
		expect(error.details.parentCommand).toBe(parentCommand);
		expect(Object.keys(given)).toContain("parentCommand");
	});
});
