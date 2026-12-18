import { describe, expect, it } from "vite-plus/test";

import { Crust } from "./command/crust.ts";
import { snapshot } from "./command/invocation.ts";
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
	it("hides an unknown command's parent snapshot on the details it is given", async () => {
		const parentCommand = await snapshot(new Crust("app"));
		const given = { input: "typo", available: [], commandPath: ["app"], parentCommand };
		const error = new CrustError("COMMAND_NOT_FOUND", "Unknown command.", given);

		// The same object, so its prototype and its other properties are the caller's own.
		expect(error.details).toBe(given);
		expect(Object.keys(error.details)).toEqual(["input", "available", "commandPath"]);
		expect(error.details.parentCommand).toBe(parentCommand);
	});

	it("leaves details that cannot be changed as they are", async () => {
		const parentCommand = await snapshot(new Crust("app"));
		const frozen = Object.freeze({
			input: "typo",
			available: [],
			commandPath: ["app"],
			parentCommand,
		});

		expect(new CrustError("COMMAND_NOT_FOUND", "Unknown command.", frozen).details).toBe(frozen);
		expect(Object.keys(frozen)).toContain("parentCommand");
	});

	it("still builds the error when the details refuse the change", async () => {
		const parentCommand = await snapshot(new Crust("app"));
		const refusing = new Proxy(
			{ input: "typo", available: [], commandPath: ["app"], parentCommand },
			{ defineProperty: () => false },
		);

		expect(new CrustError("COMMAND_NOT_FOUND", "Unknown command.", refusing).details).toBe(
			refusing,
		);
	});
});
