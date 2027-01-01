// @vitest-environment happy-dom
import { expect, it, onTestFinished, vi } from "vite-plus/test";

import { createStarRefresh, mountTrip } from "../src/components/landing/guide-trip";

function setupTrip() {
	vi.useFakeTimers();
	const controller = new AbortController();
	const stage = document.createElement("div");
	stage.className = "toast-stage";
	stage.innerHTML = '<nav id="nd-nav"></nav>';
	const install = document.createElement("section");
	install.id = "create";
	const tabs = document.createElement("div");
	tabs.className = "install-tabs";
	tabs.getBoundingClientRect = () =>
		new DOMRect(0, install.getBoundingClientRect().bottom - 80, 400, 48);
	install.append(tabs);
	install.getBoundingClientRect = () => new DOMRect(0, innerHeight, 400, 300);
	const distribution = document.createElement("section");
	distribution.id = "distribution";
	const guide = document.createElement("div");
	guide.innerHTML = '<div class="star-invite" hidden></div>';
	const toast = document.createElement("button");
	toast.className = "travel-toast";
	guide.append(toast);
	stage.append(guide, distribution, install);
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
	return {
		update,
		guide,
		toast,
		distribution,
		install,
		invite: guide.querySelector<HTMLElement>(".star-invite"),
	};
}

it("cancels the idle invitation before the baker can drop over the install controls", () => {
	const { update, toast, distribution, install, invite } = setupTrip();
	distribution.getBoundingClientRect = () => new DOMRect(0, -300, 400, 300);
	install.getBoundingClientRect = () => new DOMRect(0, 0, 400, 300);
	update(true);
	vi.advanceTimersByTime(1800);
	expect(toast.hasAttribute("data-free")).toBe(true);
	expect(new DOMMatrixReadOnly(toast.style.transform).m42).toBeLessThan(300);

	// The panel starts at 50px. There is room below it, but not above it.
	install.getBoundingClientRect = () => new DOMRect(0, -170, 400, 300);
	update(true);
	vi.advanceTimersByTime(3000);
	expect(toast.hasAttribute("data-free")).toBe(false);
	expect(invite?.hidden).toBe(true);

	install.getBoundingClientRect = () => new DOMRect(0, 0, 400, 300);
	update(true);
	expect(toast.hasAttribute("data-free")).toBe(true);
});

it("leaves links and controls clear on the way back to the workbench", () => {
	const { update, guide, distribution, toast, invite } = setupTrip();
	guide.getBoundingClientRect = () => new DOMRect(100, -400, 128, 120);
	const top = innerHeight / 2;
	distribution.getBoundingClientRect = () => new DOMRect(0, top, 400, 300);
	update(true);
	expect(toast.hasAttribute("data-free")).toBe(true);
	// Start below the FAQ, not at the top of the viewport over its links.
	expect(new DOMMatrixReadOnly(toast.style.transform).m42).toBeGreaterThanOrEqual(top);

	distribution.getBoundingClientRect = () => new DOMRect(0, innerHeight, 400, 300);
	update(true);
	expect(toast.hasAttribute("data-returning")).toBe(true);
	vi.advanceTimersByTime(4000);
	expect(toast.hasAttribute("data-returning")).toBe(false);
	expect(toast.hasAttribute("data-free")).toBe(false);
	expect(invite?.hidden).toBe(true);
});

it.each([200, 10])("animates the toast back from a %i px horizontal offset", (distance) => {
	const { update, toast } = setupTrip();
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
