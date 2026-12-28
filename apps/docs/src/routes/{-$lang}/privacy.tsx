import { createFileRoute } from "@tanstack/react-router";
import { HomeLayout } from "fumadocs-ui/layouts/home";
import { getGT, T } from "gt-tanstack-start";

import {
	baseOptions,
	redirectToPreferredLocale,
	routeLocale,
	useLocale,
} from "@/lib/layout.shared";
import { localizedPath } from "@/lib/locales";
import { buildPageMeta } from "@/lib/seo";

export const Route = createFileRoute("/{-$lang}/privacy")({
	component: Privacy,
	beforeLoad: (ctx) => redirectToPreferredLocale(ctx),
	loader: async ({ params }) => {
		const locale = routeLocale(params.lang);
		const t = await getGT();
		return {
			title: t`Website privacy`,
			description: t`What crustjs.com measures and how to opt out of interaction tracking.`,
			canonical: localizedPath("/privacy", locale),
		};
	},
	head: ({ loaderData }) => (loaderData ? buildPageMeta(loaderData) : {}),
});

function Privacy() {
	const { title } = Route.useLoaderData();
	return (
		<HomeLayout {...baseOptions(useLocale())}>
			<article className="mx-auto w-full max-w-2xl px-6 py-12 leading-7 sm:py-20">
				<h1 className="mb-6 font-heading text-4xl font-bold tracking-tight">{title}</h1>
				<p>
					<T>
						We measure traffic, referral sources and page performance to improve this site. We also
						measure how readers use the docs, including search results, link clicks, copy actions
						and feedback.
					</T>
				</p>
				<p className="mt-4">
					<T>
						Interaction reports can include the page, language and action, but not search terms,
						copied text or URL parameters. We don’t record sessions or use persistent visitor IDs.
					</T>
				</p>
				<p className="mt-4">
					<T>
						We use IP addresses to limit requests but don’t store them with interaction reports. We
						keep these reports for one year.
					</T>
				</p>
				<h2 className="mt-10 mb-3 font-heading text-2xl font-bold tracking-tight">
					<T>How to opt out</T>
				</h2>
				<p>
					<T>
						Enable Global Privacy Control or Do Not Track in your browser to stop interaction
						tracking. Basic traffic and performance measurements continue.
					</T>
				</p>
			</article>
		</HomeLayout>
	);
}
