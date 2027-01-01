import { describe, expect, it } from "vite-plus/test";

import { json } from "../src/extensions/json.ts";
import {
	CrustError,
	defineCommand,
	defineError,
	errorDetails,
	run,
	snapshot,
} from "../src/index.ts";
import { captureExecute } from "../src/testing/index.ts";

const badFields = () => ({ message: "bad" });

describe("defineError", () => {
	it("preserves the original Error and distinguishes definitions with the same code", async () => {
		const Missing = defineError("app.not-found", (id: string) => ({
			message: `No project ${id}.`,
			details: { id },
		}));
		const Other = defineError("app.not-found", () => ({ message: "Other" }));
		const error = new Missing("demo");
		const outcome = await run(
			defineCommand("app").action(() => {
				throw error;
			}),
			[],
		);

		expect(outcome.status === "failed" && outcome.error).toBe(error);
		expect(outcome.exitCode).toBe(1);
		expect(error).toBeInstanceOf(Error);
		expect(error).toBeInstanceOf(Missing);
		expect(error).not.toBeInstanceOf(Other);
		expect(error).not.toBeInstanceOf(CrustError);
		expect(error.code).toBe("app.not-found");
		expect(error[errorDetails]).toEqual({ id: "demo" });
	});

	it("captures only explicit public details, never the arguments or cause", async () => {
		const Denied = defineError(
			"DENIED",
			(request: { token: string; user: { id: number } }, cause: unknown) => ({
				message: "Access denied.",
				details: { user: request.user },
				exitCode: 4,
				cause,
			}),
		);
		const request = { token: "private", user: { id: 7 } };
		const cause = new Error("secret");
		const error = new Denied(request, cause);
		request.user.id = 9;
		expect(error.cause).toBe(cause);
		expect(error.details.user.id).toBe(7);
		const app = defineCommand("app")
			.extend(json())
			.action(() => {
				throw error;
			});
		expect(await captureExecute(app, ["--json"])).toEqual({
			stdout: "",
			stderr: '{"code":"DENIED","message":"Access denied.","details":{"user":{"id":7}}}\n',
			exitCode: 4,
		});
	});

	it("rejects invalid codes at definition", () => {
		expect(() => defineError("", badFields)).toThrow(TypeError);
		expect(() => defineError("0bad", badFields)).toThrow(TypeError);
		expect(() => defineError("BAD CODE", badFields)).toThrow(TypeError);
		expect(() =>
			defineError("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", badFields),
		).toThrow(TypeError);
	});

	it("accepts only failure exit codes at construction", () => {
		const Failed = defineError("FAILED", (exitCode: number) => ({ message: "failed", exitCode }));
		for (const code of [-1, 0, 1.5, 256, Number.NaN]) {
			expect(() => new Failed(code)).toThrow(RangeError);
		}
		expect(new Failed(255).exitCode).toBe(255);
	});

	it("identifies the definition and keeps the underlying cause on an invalid payload", () => {
		const cause = new Error("underlying failure");
		const Bad = defineError("BAD", (exitCode: number) => ({
			message: "Bad",
			exitCode,
			details: { ratio: Number.NaN },
			cause,
		}));
		for (const code of [0, 1]) {
			expect(() => new Bad(code)).toThrow(
				expect.objectContaining({
					message: expect.stringContaining("BAD:"),
					cause,
				}),
			);
		}
	});

	it("rejects details that cannot round-trip as JSON", () => {
		const Failed = defineError("FAILED", (count: number) => ({
			message: "failed",
			details: { count },
		}));
		expect(() => new Failed(Infinity)).toThrow(TypeError);
		expect(() => new Failed(-0)).toThrow(TypeError);
	});
});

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
		const parentCommand = await snapshot(defineCommand("app"));
		const given = { input: "typo", available: [], commandPath: ["app"], parentCommand };
		const error = new CrustError("COMMAND_NOT_FOUND", "Unknown command.", given);

		// The same object, so its prototype and its other properties are the caller's own.
		expect(error.details).toBe(given);
		expect(Object.keys(error.details)).toEqual(["input", "available", "commandPath"]);
		expect(error.details.parentCommand).toBe(parentCommand);
	});

	it("leaves details that cannot be changed as they are", async () => {
		const parentCommand = await snapshot(defineCommand("app"));
		const frozen = Object.freeze({
			input: "typo",
			available: [],
			commandPath: ["app"],
			parentCommand,
		});

		expect(new CrustError("COMMAND_NOT_FOUND", "Unknown command.", frozen).details).toBe(frozen);
	});

	it("still builds the error when the details refuse the change", async () => {
		const parentCommand = await snapshot(defineCommand("app"));
		const refusing = new Proxy(
			{ input: "typo", available: [], commandPath: ["app"], parentCommand },
			{ defineProperty: () => false },
		);

		expect(new CrustError("COMMAND_NOT_FOUND", "Unknown command.", refusing).details).toBe(
			refusing,
		);
	});
});
