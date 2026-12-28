import { createFileRoute, notFound, useLocation } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { Link } from "fumadocs-core/link";
import { findPath } from "fumadocs-core/page-tree";
import { useFumadocsLoader } from "fumadocs-core/source/client";
import { Popup, PopupContent, PopupTrigger } from "fumadocs-twoslash/ui";
import { TypeTable } from "fumadocs-ui/components/type-table";
import { useTreeContext } from "fumadocs-ui/contexts/tree";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import {
	DocsBody,
	DocsDescription,
	DocsPage,
	DocsTitle,
	MarkdownCopyButton,
	ViewOptionsPopover,
} from "fumadocs-ui/layouts/docs/page";
import { getLayoutTabs, isLayoutTabActive } from "fumadocs-ui/layouts/shared";
import defaultMdxComponents from "fumadocs-ui/mdx";
import { Suspense, use } from "react";
import { z } from "zod";

import { CommunityLinks } from "@/components/community-links";
import { Feedback } from "@/components/feedback";
import { RecipeBook, Toast } from "@/components/toast";
import { reportBrowserFault, track, trackAIAction, usePageAnalytics } from "@/lib/analytics";
import { docs } from "@/lib/collections";
import { missingPage, ownSite } from "@/lib/faults";
import { uiMessages } from "@/lib/i18n";
import {
	baseOptions,
	redirectToPreferredLocale,
	useLocale,
	WebsitePrivacyLink,
} from "@/lib/layout.shared";
import { i18n, localizedPath } from "@/lib/locales";
import { buildPageMeta, siteConfig } from "@/lib/seo";
import { source } from "@/lib/source";

const pages = docs.client();

export const Route = createFileRoute("/{-$lang}/docs/$")({
	component: Page,
	beforeLoad: (ctx) => redirectToPreferredLocale(ctx),
	onError: reportBrowserFault,
	loader: ({ params: { lang, _splat } }) =>
		ownSite("docs_navigation", import.meta.url, loadPage)(lang, _splat),
	head: ({ loaderData }) => {
		if (!loaderData) {
			return {};
		}
		return buildPageMeta({
			title: loaderData.documentTitle,
			description: loaderData.meta.description,
			canonical: loaderData.url,
		});
	},
});

async function loadPage(lang: string | undefined, splat: string | undefined) {
	const slugs = splat?.split("/") ?? [];
	const data = await serverLoader({ data: { lang, slugs } });
	await pages.getPage(data.path)?.preload();
	return data;
}

const PageContent = /* @__PURE__ */ ownSite("docs_content", import.meta.url, Content);

const serverLoader = createServerFn({
	method: "GET",
})
	.validator(z.object({ lang: z.string().optional(), slugs: z.array(z.string()) }))
	.handler(async ({ data }) => {
		try {
			return await ownSite("docs_loader", import.meta.url, loadDocument)(data);
		} catch (error) {
			// Server functions serialize errors before request middleware sees them.
			try {
				if (error instanceof Error) {
					const { reportRequestFault } = await import("@/lib/server-fault.server");
					reportRequestFault(error);
				}
			} catch {
				// Reporting must never replace the original failure.
			}
			throw error;
		}
	});

async function loadDocument({ lang, slugs }: { lang?: string | undefined; slugs: Array<string> }) {
	const locale = lang ?? i18n.defaultLanguage;
	const page = lang === i18n.defaultLanguage ? undefined : source.getPage(slugs, locale);
	if (!page) {
		// oxlint-disable-next-line typescript/only-throw-error -- TanStack Router signals not-found by throwing a plain object.
		throw notFound();
	}

	const tree = source.getPageTree(locale);
	// A nested index represents its folder, so qualify it with the enclosing section.
	const section = findPath(tree.children, (node) => node.type === "page" && node.url === page.url)
		?.filter((node) => node.type === "folder" && (node.root || node.index?.url !== page.url))
		.at(-1)?.name;
	const { title } = page.data;
	return {
		documentTitle:
			typeof section === "string" && section !== title ? `${title} – ${section}` : title,
		url: page.url,
		path: page.path,
		meta: {
			title,
			description: page.data.description,
		},
		pageTree: await source.serializePageTree(tree),
	};
}

