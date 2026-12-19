// Shared SEO configuration for CrustJS docs
import type { JSX } from "react";

import { homeMessages } from "./i18n.ts";
import { i18n, localeFromPath, localizedPath } from "./locales.ts";

type HeadMeta = Array<JSX.IntrinsicElements["meta"]>;
type HeadScript = JSX.IntrinsicElements["script"];

export const siteConfig = {
	name: "CrustJS",
	siteName: homeMessages.en.siteName,
	siteUrl: "https://crustjs.com",
	titleTemplate: () => homeMessages.en.title,
	defaultDescription: "A TypeScript CLI framework with composable modules for humans and agents.",
	twitterCard: "summary_large_image" as const,
	githubUrl: "https://github.com/chenxin-yan/crust",
	npmUrl: "https://www.npmjs.com/package/crustjs",
	discordUrl: "https://discord.gg/sQF8hdN6Ht",
};

/** Build absolute URL from a path */
export function absoluteUrl(path: string): string {
	return new URL(path, siteConfig.siteUrl).href;
}

/** Generate standard meta tags for a page */
export function buildPageMeta({
	title,
	description,
	canonical,
}: {
	title?: string;
	description?: string;
	canonical?: string;
}) {
	const home = homeMessages[localeFromPath(canonical ?? "/")];
	const resolvedTitle = title ? `${title} | ${home.siteName}` : home.title;
	const resolvedDescription = description ?? home.description;
	const resolvedCanonical = canonical ? absoluteUrl(canonical) : undefined;
	const image = absoluteUrl("/social.png");
	const meta: HeadMeta = [
		{ title: resolvedTitle },
		{ name: "description", content: resolvedDescription },
		// Open Graph
		{ property: "og:type", content: "website" },
		{ property: "og:site_name", content: home.siteName },
		{ property: "og:title", content: resolvedTitle },
		{ property: "og:description", content: resolvedDescription },
		{ property: "og:image", content: image },
		{ property: "og:image:width", content: "1200" },
		{ property: "og:image:height", content: "630" },
		{ property: "og:image:alt", content: home.siteName },
		// Twitter
		{ name: "twitter:card", content: siteConfig.twitterCard },
		{ name: "twitter:title", content: resolvedTitle },
		{ name: "twitter:description", content: resolvedDescription },
		{ name: "twitter:image", content: image },
		{ name: "twitter:image:alt", content: home.siteName },
	];

	const links: Array<{ rel: string; href: string; hrefLang?: string }> = [];
	if (canonical && resolvedCanonical) {
		meta.push({ property: "og:url", content: resolvedCanonical });
		links.push({ rel: "canonical", href: resolvedCanonical });
		for (const lang of i18n.languages) {
			links.push({
				rel: "alternate",
				hrefLang: lang,
				href: absoluteUrl(localizedPath(canonical, lang)),
			});
		}
	}

	return { meta, links };
}

/** JSON-LD structured data for the site root */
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
