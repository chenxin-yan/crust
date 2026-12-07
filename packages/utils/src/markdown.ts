/**
 * `text` as a Markdown code span, for a name that may hold backticks: fenced by one backtick more
 * than its longest run of them, and padded with a space on each side, which CommonMark strips, when
 * `text` starts or ends with a backtick or with spaces on both ends it would lose.
 */
export function markdownCodeSpan(text: string): string {
	const fence = "`".repeat(Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length)) + 1);
	const pad = /^`|`$|^ .*[^ ].* $/s.test(text) ? " " : "";
	return fence + pad + text + pad + fence;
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
