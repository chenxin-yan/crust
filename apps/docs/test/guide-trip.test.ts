// @vitest-environment happy-dom
import { expect, it, onTestFinished, vi } from "vite-plus/test";

import { createStarRefresh, mountTrip } from "../src/components/landing/guide-trip";

it.each([200, 10])("animates the toast back from a %i px horizontal offset", (distance) => {
	vi.useFakeTimers();
	const controller = new AbortController();
	const stage = document.createElement("div");
	stage.className = "toast-stage";
	stage.innerHTML = '<nav id="nd-nav"></nav><div class="install-tabs"></div>';
	const distribution = document.createElement("section");
	distribution.id = "distribution";
	const guide = document.createElement("div");
	guide.innerHTML = '<div class="star-invite" hidden></div>';
	const toast = document.createElement("button");
	toast.className = "travel-toast";
	guide.append(toast);
	stage.append(guide, distribution);
	document.body.append(stage);
	onTestFinished(() => {
		controller.abort();
		stage.remove();
		vi.useRealTimers();
	});

	distribution.getBoundingClientRect = () => new DOMRect(0, innerHeight, 400, 300);
	guide.getBoundingClientRect = () => new DOMRect(100, 200, 128, 120);
	const update = mountTrip(
		guide,
		matchMedia("(prefers-reduced-motion: reduce)"),
		controller.signal,
	);
	update(true);
	const dock = toast.style.transform;
	const offset = () => new DOMMatrixReadOnly(toast.style.transform).m41;
	const pointer = (type: string, clientX: number, clientY: number) => {
		const event = new PointerEvent(type, { isPrimary: true, pointerId: 1, clientX, clientY });
		toast.dispatchEvent(event);
	};

	pointer("pointerdown", 164, 260);
	pointer("pointermove", 164 + distance, 410);
	expect(offset()).toBe(distance);
	vi.advanceTimersByTime(100); // Pause before release so the drag has no throw velocity.
	pointer("pointerup", 164 + distance, 410);
	expect(offset()).toBe(distance);
	vi.advanceTimersByTime(240);
	expect(offset()).toBeGreaterThan(0);
	expect(offset()).toBeLessThan(distance);
	vi.advanceTimersByTime(1200);
	expect(toast.style.transform).toBe(dock);
});

it.each([
	{ response: 12_345, expected: "12.345" },
	{ response: null, expected: "419" },
	{ response: "offline", expected: "419" },
])(
	"requests the localized star count only on first use (response: $response)",
	async ({ response, expected }) => {
		const request = vi.fn<typeof fetch>();
		if (response === "offline") {
			request.mockRejectedValue(new TypeError("offline"));
		} else {
			request.mockResolvedValue(Response.json(response));
		}
		vi.stubGlobal("fetch", request);
		onTestFinished(() => {
			vi.unstubAllGlobals();
		});
		const { signal } = new AbortController();
		let count = "419";
		const refresh = createStarRefresh("es", signal, (value) => {
			count = value;
		});

		expect(request).not.toHaveBeenCalled();
		await refresh();
		expect(request).toHaveBeenCalledWith("/api/github-stars", { signal });
		expect(count).toBe(expected);
		await refresh();
		expect(request).toHaveBeenCalledTimes(1);
	},
);
