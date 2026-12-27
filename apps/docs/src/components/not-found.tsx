import { Link } from "@tanstack/react-router";
import { HomeLayout } from "fumadocs-ui/layouts/home";

import { uiMessages } from "@/lib/i18n";
import { baseOptions, useLocale } from "@/lib/layout.shared";
import { localizedPath } from "@/lib/locales";

import { Toast } from "./toast";

export function NotFound() {
	const locale = useLocale();
	const messages = uiMessages[locale];
	return (
		<HomeLayout {...baseOptions(locale)}>
			<div className="flex flex-col justify-center flex-1 text-center items-center gap-4">
				<div className="w-32 -mb-2">
					<Toast level="burnt" crossedEyes />
				</div>
				<h1 className="text-6xl font-pixel font-normal text-fd-muted-foreground">404</h1>
				<h2 className="text-2xl font-heading font-bold tracking-tight">{messages.notFoundTitle}</h2>
				<p className="text-fd-muted-foreground max-w-md">{messages.notFoundDescription}</p>
				<Link
					to={localizedPath("/", locale)}
					className="mt-4 px-4 py-2 rounded-lg bg-fd-primary text-fd-primary-foreground font-medium text-sm hover:opacity-90 transition-opacity"
				>
					{messages.backToHome}
				</Link>
			</div>
		</HomeLayout>
	);
}
