import { firstFrame, containsFrame } from "../../../../packages/crust/src/owned-frame.ts";

// Site labels are code-owned constants, never stack strings or page names.
export const docsSites = [
	"docs_home",
	"docs_content",
	"docs_workbench",
	"docs_navigation",
	"docs_search",
	"docs_results",
	"docs_markdown",
	"docs_render_markdown",
	"docs_loader",
] as const;
type DocsSite = (typeof docsSites)[number];
export const workerHandlers: Partial<Record<DocsSite, string>> = {
	docs_loader: "loadDocument",
	docs_markdown: "serveDocsText",
	docs_render_markdown: "renderMarkdown",
};
export type Fault =
	| {
			code: DocsSite;
			type: "TypeError" | "ReferenceError" | "RangeError";
			line: number;
			column: number;
	  }
	| { code: "docs_missing_page"; type: "Error" };

const owners = new Map<DocsSite, { file: string; owner: CallableFunction }>();
const tagged = new WeakSet();
const seen = new WeakSet();
const checkedPositions = new Set<string>();

export function ownSite<T extends CallableFunction>(code: DocsSite, file: string, owner: T): T {
	// Workers may omit import.meta.url. Bind to the registration frame in
	// the deployed module, never to a location supplied by the exception.
	const caller =
		file ||
		new Error().stack
			?.split("\n", 3)[2]
			?.trim()
			.match(/^at (?:.* \()?([^()]+):\d+:\d+\)?$/)?.[1];
	if (caller) {
		owners.set(code, { file: caller, owner });
	}
	return owner;
}

// For a specific internal invariant only. Never mark an error caught from a dependency.
export function missingPage(message: string) {
	const error = new Error(message);
	tagged.add(error);
	return error;
}

/** Match only a native exception's first frame, never callers further down the stack. */
export async function identifyFault(error: unknown): Promise<Fault | undefined> {
	if (typeof error !== "object" || !error || seen.has(error)) {
		return undefined;
	}
	seen.add(error);
	if (tagged.has(error)) {
		return { code: "docs_missing_page", type: "Error" };
	}
	const frame = firstFrame(error);
	if (!frame) {
		return undefined;
	}
	const { file, name, type, line, column } = frame;
	const candidates = [...owners].filter(([, site]) => site.file === file);
	if (!candidates.length) {
		return undefined;
	}
	if (typeof window === "undefined") {
		// Worker source isn't available at runtime. Match only the exact
		// unminified handler name in the module that registered it.
		if (!name) {
			return undefined;
		}
		const matches = candidates.filter(
			([code, site]) => workerHandlers[code] === name && site.owner.name === name,
		);
		const match = matches[0];
		return matches.length === 1 && match ? { code: match[0], type, line, column } : undefined;
	}
	const site = candidates[0]?.[1];
	if (!site) {
		return undefined;
	}
	// Never fetch a URL from the error. Check only the registered script.
	const url = new URL(site.file);
	if (url.origin !== "https://crustjs.com" || !url.pathname.startsWith("/assets/")) {
		return undefined;
	}
	// Bound source lookups per page even if an error loop creates fresh Error objects.
	const key = `${file}:${line}:${column}:${type}`;
	if (checkedPositions.has(key) || checkedPositions.size >= 32) {
		return undefined;
	}
	checkedPositions.add(key);
	const response = await fetch(site.file, {
		credentials: "omit",
		redirect: "error",
		referrerPolicy: "no-referrer",
		cache: "force-cache",
		signal: AbortSignal.timeout(1500),
	});
	if (!response.ok) {
		return undefined;
	}
	const source = await response.text();
	const matches = candidates.filter(([, candidate]) =>
		containsFrame(source, candidate.owner, frame),
	);
	const match = matches[0];
	return matches.length === 1 && match ? { code: match[0], type, line, column } : undefined;
}
