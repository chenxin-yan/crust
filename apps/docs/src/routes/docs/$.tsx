import { createFileRoute, notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { useFumadocsLoader } from "fumadocs-core/source/client";
import browserCollections from "fumadocs-mdx:collections/browser";
import { Popup, PopupContent, PopupTrigger } from "fumadocs-twoslash/ui";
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
import { Suspense } from "react";

import { CommunityLinks } from "@/components/community-links";
import { baseOptions } from "@/lib/layout.shared";
import { buildPageMeta, siteConfig } from "@/lib/seo";
import { source } from "@/lib/source";

export const Route = createFileRoute("/docs/$")({
	component: Page,
	loader: async ({ params }) => {
		// oxlint-disable-next-line eslint/no-underscore-dangle -- `_splat` is the name TanStack Router gives a `$` route's catch-all parameter.
		const slugs = params._splat?.split("/") ?? [];
		const data = await serverLoader({ data: slugs });
		await clientLoader.preload(data.path);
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

const clientLoader = browserCollections.docs.createClientLoader({
	component(
		{ toc, frontmatter, default: MDX },
		{
			url,
			path,
		}: {
			url: string;
			path: string;
		},
	) {
		return (
			<DocsPage
				toc={toc}
				tableOfContent={{ style: "clerk" }}
				tableOfContentPopover={{ style: "clerk" }}
			>
				<DocsTitle>{frontmatter.title}</DocsTitle>
				<DocsDescription>{frontmatter.description}</DocsDescription>
				<div className="flex flex-row gap-2 items-center border-b -mt-4 pb-6">
					<MarkdownCopyButton markdownUrl={`${url}.md`} />
					<ViewOptionsPopover
						markdownUrl={`${url}.md`}
						// AI prompts read this deployment's HTML page (robots.txt disallows `.md`), without the
						// query and fragment that the default `window.location.href` would send.
						pageUrl={
							typeof window === "undefined" ? url : new URL(url, window.location.origin).href
						}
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
	},
});

function Page() {
	const data = useFumadocsLoader(Route.useLoaderData());

	return (
		<DocsLayout {...baseOptions} tree={data.pageTree}>
			<Suspense>{clientLoader.useContent(data.path, data)}</Suspense>
		</DocsLayout>
	);
}
