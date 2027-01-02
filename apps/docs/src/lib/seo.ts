import type { JSX } from "react";

import { homeMessages } from "./i18n.ts";
import { i18n, localeFromPath, localizedPath } from "./locales.ts";

type HeadMeta = Array<JSX.IntrinsicElements["meta"]>;
type HeadScript = JSX.IntrinsicElements["script"];

export const siteConfig = {
	name: "Crust",
	siteName: homeMessages.en.siteName,
	siteUrl: "https://crustjs.com",
	defaultTitle: homeMessages.en.title,
	defaultDescription: homeMessages.en.description,
	githubUrl: "https://github.com/chenxin-yan/crust",
	npmUrl: "https://www.npmjs.com/package/crustjs",
	discordUrl: "https://discord.gg/sQF8hdN6Ht",
};

export function absoluteUrl(path: string): string {
	return new URL(path, siteConfig.siteUrl).href;
}

export function buildPageMeta({
	title,
	description,
	canonical,
}: {
	title?: string;
	description?: string;
	canonical: string;
}) {
	const locale = localeFromPath(canonical);
	const home = homeMessages[locale];
	const resolvedTitle = title ? `${title} | ${home.siteName}` : home.title;
	const resolvedDescription = description ?? home.description;
	const resolvedCanonical = absoluteUrl(canonical);
	// Keep the main artwork within a square crop for Open Graph. X has a dedicated wide card.
	const openGraphImage = absoluteUrl("/social.png?v=compact");
	const wideImage = absoluteUrl("/social-split.png");
	const imageAlt = "Crust: Build CLIs agents can use. A smiling slice of toast beside a terminal.";
	const meta: HeadMeta = [
		{ title: resolvedTitle },
		{ name: "description", content: resolvedDescription },
		// Open Graph
		{ property: "og:type", content: "website" },
		{ property: "og:url", content: resolvedCanonical },
		{ property: "og:site_name", content: home.siteName },
		{ property: "og:title", content: resolvedTitle },
		{ property: "og:description", content: resolvedDescription },
		{ property: "og:image", content: openGraphImage },
		{ property: "og:image:type", content: "image/png" },
		{ property: "og:image:width", content: "1200" },
		{ property: "og:image:height", content: "630" },
		{ property: "og:image:alt", content: imageAlt },
		// Twitter
		{ name: "twitter:card", content: "summary_large_image" },
		{ name: "twitter:title", content: resolvedTitle },
		{ name: "twitter:description", content: resolvedDescription },
		{ name: "twitter:image", content: wideImage },
		{ name: "twitter:image:alt", content: imageAlt },
	];
	const links = [
		{ rel: "canonical", href: resolvedCanonical },
		{
			rel: "describedby",
			href: absoluteUrl(locale === "en" ? "/llms.txt" : `/llms.txt?lang=${locale}`),
		},
		...(localizedPath(canonical, "en").startsWith("/docs")
			? [{ rel: "alternate", type: "text/markdown", href: `${resolvedCanonical}.md` }]
			: []),
		...i18n.languages.map((lang) => ({
			rel: "alternate",
			hrefLang: lang,
			href: absoluteUrl(localizedPath(canonical, lang)),
		})),
	];

	return { meta, links };
}

export function buildSiteJsonLd(): Array<HeadScript> {
	return [
		{
			type: "application/ld+json",
			children: JSON.stringify({
				"@context": "https://schema.org",
				"@type": "Organization",
				name: siteConfig.name,
				url: siteConfig.siteUrl,
				logo: absoluteUrl("/web-app-manifest-512x512.png"),
				sameAs: [siteConfig.githubUrl, siteConfig.npmUrl, siteConfig.discordUrl],
			}),
		},
		{
			type: "application/ld+json",
			children: JSON.stringify({
				"@context": "https://schema.org",
				"@type": "WebSite",
				name: siteConfig.siteName,
				url: siteConfig.siteUrl,
				description: siteConfig.defaultDescription,
			}),
		},
		{
			type: "application/ld+json",
			children: JSON.stringify({
				"@context": "https://schema.org",
				"@type": "SoftwareSourceCode",
				name: siteConfig.name,
				description: siteConfig.defaultDescription,
				url: siteConfig.siteUrl,
				codeRepository: siteConfig.githubUrl,
				programmingLanguage: "TypeScript",
				runtimePlatform: ["Bun", "Node.js"],
				license: "https://opensource.org/licenses/MIT",
			}),
		},
	];
}
