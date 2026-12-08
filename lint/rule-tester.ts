import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

// RuleTester declares every valid and invalid case through these hooks, so Vitest collects each case.
RuleTester.describe = describe;
RuleTester.it = it;

export const tester: RuleTester = new RuleTester({
	languageOptions: { parserOptions: { lang: "ts" } },
});
