// Site labels are code-owned constants, never stack strings or page names.
export const docsSites = [
	"docs_home",
	"docs_content",
	"docs_workbench",
	"docs_navigation",
	"docs_search",
	"docs_results",
	"docs_markdown",
	"docs_index",
	"docs_loader",
] as const;
type DocsSite = (typeof docsSites)[number];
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
	if (
		!("message" in error && "stack" in error && "name" in error) ||
		typeof error.message !== "string" ||
		typeof error.stack !== "string"
	) {
		return undefined;
	}
	const type =
		Object.getPrototypeOf(error) === TypeError.prototype
			? "TypeError"
			: Object.getPrototypeOf(error) === ReferenceError.prototype
				? "ReferenceError"
				: Object.getPrototypeOf(error) === RangeError.prototype
					? "RangeError"
					: undefined;
	if (!type || "code" in error || "cause" in error || error.name !== type) {
		return undefined;
	}
	const header = `${type}: ${error.message}\n`;
	if (!error.stack?.startsWith(header)) {
		return undefined;
	}
	const frame = error.stack.slice(header.length).split("\n", 1)[0]?.trim();
	const match = /^at (?:async )?(?:([^ (]+) \()?(.+):(\d+):(\d+)\)?$/.exec(frame ?? "");
	if (!match) {
		return undefined;
	}
	const [, name, file, line, column] = match;
	for (const [code, site] of owners) {
		if (site.file !== file) {
			continue;
		}
		if (file.includes("?") || file.includes("#")) {
			return undefined;
		}
		const row = Number(line);
		const col = Number(column);
		if (!Number.isSafeInteger(row) || !Number.isSafeInteger(col) || row < 1 || col < 1) {
			return undefined;
		}
		if (typeof window === "undefined") {
			// Worker frames have no readable source. Require a named, registered
			// handler and its own module, not a minified or anonymous frame.
			if (
				!name ||
				site.owner.name !== name ||
				!["serveDocsText", "serveSearchIndex", "loadDocument"].includes(name)
			) {
				continue;
			}
		} else {
			// Only re-read a known public production module, never a URL supplied
			// by the error. Mixed chunks include dependencies with similar names.
			const url = new URL(site.file);
			if (url.origin !== "https://crustjs.com" || !url.pathname.startsWith("/assets/")) {
				return undefined;
			}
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
			const lines = source.split("\n");
			const current = lines[row - 1];
			if (!current || col > current.length) {
				return undefined;
			}
			const offset = lines.slice(0, row - 1).reduce((n, s) => n + s.length + 1, 0) + col - 1;
			const body = Function.prototype.toString.call(site.owner);
			const start = source.indexOf(body);
			if (
				start < 0 ||
				offset < start ||
				offset >= start + body.length ||
				source.lastIndexOf(body) !== start
			) {
				continue;
			}
		}
		return { code, type, line: row, column: col };
	}
	return undefined;
}
