import { createFileRoute, notFound } from "@tanstack/react-router";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "fumadocs-ui/components/ui/tabs";
import { HomeLayout } from "fumadocs-ui/layouts/home";
import { T, useGT } from "gt-tanstack-start";
import { Fragment, useCallback, useState } from "react";
import HIGHLIGHTED from "virtual:landing-twoslash";

import { Code } from "@/components/landing/Code";
import Showcase from "@/components/landing/Showcase";
import { homeMessages } from "@/lib/i18n";
import { baseOptions, redirectToPreferredLocale, roadmapUrl, useLocale } from "@/lib/layout.shared";
import { catalogs, i18n, localizedPath } from "@/lib/locales";
import { buildPageMeta, siteConfig } from "@/lib/seo";

// A head link, unlike a side-effect import, keeps the landing theme off docs pages.
import homeCss from "@/components/landing/home.css?url";

// Docs `npm` fences share this group id (source.config.ts), so one selection follows the reader everywhere.
const PACKAGE_MANAGER_GROUP_ID = "package-manager";

// Must match what remarkNpm expands the Quick start scaffold fence to; site.test.ts checks it.
export const SCAFFOLD_COMMANDS = {
	npm: "npx create-crust@latest my-cli",
	pnpm: "pnpm dlx create-crust@latest my-cli",
	yarn: "yarn dlx create-crust@latest my-cli",
	bun: "bun x create-crust@latest my-cli",
};

export const Route = createFileRoute("/{-$lang}/")({
	component: FurnaceHome,
	beforeLoad: (ctx) => redirectToPreferredLocale(ctx),
	loader: ({ params: { lang } }) => {
		if (lang === undefined) {
			return i18n.defaultLanguage;
		}
		const locale = i18n.languages.find((value) => value === lang && value !== i18n.defaultLanguage);
		if (!locale) {
			// oxlint-disable-next-line typescript/only-throw-error -- TanStack Router signals not-found by throwing a plain object.
			throw notFound();
		}
		return locale;
	},
	head: ({ loaderData: locale }) => {
		if (!locale) {
			return {};
		}
		const { meta, links } = buildPageMeta({ canonical: localizedPath("/", locale) });
		return { meta, links: [...links, { rel: "stylesheet", href: homeCss }] };
	},
});

const core = CRUST_MODULES.find(({ slug }) => slug === "core");

export const MODULES = CRUST_MODULES.map(
	({ slug, name: pkg, description: desc, version, heading }) => ({
		slug,
		heading,
		pkg,
		desc,
		version,
		doc: `modules/${slug}`,
	}),
);

