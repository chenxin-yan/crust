import { notFound, redirect } from "@tanstack/react-router";
import { createServerOnlyFn } from "@tanstack/react-start";
import { getRequestUrl } from "@tanstack/react-start/server";
import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";
import { getLocale, T, useLocale as useGTLocale } from "gt-tanstack-start";

import { uiMessages } from "./i18n";
import { i18n, localizedPath } from "./locales";
import type { Locale } from "./locales";
import { siteConfig } from "./seo";

/** GitHub Project tracking what ships next; linked from the nav and the landing footer. */
export const roadmapUrl = "https://github.com/users/chenxin-yan/projects/10";

export function DiscordIcon() {
	return (
		<svg role="img" viewBox="0 0 24 24" fill="currentColor" width={20} height={20}>
			<title>Discord</title>
			<path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.333-.947 2.418-2.157 2.418z" />
		</svg>
	);
}

function siteLocale(locale: string): Locale {
	return i18n.languages.find((lang) => lang === locale) ?? i18n.defaultLanguage;
}

export function useLocale() {
	return siteLocale(useGTLocale());
}

// Router search params have already been parsed and can lose repeated keys or integer precision.
const requestSearch = createServerOnlyFn(() => getRequestUrl().search);

// GT negotiates an unprefixed request, but Fumadocs selects its page tree from the URL.
export function redirectToPreferredLocale({
	params,
	location,
}: {
	params: { lang?: string };
	location: { pathname: string };
}) {
	if (!import.meta.env.SSR || params.lang !== undefined) {
		return;
	}
	const locale = siteLocale(getLocale());
	if (locale !== i18n.defaultLanguage) {
		redirect({
			throw: true,
			href: localizedPath(location.pathname, locale) + requestSearch(),
			headers: { "Cache-Control": "private, no-store" },
		});
	}
}

export function routeLocale(lang: string | undefined): Locale {
	if (lang === undefined) {
		return i18n.defaultLanguage;
	}
	const locale = i18n.languages.find((value) => value === lang && value !== i18n.defaultLanguage);
	if (!locale) {
		// oxlint-disable-next-line typescript/only-throw-error -- TanStack Router signals not-found by throwing a plain object.
		throw notFound();
	}
	return locale;
}

export function WebsitePrivacyLink() {
	return (
		<a href={localizedPath("/privacy", useLocale())}>
			<T>Website privacy</T>
		</a>
	);
}

export function Brand() {
	return (
		<span className="crust-brand">
			<img src="/crust.svg" alt="" width={22} height={22} />
			<svg aria-hidden="true" width="66" height="16" viewBox="0 0 66 16">
				<use href="/crust-wordmark.svg#letters" />
			</svg>
			<span className="sr-only">Crust</span>
		</span>
	);
}

export function baseOptions(locale: Locale): BaseLayoutProps {
	const messages = uiMessages[locale];
	return {
		nav: {
			url: localizedPath("/", locale),
			title: <Brand />,
		},
		links: [
			{
				text: messages.docs,
				url: localizedPath("/docs", locale),
				active: "nested-url",
				on: "nav",
			},
			{
				text: messages.roadmap,
				url: roadmapUrl,
				active: "url",
				on: "nav",
				external: true,
			},
			{
				type: "icon",
				label: "Discord",
				icon: <DiscordIcon />,
				text: "Discord",
				url: siteConfig.discordUrl,
				external: true,
			},
		],
		githubUrl: siteConfig.githubUrl,
	};
}
