/** The texts of one searchable item, by weight class. `undefined` entries are skipped. */
export interface SearchItem {
	/** Weighs most, e.g. a command's path, name, and aliases. */
	readonly names: ReadonlyArray<string | undefined>;
	/** Weighs less, e.g. a command's description. */
	readonly descriptions: ReadonlyArray<string | undefined>;
	/** Weighs least, e.g. argument and flag names and descriptions. */
	readonly details: ReadonlyArray<string | undefined>;
}

/**
 * Up to `limit` of the indexed entries whose items match the words of `query`,
 * best first, ties in entry order. Entries that match no word are left out; a
 * `limit` below 1, or `NaN`, returns none.
 */
export type SearchIndex<T> = (query: string, limit: number) => ReadonlyArray<T>;

// Name words outrank description words, which outrank detail words.
const NAME_WEIGHT = 8;
const DESCRIPTION_WEIGHT = 2;
const DETAIL_WEIGHT = 0.5;
// Fractions of an exact match: the same singular form (`keys` and `key`), or the start of a longer word.
const STEM_MATCH = 0.75;
const PREFIX_MATCH = 0.5;
// BM25's usual length normalization: 0 ignores a field's length, 1 divides by it relative to the average.
const LENGTH_NORMALIZATION = 0.75;

/** Strip a plural ending so `keys` and `key` match. */
function stem(word: string): string {
	if (word.length > 4 && word.endsWith("ies")) {
		return `${word.slice(0, -3)}y`;
	}
	if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) {
		return word.slice(0, -1);
	}
	return word;
}

// The `\p{…}` patterns are built on first use: V8 checks a regex literal's property escapes
// when it parses the script, about 4.6 M instructions on every Node start.
let lowerToUpper: RegExp | undefined;
let upperToWord: RegExp | undefined;
let alphanumericRun: RegExp | undefined;

/** Lowercased words; camelCase and any non-alphanumeric character split words. */
function words(text: string): Array<string> {
	lowerToUpper ??= new RegExp(String.raw`(\p{Ll}|\p{N})(\p{Lu})`, "gu");
	upperToWord ??= new RegExp(String.raw`(\p{Lu})(\p{Lu}\p{Ll})`, "gu");
	alphanumericRun ??= new RegExp(String.raw`[\p{L}\p{N}]+`, "gu");
	return (
		text
			.replaceAll(lowerToUpper, "$1 $2")
			.replaceAll(upperToWord, "$1 $2")
			.toLowerCase()
			.match(alphanumericRun) ?? []
	);
}

/** The words of one field of an item, as written and in their singular forms. */
interface Field {
	readonly exact: ReadonlySet<string>;
	readonly stems: ReadonlySet<string>;
}

/** How well a query word matches one field: 1 exactly, then {@link STEM_MATCH}, then {@link PREFIX_MATCH}, else 0. */
function fieldMatch(field: Field, word: string, wordStem: string): number {
	if (field.exact.has(word)) {
		return 1;
	}
	if (field.stems.has(wordStem)) {
		return STEM_MATCH;
	}
	if (wordStem.length < 2) {
		return 0;
	}
	for (const candidate of field.stems) {
		if (candidate.startsWith(wordStem)) {
			return PREFIX_MATCH;
		}
	}
	return 0;
}

/** One indexed entry: its position breaks ties, its weighted fields score it. */
interface IndexedEntry<T> {
	readonly entry: T;
	readonly at: number;
	readonly fields: ReadonlyArray<readonly [weight: number, field: Field]>;
}

/**
 * Build a word search over `entries`, each searched by the item `itemOf` returns for it;
 * a search returns the entries themselves. Words match without case and split at
 * camelCase: as written first, then in their singular form, then by prefix.
 *
 * A query word counts by BM25's inverse document frequency, so a word most
 * items match (`a`, `for`, a group name every item repeats) counts little and
 * a rare one counts much; and a match counts more in a field with fewer words
 * than the average, so a long name does not win by containing every filler
 * word of the query. Scores therefore depend on the whole item list.
 *
 * shortcut: a linear scan with fixed field weights and plural-only stemming;
 * move to an inverted index if query time on large item lists falls short.
 */