function PageArt({ url }: { url: string }) {
	let scene;
	switch (localizedPath(url, "en")) {
		case "/docs":
			scene = (
				<svg width="196" viewBox="0 0 196 60">
					<use href="/docs-art.svg#coast" />
				</svg>
			);
			break;
		case "/docs/quick-start":
			scene = (
				<div className="docs-baker">
					<Toast level="golden" butter>
						<RecipeBook />
					</Toast>
				</div>
			);
			break;
		case "/docs/guide/build-and-distribution":
			scene = (
				<svg width="142" viewBox="0 0 142 55">
					<use href="/docs-art.svg#vessel" />
				</svg>
			);
			break;
		default:
			return null;
	}
	return (
		<div className="docs-art" aria-hidden="true">
			{scene}
		</div>
	);
}

function Content({
	url,
	path,
	meta,
}: {
	url: string;
	path: string;
	meta: { title: string; description?: string };
}) {
	const canonicalPage = localizedPath(url, "en");
	usePageAnalytics(canonicalPage);
	const page = pages.getPage(path);
	if (!page) {
		throw missingPage(`unknown page: ${path}`);
	}
	const { toc } = use(page.load());
	const MDX = page.body;

	return (
		<DocsPage
			toc={toc}
			tableOfContent={{ style: "clerk" }}
			tableOfContentPopover={{ style: "clerk" }}
		>
			{/* The loader names a page without a `title` after its file; the collection entry does not. */}
			<DocsTitle>{meta.title}</DocsTitle>
			<DocsDescription>{meta.description}</DocsDescription>
			<div
				className="flex flex-row gap-2 items-center border-b -mt-4 pb-6"
				onClickCapture={(e) => trackAIAction(canonicalPage, e.target)}
			>
				<MarkdownCopyButton
					markdownUrl={`${url}.md`}
					onClickCapture={() => track({ event: "markdown_copy_click", page: canonicalPage })}
				/>
				<ViewOptionsPopover
					markdownUrl={`${url}.md`}
					// AI prompts read this deployment's HTML page (robots.txt disallows `.md`), without the
					// query and fragment that the default `window.location.href` would send.
					pageUrl={typeof window === "undefined" ? url : new URL(url, window.location.origin).href}
					githubUrl={`${siteConfig.githubUrl}/blob/main/apps/docs/content/docs/${path}`}
				/>
				<PageArt url={url} />
			</div>
			<DocsBody>
				<MDX
					components={{
						...defaultMdxComponents,
						Popup,
						PopupContent,
						PopupTrigger,
						TypeTable,
						CommunityLinks,
					}}
				/>
			</DocsBody>
			<footer className="flex flex-wrap items-center justify-between gap-3 border-t pt-5 text-sm">
				<Feedback key={url} page={canonicalPage} />
				<span className="text-fd-muted-foreground underline underline-offset-4 hover:text-fd-foreground">
					<WebsitePrivacyLink />
				</span>
			</footer>
		</DocsPage>
	);
}

function SectionLinks() {
	const { full } = useTreeContext();
	const locale = useLocale();
	const pathname = useLocation({ select: (location) => location.pathname });
	return (
		<nav aria-label={uiMessages[locale].sections} className="flex gap-6 border-b px-2 text-sm">
			{getLayoutTabs(full).map((tab) => (
				<Link
					key={tab.url}
					href={tab.url}
					aria-current={isLayoutTabActive(tab, pathname) ? "true" : undefined}
					className="-mb-px border-b-2 border-transparent py-2 text-fd-muted-foreground hover:text-fd-foreground aria-[current]:border-fd-primary aria-[current]:text-fd-foreground"
				>
					{tab.title}
				</Link>
			))}
		</nav>
	);
}

function Page() {
	const data = useFumadocsLoader(Route.useLoaderData());

	return (
		<DocsLayout
			{...baseOptions(useLocale())}
			tree={data.pageTree}
			tabs={false}
			sidebar={{ banner: <SectionLinks /> }}
		>
			<Suspense>
				<PageContent url={data.url} path={data.path} meta={data.meta} />
			</Suspense>
		</DocsLayout>
	);
}
