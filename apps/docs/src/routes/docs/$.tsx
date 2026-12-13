import { createFileRoute, notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { useFumadocsLoader } from "fumadocs-core/source/client";
import { Popup, PopupContent, PopupTrigger } from "fumadocs-twoslash/ui";
import { SidebarSeparator, useFolderDepth } from "fumadocs-ui/components/sidebar/base";
import type { SidebarPageTreeComponents } from "fumadocs-ui/components/sidebar/page-tree";
import { TypeTable } from "fumadocs-ui/components/type-table";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import {
	DocsBody,
	DocsDescription,
	DocsPage,
	DocsTitle,
	MarkdownCopyButton,
	ViewOptionsPopover,
} from "fumadocs-ui/layouts/docs/page";
import defaultMdxComponents from "fumadocs-ui/mdx";
import { Suspense, use } from "react";

import { CommunityLinks } from "@/components/community-links";
import { docs } from "@/lib/collections";
import { baseOptions } from "@/lib/layout.shared";
import { buildPageMeta, siteConfig } from "@/lib/seo";
import { source } from "@/lib/source";

export const Route = createFileRoute("/docs/$")({
	component: Page,
	loader: async ({ params: { _splat: splat } }) => {
		const slugs = splat?.split("/") ?? [];
		const data = await serverLoader({ data: slugs });
		await docs.getPage(data.path)?.preload();
		return data;
	},
	head: ({ loaderData }) => {
		if (!loaderData) {
			return {};
		}
		const { meta: pageMeta, links: pageLinks } = buildPageMeta({
			title: loaderData.meta.title,
			description: loaderData.meta.description,
			canonical: loaderData.url,
		});
		return {
			meta: pageMeta,
			links: pageLinks,
		};
	},
});

const serverLoader = createServerFn({
	method: "GET",
})
	.validator((slugs: Array<string>) => slugs)
	.handler(async ({ data: slugs }) => {
		const page = source.getPage(slugs);
		if (!page) {
			// oxlint-disable-next-line typescript/only-throw-error -- TanStack Router signals not-found by throwing a plain object.
			throw notFound();
		}

		return {
			url: page.url,
			path: page.path,
			meta: {
				title: page.data.title,
				description: page.data.description,
			},
			pageTree: await source.serializePageTree(source.getPageTree()),
		};
	});

function Content({
	url,
	path,
	meta,
}: {
	url: string;
	path: string;
	meta: { title: string; description?: string };
}) {
	const page = docs.getPage(path);
	if (!page) {
		throw new Error(`unknown page: ${path}`);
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
			<div className="flex flex-row gap-2 items-center border-b -mt-4 pb-6">
				<MarkdownCopyButton markdownUrl={`${url}.md`} />
				<ViewOptionsPopover
					markdownUrl={`${url}.md`}
					// AI prompts read this deployment's HTML page (robots.txt disallows `.md`), without the
					// query and fragment that the default `window.location.href` would send.
					pageUrl={typeof window === "undefined" ? url : new URL(url, window.location.origin).href}
					githubUrl={`${siteConfig.githubUrl}/blob/main/apps/docs/content/docs/${path}`}
				/>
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
		</DocsPage>
	);
}

const SidebarSection: SidebarPageTreeComponents["Separator"] = ({ item }) => {
	const depth = useFolderDepth();
	return (
		<SidebarSeparator
			className={
				depth === 0
					? "mt-4 mb-0.5 text-[0.8125rem] leading-4.5 font-[650] first:mt-0"
					: "mt-3.5 text-xs leading-4.5 font-semibold tracking-[0.018em] text-fd-muted-foreground/90 first:mt-2"
			}
			style={{ paddingInlineStart: `calc(${2 + 3 * depth} * var(--spacing))` }}
		>
			{item.icon}
			{item.name}
		</SidebarSeparator>
	);
};

function Page() {
	const data = useFumadocsLoader(Route.useLoaderData());

	return (
		<DocsLayout
			{...baseOptions}
			tree={data.pageTree}
			sidebar={{ components: { Separator: SidebarSection } }}
		>
			<Suspense>
				<Content url={data.url} path={data.path} meta={data.meta} />
			</Suspense>
		</DocsLayout>
	);
}
