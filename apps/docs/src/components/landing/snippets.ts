// Type-checked samples covered by the Twoslash tests. Only the toast example ships on the landing page.
export const SNIPPET_SOURCES = {
	toast: { file: "examples/landing/toast.ts", lang: "typescript" },
	greet: { file: "examples/landing/greet.ts", lang: "typescript" },
	app: { file: "examples/landing/app.ts", lang: "typescript" },
	typed: { file: "examples/landing/inputs.ts", lang: "typescript" },
	schema: { file: "examples/landing/schema.ts", lang: "typescript" },
	contexts: { file: "examples/landing/contexts.ts", lang: "typescript" },
	json: { file: "examples/landing/json.ts", lang: "typescript" },
	// The create-crust template's package.json, cropped to what `crust build` reads.
	build: { file: "examples/landing/package.json", lang: "json" },
} as const satisfies Record<string, { file: string; lang: "typescript" | "json" }>;
