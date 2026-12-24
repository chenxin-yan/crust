import { describe, expect, it } from "vite-plus/test";

import { isOwnedSkillLink } from "../../src/skills/link.ts";

describe("skill links", () => {
	it("recognizes only targets ending in skills/<name> as owned", () => {
		expect(isOwnedSkillLink("../../package/skills/demo", "demo")).toBe(true);
		expect(isOwnedSkillLink(String.raw`C:\pkg\skills\demo`, "demo")).toBe(true);
		expect(isOwnedSkillLink("../../package/not-skills/demo", "demo")).toBe(false);
		expect(isOwnedSkillLink("../../package/skills/other", "demo")).toBe(false);
	});
});
