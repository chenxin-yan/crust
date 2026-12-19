import { defineI18n } from "fumadocs-core/i18n";

import es from "../messages/es/catalog.json" with { type: "json" };
import ja from "../messages/ja/catalog.json" with { type: "json" };
import zhHans from "../messages/zh-Hans/catalog.json" with { type: "json" };

export const i18n = defineI18n({
	languages: ["en", "ja", "es", "zh-Hans"],
	defaultLanguage: "en",
	hideLocale: "default-locale",
	// New English pages can land before the next release.
	fallbackLanguage: "en",
});
export type Locale = (typeof i18n.languages)[number];

type Catalog = {
	descriptions: Record<string, string>;
	headings: Record<string, string>;
	package: string;
	import: string;
	description: string;
};
export const catalogs: Record<Exclude<Locale, "en">, Catalog> = { ja, es, "zh-Hans": zhHans };

export function searchIndexPath(locale: Locale) {
	return `/api/search/${locale}.json`;
}

export function localeFromPath(path: string): Locale {
	return i18n.languages.find((lang) => path === `/${lang}` || path.startsWith(`/${lang}/`)) ?? "en";
}

export function localizedPath(path: string, locale: Locale): string {
	const current = localeFromPath(path);
	const rest = current === "en" ? path : path.slice(current.length + 1);
	return locale === "en" ? rest || "/" : `/${locale}${rest === "/" ? "" : rest}`;
}

export function pageLocale(path: string): Locale {
	return i18n.languages.find((lang) => path.endsWith(`.${lang}.mdx`)) ?? "en";
}
