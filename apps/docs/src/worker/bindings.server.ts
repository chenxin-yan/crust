import { waitUntil as defer } from "cloudflare:workers";

export function waitUntil(task: Promise<unknown>) {
	defer(task);
}
