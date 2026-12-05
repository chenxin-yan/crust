import { describe, expect, it } from "vite-plus/test";

import { deviceCodeMessage, sanitizeDisplay } from "./display.ts";

describe("sanitizeDisplay", () => {
	it("removes escape sequences and C0/C1 controls", () => {
		const output = sanitizeDisplay(
			"\u001b[31m\r\nFAKE PROMPT\u009b2J\u001b]8;;https://evil\u0007X\tY\u007f",
		);
		expect(output).toBe("FAKE PROMPTXY");
		// oxlint-disable-next-line no-control-regex -- asserting control characters are gone.
		expect(output).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
	});

	it("truncates to 200 characters", () => {
		expect(sanitizeDisplay("x".repeat(500))).toHaveLength(200);
	});
});

describe("deviceCodeMessage", () => {
	it("shows the host, the code and the anti-phishing line", () => {
		const message = deviceCodeMessage({
			app: "Acme",
			userCode: "WDJB-MJHT",
			verificationUri: "https://login.acme.example/device",
		});
		expect(message).toContain("https://login.acme.example/device");
		expect(message).toContain("(host: login.acme.example)");
		expect(message).toContain("WDJB-MJHT");
		expect(message).toContain("Only continue if you started this sign-in yourself");
		expect(message).toContain("If anyone sent you this link or code, do not enter it.");
	});

	it("sanitizes every value it prints", () => {
		const message = deviceCodeMessage({
			app: "Acme\u001b[2J",
			userCode: "AB\u001b[2JCD\nEF",
			verificationUri: "https://login.acme.example/device\r\nFAKE",
		});
		expect(message).toContain("ABCDEF");
		expect(message).not.toContain("\u001b");
		expect(message.split("\n")).toHaveLength(4);
	});
});
