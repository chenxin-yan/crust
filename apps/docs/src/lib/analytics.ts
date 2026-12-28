import { useEffect } from "react";

import type { DocsEvent } from "./collector";
import { identifyFault } from "./faults";
import { localeFromPath, localizedPath } from "./locales";

const destinations = new Map<string, "github" | "discord" | "npm">([
	["github.com", "github"],
	["discord.gg", "discord"],
	["www.npmjs.com", "npm"],
]);

export function canTrack() {
	return (
		location.origin === "https://crustjs.com" &&
		navigator.doNotTrack !== "1" &&
		!("globalPrivacyControl" in navigator && navigator.globalPrivacyControl === true)
	);
}

export function track(action: DocsEvent) {
	if (!canTrack()) {
		return;
	}
	void fetch("/api/telemetry", {
		method: "POST",
		headers: { "content-type": "application/json" },
		credentials: "omit",
		referrerPolicy: "no-referrer",
		redirect: "error",
		keepalive: true,
		body: JSON.stringify({ locale: localeFromPath(location.pathname), action }),
	}).catch(() => undefined);
}

const reported = new Set<string>();

async function sendFault(error: unknown) {
	try {
		if (typeof window === "undefined" || !canTrack() || !CRUST_DOCS_RELEASE) {
			return;
		}
		const exception = await identifyFault(error);
		if (exception) {
			const key = exception.code + ":" + exception.type;
			if (reported.has(key)) {
				return;
			}
			reported.add(key);
			track({ event: "docs_fault", release: CRUST_DOCS_RELEASE, surface: "browser", exception });
		}
	} catch {
		// Neither error inspection nor delivery can start a second failure.
	}
}

export function reportBrowserFault(error: unknown) {
	void sendFault(error);
}

function onError(event: ErrorEvent) {
	reportBrowserFault(event.error);
}

function onRejection(event: PromiseRejectionEvent) {
	reportBrowserFault(event.reason);
}

export function listenForFaults() {
	window.addEventListener("error", onError);
	window.addEventListener("unhandledrejection", onRejection);
	return () => {
		window.removeEventListener("error", onError);
		window.removeEventListener("unhandledrejection", onRejection);
	};
}

function isElement(target: EventTarget | null): target is Element {
	return target !== null && "closest" in target;
}

// The actions menu renders through a portal. React capture on its owner
// includes the menu, but not ordinary links in the document.
export function trackAIAction(page: string, target: EventTarget) {
	if (!isElement(target)) {
		return;
	}
	const link = target.closest("a");
	if (!link) {
		return;
	}
	const address = link.origin + link.pathname;
	const service = aiActions.get(address);
	if (service) {
		track({ event: "ai_open", page, service });
	}
}

const aiActions = new Map<string, "chatgpt" | "claude" | "cursor" | "scira">([
	["https://chatgpt.com/", "chatgpt"],
	["https://claude.ai/new", "claude"],
	["https://cursor.com/link/prompt", "cursor"],
	["https://scira.ai/", "scira"],
]);

// Use the published page URL from the loader, never an arbitrary browser URL.
export function usePageAnalytics(page: string) {
	useEffect(() => {
		function click(event: MouseEvent) {
			const link = isElement(event.target) && event.target.closest("a");
			if (!link) {
				return;
			}
			if (
				page !== "/docs/quick-start" &&
				link.origin === location.origin &&
				localizedPath(link.pathname, "en") === "/docs/quick-start"
			) {
				track({ event: "quick_start_click", page });
			} else {
				const destination = destinations.get(link.hostname);
				if (destination) {
					track({
						event: "outbound_click",
						page,
						destination,
						placement: link.hasAttribute("data-star-invite") ? "star_invite" : undefined,
					});
				}
			}
		}
		document.addEventListener("click", click, true);
		// Fumadocs marks its copy button only after the clipboard write succeeds.
		const copies = new MutationObserver((changes) => {
			for (const { target } of changes) {
				if (isElement(target) && target.matches("figure.shiki button[data-checked]")) {
					track({ event: "code_copy", page });
				}
			}
		});
		if (page !== "/") {
			copies.observe(document.body, { subtree: true, attributeFilter: ["data-checked"] });
		}
		return () => {
			document.removeEventListener("click", click, true);
			copies.disconnect();
		};
	}, [page]);
}
