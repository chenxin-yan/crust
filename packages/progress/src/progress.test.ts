import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { progress as createProgressBar } from "./progress.ts";
import { createFakeOutput } from "./test-helpers.ts";

beforeAll(() => vi.stubEnv("FORCE_COLOR", "0"));
afterAll(() => vi.unstubAllEnvs());

describe("progress — determinate", () => {
	it("advance and stop accept a replacement message", () => {
		const { output, writes } = createFakeOutput();
		const progress = createProgressBar({ total: 2, message: "Files", output });

		progress.start();
		progress.advance(1, "a.json");
		progress.advance(1, "b.json");
		progress.stop("success", "All files done");

		const text = writes.join("");
		expect(text).toContain("a.json (1/2)");
		expect(text).toContain("b.json (2/2)");
		expect(text).toContain("All files done (2/2)");
	});

	it("keeps the count when a message wider than the terminal is cut", () => {
		const { output, writes } = createFakeOutput(true, 20);
		const progress = createProgressBar({
			total: 2,
			message: "Uploading a long file name",
			sigint: false,
			output,
		});

		progress.start();
		progress.advance();
		progress.stop();

		expect(writes[2]).toBe("\u001B[2K\r⠋ Uploading … (1/2)");
		expect(writes[3]).toBe("\u001B[2K\r✓ Uploading a long file name (1/2)\n");
	});

	it("stop('error') renders the failure symbol", () => {
		const { output, writes } = createFakeOutput();
		const progress = createProgressBar({ total: 5, message: "Uploading", output });

		progress.start();
		progress.advance(2);
		progress.stop("error", "Upload failed");

		const text = writes.join("");
		expect(text).toContain("✗");
		expect(text).toContain("Upload failed (2/5)");
	});
});
