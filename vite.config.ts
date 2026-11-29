import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import { defineConfig } from "vite-plus";

import { testTags } from "./vite.shared.ts";

const sharedIgnorePatterns = [
	".changeset/",
	"**/CHANGELOG.md",
	".pi/",
	".worktrees/",
	"apps/docs/src/routeTree.gen.ts",
];

export default defineConfig({
	fmt: {
		useTabs: true,
		sortImports: true,
		sortPackageJson: false,
		ignorePatterns: [...sharedIgnorePatterns, "**/tests/fixtures/"],
		overrides: [
			{
				files: ["apps/docs/examples/landing/**"],
				options: {
					printWidth: 60,
				},
			},
			{
				files: ["apps/docs/**/*.{md,mdx,json,jsonc,yml,yaml}"],
				options: {
					useTabs: false,
					tabWidth: 2,
				},
			},
		],
	},
	lint: {
		extends: [cloudflare],
		env: cloudflare.env,
		options: {
			typeCheck: true,
		},
		plugins: ["node"],
		jsPlugins: [
			{
				name: "vite-plus",
				specifier: "vite-plus/oxlint-plugin",
			},
		],
		categories: {
			correctness: "error",
			suspicious: "error",
		},
		settings: {
			react: {
				version: "19.0",
			},
		},
		rules: {
			"eslint/no-underscore-dangle": "off",
			// The preset's `quality/no-reflect-apply` and `quality/no-reflect-get` ban calls to the other two.
			"eslint/no-restricted-properties": [
				"error",
				{
					object: "Reflect",
					property: "set",
					message:
						"Replace `Reflect.set` with typed property assignment. Parse dynamic input into a named domain type before writing it.",
				},
			],
			"unicorn/no-array-sort": "off",
			"typescript/no-unsafe-type-assertion": "off",
			"typescript/no-base-to-string": "off",
			"typescript/consistent-return": "off",
			"promise/always-return": "off",
			"typescript/no-unnecessary-type-parameters": "off",

			"import/no-cycle": "error",
			"vite-plus/prefer-vite-plus-imports": "error",

			// `{}` is the intersection identity the builders accumulate type state onto. Empty interfaces stay banned.
			"typescript/no-empty-object-type": ["error", { allowObjectTypes: "always" }],
			// Vitest takes a failure message as the second argument.
			"vitest/valid-expect": ["error", { maxArgs: 2 }],
			// `expectTypeOf` is Vitest's; the other three are test helpers that assert on their own.
			"vitest/expect-expect": [
				"error",
				{
					assertFunctionNames: [
						"expect",
						"expectTypeOf",
						"expectClean",
						"expectNoSecretInSinks",
						"expectSkipped",
					],
				},
			],
			// `beforeAll` asserts that a fixture built; `afterEach` checks that nothing leaked.
			"vitest/no-standalone-expect": [
				"error",
				{ additionalTestBlockFunctions: ["beforeAll", "afterEach"] },
			],

			// Preset rules not adopted yet, with what their findings in package source are.
			// Lookups the code has already proven, such as an index in bounds or a key just checked.
			"typescript/no-non-null-assertion": "off",
			// Checks that narrow a platform value such as `URL`, `Response` or `FormData`.
			"@nkzw/no-instanceof": "off",
			// Builder overload implementations and callbacks whose result the caller ignores.
			"quality/no-unknown-returns": "off",
			// JSON Schema, config documents and discovery metadata held as `Record<string, unknown>`.
			"quality/no-unsafe-dictionary-type": "off",
		},
		ignorePatterns: [
			...cloudflare.ignorePatterns,
			...sharedIgnorePatterns,
			"packages/create-crust/templates/base/",
			// Type-checked by its test with TypeScript 7.1 and a content mapper, which lint does not run.
			"packages/openapi/tests/fixtures/typed-client/",
		],
		overrides: [
			{
				files: [
					"**/*.test.ts",
					"**/*.test-d.ts",
					"**/*.test.tsx",
					"**/*.spec.ts",
					"**/*.spec.tsx",
					// Helpers and fixtures the tests import or spawn.
					"**/tests/**",
				],
				rules: {
					// Fixtures are CLI programs whose output the tests read; a few tests stub or print to the console.
					"eslint/no-console": "off",
					"eslint/no-new": "off",
					"eslint/no-shadow": "off",
					// Tests spy on a module, enumerate its exports, or check its type surface through the namespace.
					"import/no-namespace": "off",
					// `importOriginal<typeof import("...")>()` is how `vi.mock` types the real module.
					"typescript/consistent-type-imports": ["error", { disallowTypeAnnotations: false }],
					"typescript/unbound-method": "off",
					// Type tests assert on `{}` results deliberately.
					"typescript/no-generated-empty-object-type": "off",
					// Tests hand the API wrongly typed values and call through expected type errors on purpose,
					// read JSON fixtures untyped, and return Vitest's `any` asymmetric matchers.
					"quality/no-chained-type-assertions": "off",
					"typescript/no-explicit-any": "off",
					"typescript/no-unsafe-argument": "off",
					"typescript/no-unsafe-assignment": "off",
					"typescript/no-unsafe-call": "off",
					"typescript/no-unsafe-member-access": "off",
					"typescript/no-unsafe-return": "off",
					// Fixtures write an optional field inline in the literal they hand to the code under test.
					"quality/no-conditional-empty-object-spread": "off",
					// Helpers write arbitrary or malformed objects as input, and stubs ignore the options they receive.
					"quality/no-object-parameters": "off",
					// Type tests annotate a value wider than its literal to check what the API accepts or infers.
					"quality/no-known-value-widening": "off",
					// A helper declared in the `describe` or test that uses it stays beside its only caller.
					"unicorn/consistent-function-scoping": "off",
					// Host-dependent integration tests and assertions on a narrowed union branch on purpose.
					"vitest/no-conditional-expect": "off",
					// `vi.fn(implementation)` takes its types from the implementation; bare `vi.fn()` only records calls.
					"vitest/require-mock-type-parameters": "off",
				},
			},
			{
				// CLI examples and repo scripts print to the terminal.
				files: ["apps/docs/examples/**", "scripts/**", "packages/*/scripts/**"],
				rules: {
					"eslint/no-console": "off",
				},
			},
			{
				// The scripts only Bun runs. Not `scripts/smoke-runtimes`, which Node runs too.
				files: ["scripts/*.mjs"],
				globals: { Bun: "readonly" },
			},
			{
				files: ["apps/docs/**"],
				rules: {
					"react/react-in-jsx-scope": "off",
					"jsx-a11y/prefer-tag-over-role": "off",
				},
			},
		],
	},
	run: {
		tasks: {
			"check:task": "vp check",
		},
	},
	// `pnpm test` runs every project from here.
	test: {
		projects: ["packages/*", "scripts", "apps/docs"],
		tags: testTags,
	},
});
