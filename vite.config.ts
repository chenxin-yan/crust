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
			typeAware: true,
			typeCheck: true,
			reportUnusedDisableDirectives: "deny",
		},
		plugins: ["unicorn", "typescript", "oxc", "import", "promise", "node"],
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
			// The preset's `quality/no-reflect-apply` and `quality/no-reflect-get` ban the other `Reflect` reads.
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
			"unicorn/consistent-function-scoping": "off",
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
			"vitest/expect-expect": ["error", { assertFunctionNames: ["expect", "expect*"] }],
			// Setup hooks assert that their fixtures built.
			"vitest/no-standalone-expect": [
				"error",
				{ additionalTestBlockFunctions: ["beforeAll", "beforeEach", "afterEach", "afterAll"] },
			],

			// Under `noUncheckedIndexedAccess` a proven index has no spelling but `!`; a guard would be unreachable.
			"typescript/no-non-null-assertion": "off",
			// Platform classes such as `URL`, `Response` and `FormData` have no other check.
			"@nkzw/no-instanceof": "off",
			// An omitted key and an `undefined` one differ for consumers under `exactOptionalPropertyTypes`.
			"quality/no-conditional-empty-object-spread": "off",
			// User-defined values and JSON Schema pass through the framework untyped; `unknown` and `object` are their honest types.
			"quality/no-known-value-widening": "off",
			"quality/no-object-parameters": "off",
			"quality/no-unknown-returns": "off",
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
					"**/tests/**",
				],
				rules: {
					// Fixtures are CLI programs whose output the tests read.
					"eslint/no-console": "off",
					"eslint/no-new": "off",
					"eslint/no-shadow": "off",
					// Tests spy on and enumerate a module's exports through its namespace.
					"import/no-namespace": "off",
					// `importOriginal<typeof import("...")>()` is how `vi.mock` types the real module.
					"typescript/consistent-type-imports": ["error", { disallowTypeAnnotations: false }],
					"typescript/unbound-method": "off",
					// Type tests assert on `{}` results deliberately.
					"typescript/no-generated-empty-object-type": "off",
					// Tests hand the API wrongly typed values on purpose, and Vitest's asymmetric matchers are `any`.
					"quality/no-chained-type-assertions": "off",
					"typescript/no-explicit-any": "off",
					"typescript/no-unsafe-argument": "off",
					"typescript/no-unsafe-assignment": "off",
					"typescript/no-unsafe-call": "off",
					"typescript/no-unsafe-member-access": "off",
					"typescript/no-unsafe-return": "off",
					// Host-dependent integration tests and assertions on a narrowed union branch on purpose.
					"vitest/no-conditional-expect": "off",
					// `vi.fn(implementation)` takes its types from the implementation.
					"vitest/require-mock-type-parameters": "off",
				},
			},
			{
				// CLI examples and repo scripts print to the terminal.
				files: ["apps/docs/examples/**", "scripts/**", "packages/*/scripts/**"],
				globals: { Bun: "readonly" },
				rules: {
					"eslint/no-console": "off",
				},
			},
			{
				files: ["apps/docs/**"],
				plugins: ["react", "jsx-a11y"],
				env: {
					browser: true,
				},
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