export function createSearchIndex<T>(
	entries: ReadonlyArray<T>,
	itemOf: (entry: T) => SearchItem,
): SearchIndex<T> {
	// Generated items repeat their texts (shared flags, templated descriptions), so split each text once.
	const split = new Map<string, ReadonlyArray<string>>();
	const fieldOf = (texts: ReadonlyArray<string | undefined>): Field => {
		const exact = new Set<string>();
		const stems = new Set<string>();
		for (const text of texts) {
			if (!text) {
				continue;
			}
			let found = split.get(text);
			if (found === undefined) {
				split.set(text, (found = words(text)));
			}
			for (const word of found) {
				exact.add(word);
				stems.add(stem(word));
			}
		}
		return { exact, stems };
	};
	const fieldLists = entries.map((entry) => {
		const item = itemOf(entry);
		const fields = [
			[NAME_WEIGHT, fieldOf(item.names)],
			[DESCRIPTION_WEIGHT, fieldOf(item.descriptions)],
			[DETAIL_WEIGHT, fieldOf(item.details)],
		] as const;
		return [entry, fields] as const;
	});
	// Per weight class, over the entries indexed (an `itemOf` may change `entries`); an empty
	// field never matches, so 1 stands in for an average of 0.
	const averageSizeOf = (kind: 0 | 1 | 2) =>
		fieldLists.reduce((sum, [, fields]) => sum + fields[kind][1].exact.size, 0) /
			fieldLists.length || 1;
	const averageSize = [averageSizeOf(0), averageSizeOf(1), averageSizeOf(2)] as const;
	// Each field's weight, lowered for a field with more words than average and raised for one with fewer.
	const indexed = fieldLists.map(([entry, fields], at): IndexedEntry<T> => ({
		entry,
		at,
		fields: ([0, 1, 2] as const).map((kind) => {
			const [weight, field] = fields[kind];
			const relativeSize = field.exact.size / averageSize[kind];
			return [
				weight / (1 - LENGTH_NORMALIZATION + LENGTH_NORMALIZATION * relativeSize),
				field,
			] as const;
		}),
	}));
	return (query, limit) => {
		if (!(limit >= 1)) {
			return [];
		}
		// Summed score of each entry a query word matched so far.
		const totals = new Map<IndexedEntry<T>, number>();
		for (const word of new Set(words(query))) {
			const wordStem = stem(word);
			// One query word at a time, so memory stays one score per entry whatever the query's length.
			const matches: Array<readonly [candidate: IndexedEntry<T>, score: number]> = [];
			for (const candidate of indexed) {
				let score = 0;
				for (const [weight, field] of candidate.fields) {
					score += weight * fieldMatch(field, word, wordStem);
				}
				if (score > 0) {
					matches.push([candidate, score]);
				}
			}
			const rarity = Math.log(1 + (indexed.length - matches.length + 0.5) / (matches.length + 0.5));
			for (const [candidate, score] of matches) {
				totals.set(candidate, (totals.get(candidate) ?? 0) + score * rarity);
			}
		}
		const ranked = [...totals];
		ranked.sort(([a, aTotal], [b, bTotal]) => bTotal - aTotal || a.at - b.at);
		return ranked.slice(0, limit).map(([{ entry }]) => entry);
	};
}

/** The parts of a command {@link commandSearchItem} reads; a Crust command snapshot has them. */
export interface SearchableCommand {
	readonly meta: {
		readonly name: string;
		readonly description?: string | undefined;
		readonly aliases?: ReadonlyArray<string> | undefined;
	};
	readonly args: ReadonlyArray<{
		readonly name: string;
		readonly description?: string | undefined;
	}>;
	readonly flags: Readonly<Record<string, SearchableFlag>>;
}

interface SearchableFlag {
	readonly description?: string | undefined;
	readonly extension?: unknown;
	readonly hidden?: boolean | undefined;
	/** An exclusive group's members, indexed in its place. */
	readonly flags?: Readonly<Record<string, SearchableFlag>> | undefined;
}

function flagDetails(flags: Readonly<Record<string, SearchableFlag>>): Array<string | undefined> {
	return Object.entries(flags).flatMap(([name, flag]) => {
		if (flag.extension !== undefined || flag.hidden === true) {
			return [];
		}
		return flag.flags ? flagDetails(flag.flags) : [name, flag.description];
	});
}

/**
 * The search item of the command at `path`: its path, name, and aliases as
 * names; its description; its argument names and descriptions and those of the
 * listed flags no Extension declares as details.
 */
export function commandSearchItem(
	path: ReadonlyArray<string>,
	command: SearchableCommand,
): SearchItem {
	return {
		names: [...path, command.meta.name, ...(command.meta.aliases ?? [])],
		descriptions: [command.meta.description],
		details: [
			...command.args.flatMap((arg) => [arg.name, arg.description]),
			...flagDetails(command.flags),
		],
	};
}
