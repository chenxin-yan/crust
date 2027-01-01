import { createFileRoute } from "@tanstack/react-router";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "fumadocs-ui/components/ui/tabs";
import { HomeLayout } from "fumadocs-ui/layouts/home";
import { T, useGT } from "gt-tanstack-start";
import { useEffect, useRef } from "react";

import { Benchmarks } from "@/components/landing/Benchmarks";
import { Sky, Terraces } from "@/components/landing/Horizon";
import { Pixel } from "@/components/landing/Pixel";
import { Workbench, CopyButton } from "@/components/landing/Workbench";
import { usePageAnalytics } from "@/lib/analytics";
import { homeMessages, uiMessages } from "@/lib/i18n";
import {
	baseOptions,
	Brand,
	redirectToPreferredLocale,
	roadmapUrl,
	routeLocale,
	useLocale,
	WebsitePrivacyLink,
} from "@/lib/layout.shared";
import { localizedPath } from "@/lib/locales";
import { buildPageMeta, siteConfig } from "@/lib/seo";

// A head link, unlike a side-effect import, keeps the landing theme off docs pages.
import homeCss from "@/components/landing/home.css?url";

// Docs `npm` fences share this group id (source.config.ts), so one selection follows the reader everywhere.
const PACKAGE_MANAGER_GROUP_ID = "package-manager";

// Keep the scaffold commands in sync with Quick start (checked by site.test.ts).
export const SCAFFOLD_COMMANDS = {
	npm: "npm create crust@latest my-cli",
	pnpm: "pnpm create crust@latest my-cli",
	yarn: "yarn create crust my-cli",
	bun: "bun create crust@latest my-cli",
};

export const Route = createFileRoute("/{-$lang}/")({
	component: Home,
	beforeLoad: (ctx) => redirectToPreferredLocale(ctx),
	loader: ({ params }) => routeLocale(params.lang),
	head: ({ loaderData: locale }) => {
		if (!locale) {
			return {};
		}
		const { meta, links } = buildPageMeta({ canonical: localizedPath("/", locale) });
		return { meta, links: [...links, { rel: "stylesheet", href: homeCss }] };
	},
});

function Hero({ guide }: { guide: React.RefObject<HTMLDivElement | null> }) {
	const locale = useLocale();
	const t = useGT();
	const hero = useRef<HTMLElement>(null);
	const canvas = useRef<HTMLCanvasElement>(null);
	const light = useRef<HTMLCanvasElement>(null);
	const toast = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		let dispose: (() => void) | undefined;
		let cancelled = false;
		async function mount() {
			const { mountBeacon } = await import("@/components/landing/lighthouse-scene.js");
			if (!cancelled) {
				dispose = mountBeacon(
					hero.current,
					canvas.current,
					light.current,
					toast.current,
					guide.current,
				);
			}
		}
		void mount();
		return () => {
			cancelled = true;
			dispose?.();
		};
	}, [guide]);
	return (
		<section className="beacon" ref={hero}>
			<div className="beacon-copy">
				<h1>
					<T>Build CLIs agents can use.</T>
				</h1>
				<p>{homeMessages[locale].description}</p>
				<CopyButton text="npm create crust@latest" placement="hero" />
			</div>
			<div className="beacon-scene">
				<Sky />
				<canvas ref={canvas} aria-hidden="true" />
				<canvas ref={light} hidden aria-hidden="true" />
				<button type="button" ref={toast} aria-label={t`Make the toast jump`} />
			</div>
		</section>
	);
}

function Home() {
	usePageAnalytics("/");
	const guide = useRef<HTMLDivElement>(null);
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
			<Hero guide={guide} />
			<div className="landing-content">
				<Terraces />
				<Workbench guide={guide} />
				<Benchmarks />
				<section className="landing-section" id="distribution">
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
				<section id="create" className="landing-section landing-alt">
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
									<CopyButton text={command} placement="tabs" />
								</TabsContent>
							))}
						</Tabs>
					</div>
				</section>
				<section className="landing-section landing-frame" id="faq">
					<h2>
						<T>Common questions</T>
					</h2>
					<dl>
						<div>
							<dt>
								<T>Does Crust require Bun?</T>
							</dt>
							<dd>
								<T>
									Crust runs on Node.js without Bun. The <code>crust build</code> command still
									needs Bun, even for Node.js targets.
								</T>
								<a href={docs("guide/runtime-support")}>
									<T>Runtime support</T> →
								</a>
							</dd>
						</div>
						<div>
							<dt>
								<T>What do my users need installed?</T>
							</dt>
							<dd>
								<T>
									JavaScript packages need the runtime you target. Standalone binaries include it.
									If you ship a binary through npm, its launcher needs Node.js.
								</T>
								<a href={docs("guide/build-and-distribution#choose-an-artifact-to-ship")}>
									<T>Distribution options</T> →
								</a>
							</dd>
						</div>
						<div>
							<dt>
								<T>Do I need AI agents or MCP?</T>
							</dt>
							<dd>
								<T>
									No. Start with typed commands. Add agent skills or MCP tools when you need them.
									Unused extensions stay out of your bundle.
								</T>
								<a href={docs("guide/agents#how-agents-use-your-cli")}>
									<T>Building CLIs for agents</T> →
								</a>
							</dd>
						</div>
						<div>
							<dt>
								<T>Can I use Crust in an existing project?</T>
							</dt>
							<dd>
								<T>
									Yes. Install <code>crustjs</code> in a Node.js 24+ or Bun 1.4+ project and define
									your first command. No scaffolding required.
								</T>
								<a href={docs("quick-start#manual-setup")}>
									<T>Manual setup</T> →
								</a>
							</dd>
						</div>
					</dl>
				</section>
				<footer className="landing-frame">
					<div className="landing-row">
						<Brand />
						<nav>
							<a href={docs("quick-start")}>{uiMessages[locale].docs}</a>
							<a href={roadmapUrl}>{uiMessages[locale].roadmap}</a>
							<a href={siteConfig.discordUrl}>Discord</a>
							<a href={siteConfig.githubUrl}>GitHub</a>
							<WebsitePrivacyLink />
						</nav>
					</div>
				</footer>
			</div>
		</HomeLayout>
	);
}