function FurnaceHome() {
	const t = useGT();
	const locale = useLocale();
	const messages = homeMessages[locale];
	const catalog = locale === "en" ? undefined : catalogs[locale];
	const [copied, setCopied] = useState<string | null>(null);

	const handleCopy = useCallback((command: string) => {
		void navigator.clipboard.writeText(command);
		setCopied(command);
		setTimeout(() => setCopied(null), 2000);
	}, []);

	return (
		<HomeLayout {...baseOptions(locale)}>
			<div className="furnace-home">
				{/* Hero */}
				<section className="fn-hero-section">
					<a
						href={roadmapUrl}
						target="_blank"
						rel="noopener noreferrer"
						className="fn-mono fn-dev-badge"
					>
						<span className="fn-dev-badge-status">
							{core?.name} v{core?.version}
						</span>
						<span className="fn-dev-badge-sep" />
						<span className="fn-dev-badge-cta">
							{messages.roadmap}
							<span className="fn-dev-badge-arrow" aria-hidden="true">
								→
							</span>
						</span>
					</a>

					<div className="fn-hero-grid">
						{/* Left — text content */}
						<div>
							<h1 className="fn-condensed fn-hero-title">
								<T>Build CLIs agents can use.</T>
							</h1>

							<p
								style={{
									fontSize: 16,
									lineHeight: 1.7,
									color: "var(--fn-dim)",
									maxWidth: 460,
									marginTop: 20,
									fontWeight: 400,
								}}
							>
								{messages.description}
							</p>

							{/* Install — pick a package manager, click the command to copy */}
							<Tabs
								className="fn-install"
								groupId={PACKAGE_MANAGER_GROUP_ID}
								persist
								defaultValue="npm"
							>
								<TabsList className="fn-mono fn-install-tabs" aria-label={t`Package manager`}>
									{Object.keys(SCAFFOLD_COMMANDS).map((manager) => (
										<TabsTrigger key={manager} value={manager} className="fn-install-tab">
											{manager}
										</TabsTrigger>
									))}
								</TabsList>
								{Object.entries(SCAFFOLD_COMMANDS).map(([manager, command]) => (
									<TabsContent key={manager} value={manager} className="fn-install-panel">
										<button
											type="button"
											className="fn-mono fn-install-cmd"
											onClick={() => handleCopy(command)}
										>
											<span style={{ color: "var(--fn-molten)" }}>{">"}</span>
											<span>{command}</span>
											<span
												className="fn-mono"
												style={{
													fontSize: 10,
													color: copied === command ? "var(--fn-molten)" : "var(--fn-dim)",
													marginLeft: 8,
													transition: "color 0.2s",
													letterSpacing: 1,
												}}
											>
												{copied === command ? t`COPIED!` : t`COPY`}
											</span>
										</button>
									</TabsContent>
								))}
							</Tabs>

							<div
								style={{
									marginTop: 20,
									display: "flex",
									gap: 8,
									flexWrap: "wrap",
								}}
							>
								<a href={localizedPath("/docs/quick-start", locale)} className="fn-btn-primary">
									<T>Quick start</T>
								</a>
								<a
									href={siteConfig.discordUrl}
									target="_blank"
									rel="noopener noreferrer"
									className="fn-btn-ghost"
								>
									<T>Join Discord</T>
								</a>
							</div>
						</div>

						{/* Right — code sample */}
						<div className="fn-code">
							<div className="fn-code-header">
								<span>src/cli.ts</span>
								<span>TypeScript</span>
							</div>
							<div className="fn-code-body fn-shiki-container">
								<Code code={HIGHLIGHTED.greet} />
							</div>
						</div>
					</div>
				</section>

				{/* Showcase: real code and real output, driven by scroll */}
				<Showcase messages={messages.showcase} />

				{/* Modules */}
				<section className="fn-content-section">
					<h2 className="fn-eyebrow">{messages.modules}</h2>

					{MODULES.map((m) => (
						<Fragment key={m.pkg}>
							{m.heading && (
								<h3 className="fn-module-heading">{catalog?.headings[m.heading] ?? m.heading}</h3>
							)}
							<a href={localizedPath(`/docs/${m.doc}`, locale)} className="fn-module-row">
								<div className="fn-module-info">
									<code
										className="fn-mono fn-module-name"
										style={{
											fontSize: 14,
											color: "var(--fn-molten)",
											transition: "color 0.2s",
										}}
									>
										{m.pkg}
									</code>
									<span className="fn-badge-version fn-mono">v{m.version}</span>
									<span style={{ fontSize: 13, color: "var(--fn-dim)" }}>
										{catalog?.descriptions[m.slug] ?? m.desc}
									</span>
								</div>
								<span className="fn-module-arrow">→</span>
							</a>
						</Fragment>
					))}
				</section>

				{/* Footer */}
				<footer className="fn-footer">
					<div style={{ display: "flex", alignItems: "center", gap: 8 }}>
						<span className="fn-dot" />
						<span
							className="fn-condensed"
							style={{
								fontSize: 12,
								fontWeight: 700,
								letterSpacing: 3,
								textTransform: "uppercase",
							}}
						>
							Crust
						</span>
					</div>
					<span
						style={{
							fontSize: 11,
							color: "var(--fn-dim)",
							letterSpacing: 1,
						}}
					>
						MIT
					</span>
				</footer>
			</div>
		</HomeLayout>
	);
}
