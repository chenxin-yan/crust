import { createFileRoute } from "@tanstack/react-router";
import { createFromSource } from "fumadocs-core/search/server";

import { i18n } from "@/lib/locales";
import { source } from "@/lib/source";

export const Route = createFileRoute("/api/search/{$locale}.json")({
	server: {
		handlers: {
			GET: ({ params: { locale } }) => {
				if (!i18n.languages.some((lang) => lang === locale)) {
					return new Response(null, { status: 404 });
				}
				return createFromSource({
					...source,
					getPages: () => source.getPages(locale),
				}).staticGET();
			},
		},
	},
});
