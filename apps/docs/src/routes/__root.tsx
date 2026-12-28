import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { RootProvider } from "fumadocs-ui/provider/tanstack";
import { useSetLocale } from "gt-tanstack-start";
import type { ReactNode } from "react";
import { lazy, useEffect } from "react";

import { listenForFaults } from "@/lib/analytics";
import { uiMessages } from "@/lib/i18n";
import { useLocale } from "@/lib/layout.shared";
import { i18n } from "@/lib/locales";
import { buildSiteJsonLd, siteConfig } from "@/lib/seo";

import appCss from "@/styles/app.css?url";

const SearchDialog = lazy(() => import("@/components/search-dialog"));
const siteScripts = buildSiteJsonLd();
const locales = i18n.languages.map((locale) => ({
	locale,
	name: new Intl.DisplayNames(locale, { type: "language" }).of(locale) ?? locale,
}));

export const Route = createRootRoute({
	head: () => ({
		meta: [
			{
				// oxlint-disable-next-line unicorn/text-encoding-identifier-case -- HTML's `<meta charset>` takes `utf-8`, not the Node spelling.
				charSet: "utf-8",
			},
			{
				name: "viewport",
				content: "width=device-width, initial-scale=1",
			},
			{ title: siteConfig.defaultTitle },
			{ name: "description", content: siteConfig.defaultDescription },
		],
		scripts: siteScripts,
		links: [
			{
				rel: "preload",
				as: "font",
				type: "font/woff2",
				href: "/fonts/manrope-latin-wght-normal.woff2",
				crossOrigin: "anonymous",
			},
			{
				rel: "preload",
				as: "font",
				type: "font/woff2",
				href: "/fonts/space-grotesk-latin-700-normal.woff2",
				crossOrigin: "anonymous",
			},
			{ rel: "stylesheet", href: appCss },
			{ rel: "icon", type: "image/x-icon", href: "/favicon.ico" },
			{ rel: "icon", type: "image/png", sizes: "96x96", href: "/favicon-96x96.png" },
			{
				rel: "icon",
				type: "image/svg+xml",
				sizes: "any",
				href: "/crust.svg",
			},
			{
				rel: "apple-touch-icon",
				sizes: "180x180",
				href: "/apple-touch-icon.png",
			},
			{ rel: "manifest", href: "/site.webmanifest" },
		],
	}),
	component: RootComponent,
});

function RootComponent() {
	useEffect(listenForFaults, []);
	return (
		<RootDocument>
			<Outlet />
		</RootDocument>
	);
}

function RootDocument({ children }: { children: ReactNode }) {
	const locale = useLocale();
	const setLocale = useSetLocale();

	return (
		<html lang={locale} suppressHydrationWarning>
			<head>
				<HeadContent />
			</head>
			<body className="flex flex-col min-h-screen">
				<RootProvider
					search={{ SearchDialog, preload: false }}
					i18n={{
						locale,
						locales,
						translations: uiMessages[locale],
						onLocaleChange: setLocale,
					}}
				>
					{children}
				</RootProvider>
				<Scripts />
			</body>
		</html>
	);
}
