import { expect, it } from "vite-plus/test";

import { firstFrame, owningSite } from "../src/owned-frame.ts";
import { defined } from "./support/helpers.ts";

function ownCommand() {
	return 1;
}

it.each(["at build (file:///bundle.js:2:5)", "at file:///bundle.js:2:5"])(
	"recognizes a verified first-party span in %s",
	(frame) => {
		const error = new TypeError("secret");
		error.stack = `TypeError: secret\n    ${frame}\n    at dependency (file:///user.js:1:1)`;
		const top = defined(firstFrame(error), "top frame");
		expect(top.file).toBe("file:///bundle.js");
		const code = ownCommand.toString();
		const sites = { build: ownCommand };
		expect(owningSite("vendor();\n" + code, sites, top)).toBe("build");
		expect(owningSite("vendor();\n" + code, sites, { ...top, line: 1 })).toBeUndefined();
		expect(owningSite("vendor();\n" + code + code, sites, top)).toBeUndefined();
		expect(
			owningSite(code + "\nvendor();", sites, { ...top, line: code.split("\n").length + 1 }),
		).toBeUndefined();
	},
);

it("rejects queries and fragments only on file URLs", () => {
	const error = new TypeError("secret");
	for (const file of ["file:///bundle.js?query", "file:///bundle.js#fragment"]) {
		error.stack = `TypeError: secret\n    at build (${file}:2:5)`;
		expect(firstFrame(error)).toBeUndefined();
	}
	error.stack = "TypeError: secret\n    at build (/dir?#/bundle.js:2:5)";
	expect(firstFrame(error)?.file).toBe("/dir?#/bundle.js");
});

it("does not search past an unowned frame or classify expected failures", () => {
	const error = new TypeError("caller");
	error.stack =
		"TypeError: caller\n    at user (file:///user.js:1:2)\n    at build (file:///bundle.js:2:5)";
	expect(firstFrame(error)?.file).toBe("file:///user.js");
	expect(firstFrame(Object.assign(error, { code: "ENOENT" }))).toBeUndefined();
	expect(firstFrame(new Error("invalid package.json"))).toBeUndefined();
	expect(firstFrame(new RangeError("outer", { cause: error }))).toBeUndefined();
});
