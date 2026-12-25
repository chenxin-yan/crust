import { createFileRoute, notFound } from "@tanstack/react-router";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "fumadocs-ui/components/ui/tabs";
import { HomeLayout } from "fumadocs-ui/layouts/home";
import { T, useGT } from "gt-tanstack-start";
import { Star } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Sky, Terraces } from "@/components/landing/Horizon";
import { Workbench, CopyButton, Pixel } from "@/components/landing/Workbench";
import { homeMessages, uiMessages } from "@/lib/i18n";
import {
	baseOptions,
	Brand,
	redirectToPreferredLocale,
	roadmapUrl,
	useLocale,
} from "@/lib/layout.shared";
import { i18n, localizedPath } from "@/lib/locales";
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
	component: Home,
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

function Hero() {
	const locale = useLocale();
	const t = useGT();
	const hero = useRef<HTMLElement>(null);
	const canvas = useRef<HTMLCanvasElement>(null);
	const light = useRef<HTMLCanvasElement>(null);
	const toast = useRef<HTMLButtonElement>(null);
	const [showInvite, setShowInvite] = useState(false);
	const [hovered, setHovered] = useState(false);
	const [focused, setFocused] = useState(false);
	useEffect(() => {
		if (!showInvite) {
			return undefined;
		}
		const timer = hovered || focused ? undefined : setTimeout(() => setShowInvite(false), 6000);
		function dismiss(event: KeyboardEvent) {
			if (event.key === "Escape") {
				if (focused) {
					toast.current?.focus({ preventScroll: true });
				}
				setShowInvite(false);
			}
		}
		document.addEventListener("keydown", dismiss);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("keydown", dismiss);
		};
	}, [showInvite, hovered, focused]);
	useEffect(() => {
		let dispose: (() => void) | undefined;
		let cancelled = false;
		async function mount() {
			const { mountBeacon } = await import("@/components/landing/beacon.js");
			if (!cancelled) {
				dispose = mountBeacon(
					hero.current,
					canvas.current,
					light.current,
					toast.current,
					(visible: boolean) => {
						setHovered(false);
						setFocused(false);
						setShowInvite(visible);
					},
				);
			}
		}
		void mount();
		return () => {
			cancelled = true;
			dispose?.();
		};
	}, []);
	return (
		<section className="beacon" ref={hero}>
			<div className="beacon-copy">
				<h1>
					<T>Build CLIs agents can use.</T>
				</h1>
				<p>{homeMessages[locale].description}</p>
				<CopyButton command text="npm create crust@latest" />
			</div>
			<div className="beacon-scene">
				<Sky />
				<canvas ref={canvas} aria-hidden="true" />
				<canvas ref={light} hidden aria-hidden="true" />
				<button
					type="button"
					ref={toast}
					aria-label={t`Make the toast jump`}
					aria-expanded={showInvite}
				/>
				{showInvite && (
					<a
						className="star-invite"
						href={siteConfig.githubUrl}
						target="_blank"
						rel="noopener noreferrer"
						onMouseEnter={() => setHovered(true)}
						onMouseLeave={() => setHovered(false)}
						onFocus={() => setFocused(true)}
						onBlur={() => setFocused(false)}
						onClick={() => setShowInvite(false)}
					>
						<Star size={18} fill="currentColor" aria-hidden="true" />
						<span>
							<T>Star me on GitHub!</T>
						</span>
						{CRUST_GITHUB_STARS !== null && (
							<strong>{CRUST_GITHUB_STARS.toLocaleString(locale)}</strong>
						)}
					</a>
				)}
			</div>
		</section>
	);
}

function Home() {
	const locale = useLocale();
	const options = baseOptions(locale);
	const t = useGT();
	const docs = (path: string) => localizedPath("/docs/" + path, locale);
	return (
		<HomeLayout
			className="crust-home"
			{...options}
			links={options.links?.map((link) => ({ ...link, on: "all" }))}
		>
			<Hero />
			<div className="landing-content">
				<Terraces />
				<Workbench />
				<section className="landing-section">
					<div className="landing-frame landing-row">
						<h2>
							<T>Distribution</T>
						</h2>
						<a href={docs("guide/build-and-distribution")}>
							<T>Build guide</T> →
						</a>
					</div>
					<div className="harbor" aria-hidden="true" />
					<div className="landing-frame formats">
						<article>
							<Pixel name="package" />
							<div>
								<h3>
									<T>JavaScript package</T>
								</h3>
								<p>
									<T>Publish to npm for users who have Node.js or Bun.</T>
								</p>
							</div>
						</article>
						<article>
							<Pixel name="binary" />
							<div>
								<h3>
									<T>Bundled executable</T>
								</h3>
								<p>
									<T>Ship one executable per platform with Node.js or Bun built in.</T>
								</p>
							</div>
						</article>
						<article>
							<Pixel name="native" />
							<div>
								<h3>
									<T>Native executable</T>{" "}
									<small>
										<T>Coming soon</T>
									</small>
								</h3>
								<p>
									<T>Compile TypeScript to machine code with scriptc.</T>
								</p>
							</div>
						</article>
					</div>
				</section>
				<section className="landing-section landing-alt">
					<div className="get-started landing-frame">
						<div>
							<h2>
								<T>Create a project</T>
							</h2>
							<a href={docs("quick-start")}>
								<T>Getting started</T> →
							</a>
						</div>
						<Tabs
							className="install-tabs"
							groupId={PACKAGE_MANAGER_GROUP_ID}
							persist
							defaultValue="npm"
						>
							<TabsList aria-label={t`Package manager`}>
								{Object.keys(SCAFFOLD_COMMANDS).map((manager) => (
									<TabsTrigger key={manager} value={manager}>
										{manager}
									</TabsTrigger>
								))}
							</TabsList>
							{Object.entries(SCAFFOLD_COMMANDS).map(([manager, command]) => (
								<TabsContent key={manager} value={manager}>
									<CopyButton command text={command} />
								</TabsContent>
							))}
						</Tabs>
					</div>
				</section>
				<footer className="landing-frame">
					<div className="landing-row">
						<Brand />
						<nav>
							<a href={docs("quick-start")}>{uiMessages[locale].docs}</a>
							<a href={roadmapUrl}>{uiMessages[locale].roadmap}</a>
							<a href={siteConfig.discordUrl}>Discord</a>
							<a href={siteConfig.githubUrl} className="star-link">
								<Star size={16} aria-hidden="true" />
								<T>Star on GitHub</T>
							</a>
						</nav>
					</div>
				</footer>
			</div>
		</HomeLayout>
	);
}
