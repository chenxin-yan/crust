/**
 * `text` as a Markdown code span, for a name that may hold backticks: fenced by one backtick more
 * than its longest run of them, and padded with a space on each side, which CommonMark strips, when
 * `text` starts or ends with a backtick or with spaces on both ends it would lose.
 */
export function markdownCodeSpan(text: string): string {
	const fence = "`".repeat(longestBacktickRun(text) + 1);
	const pad = /^`|`$|^ .*[^ ].* $/s.test(text) ? " " : "";
	return fence + pad + text + pad + fence;
}

/**
 * `text` as a fenced Markdown code block, for lines to keep as written: fenced by one backtick more
 * than its longest run of them, and by at least three.
 */
export function markdownCodeBlock(text: string): string {
	const fence = "`".repeat(Math.max(2, longestBacktickRun(text)) + 1);
	return `${fence}\n${text}\n${fence}`;
}

function longestBacktickRun(text: string): number {
	// A loop, not `Math.max(...runs)`: a long body has more runs than a call takes arguments.
	let longest = 0;
	for (const [run] of text.matchAll(/`+/g)) {
		longest = Math.max(longest, run.length);
	}
	return longest;
}

/**
 * A flag's spellings for Markdown, each a code span: `` `-o`, `--output <file>` ``. The value name
 * goes on the last spelling, and only when it differs from the type: the Markdown renderers print
 * the type beside the spellings, so `--level <string>` would say it twice. Takes a documented flag
 * (`DocumentationFlag` from `@crustjs/core/tooling`) as it is.
 */
export function markdownFlagSpellings(flag: {
	readonly spellings: ReadonlyArray<string>;
	readonly valueName?: string | undefined;
	readonly type: string;
}): string {
	const value =
		flag.valueName === undefined || flag.valueName === flag.type ? "" : ` <${flag.valueName}>`;
	return flag.spellings
		.map((spelling, index, all) =>
			markdownCodeSpan(index === all.length - 1 ? spelling + value : spelling),
		)
		.join(", ");
}
