import { expect, it } from "vite-plus/test";

import { containsFrame, firstFrame } from "../src/owned-frame.ts";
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
		expect(containsFrame("vendor();\n" + code, ownCommand, top)).toBe(true);
		expect(containsFrame("vendor();\n" + code, ownCommand, { ...top, line: 1 })).toBe(false);
		expect(containsFrame("vendor();\n" + code + code, ownCommand, top)).toBe(false);
	},
);

it("does not search past an unowned frame or classify expected failures", () => {
	const error = new TypeError("caller");
	error.stack =
		"TypeError: caller\n    at user (file:///user.js:1:2)\n    at build (file:///bundle.js:2:5)";
	expect(firstFrame(error)?.file).toBe("file:///user.js");
	expect(firstFrame(Object.assign(error, { code: "ENOENT" }))).toBeUndefined();
	expect(firstFrame(new Error("invalid package.json"))).toBeUndefined();
	expect(firstFrame(new RangeError("outer", { cause: error }))).toBeUndefined();
});
