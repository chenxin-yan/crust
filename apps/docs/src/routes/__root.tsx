import { createRootRoute, HeadContent, Outlet, Scripts, useNavigate } from "@tanstack/react-router";
import { RootProvider } from "fumadocs-ui/provider/tanstack";
import type { ReactNode } from "react";

import { uiMessages } from "@/lib/i18n";
import { useLocale } from "@/lib/layout.shared";
import { i18n, localizedPath } from "@/lib/locales";
import { buildSiteJsonLd, siteConfig } from "@/lib/seo";

import appCss from "@/styles/app.css?url";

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
			{ title: siteConfig.titleTemplate() },
			{ name: "description", content: siteConfig.defaultDescription },
		],
		scripts: siteScripts,
		links: [
			{ rel: "stylesheet", href: appCss },
			{
				rel: "icon",
				type: "image/png",
				href: "/favicon-96x96.png",
				sizes: "96x96",
			},
			{ rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
			{ rel: "shortcut icon", href: "/favicon.ico" },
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
	return (
		<RootDocument>
			<Outlet />
		</RootDocument>
	);
}

function RootDocument({ children }: { children: ReactNode }) {
	const locale = useLocale();
	const navigate = useNavigate();

	return (
		<html lang={locale} suppressHydrationWarning>
			<head>
				<HeadContent />
			</head>
			<body className="flex flex-col min-h-screen">
				<RootProvider
					i18n={{
						locale,
						locales,
						translations: uiMessages[locale],
						onLocaleChange(next) {
							const lang = i18n.languages.find((value) => value === next);
							if (!lang) {
								return;
							}
							const { pathname, hash } = window.location;
							void navigate({
								to: localizedPath(pathname, lang),
								search: true,
								hash: hash.slice(1),
							});
						},
					}}
				>
					{children}
				</RootProvider>
				<Scripts />
			</body>
		</html>
	);
}
