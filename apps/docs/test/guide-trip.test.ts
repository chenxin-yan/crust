// @vitest-environment happy-dom
import { assert, expect, it, onTestFinished, vi } from "vite-plus/test";

import { mountTrip } from "../src/components/landing/guide-trip";

it.each([
	{ response: 12_345, expected: "12.345" },
	{ response: null, expected: "419" },
])(
	"refreshes the invitation only on first reveal (response: $response)",
	async ({ response, expected }) => {
		const controller = new AbortController();
		onTestFinished(() => {
			controller.abort();
			vi.useRealTimers();
			vi.unstubAllGlobals();
		});
		vi.useFakeTimers();
		const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json(response));
		vi.stubGlobal("fetch", request);
		document.documentElement.lang = "es";
		document.body.innerHTML = `
		<header id="nd-nav"></header>
		<div class="toast-stage"><div class="guide-sprite">
			<button class="travel-toast"></button>
			<div class="star-invite" hidden><a><strong>419</strong></a><button></button></div>
		</div></div>
		<section id="distribution"><div class="install-tabs"></div></section>`;
		const guide = document.querySelector<HTMLElement>(".guide-sprite");
		const invite = document.querySelector<HTMLElement>(".star-invite");
		assert(guide && invite);
		// Skip the drop animation so the baker is idle immediately.
		const update = mountTrip(guide, matchMedia("all"), controller.signal);
		update(true);
		expect(invite.hidden).toBe(true);
		expect(request).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(2000);
		expect(invite.hidden).toBe(false);
		expect(request).toHaveBeenCalledWith("/api/github-stars", expect.anything());
		expect(invite.textContent).toBe(expected);
		update(true);
		expect(invite.hidden).toBe(true);
		await vi.advanceTimersByTimeAsync(2000);
		expect(invite.hidden).toBe(false);
		expect(request).toHaveBeenCalledTimes(1);
	},
);
