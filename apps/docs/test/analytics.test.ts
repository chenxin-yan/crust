import { afterEach, expect, it, vi } from "vite-plus/test";

import { track } from "../src/lib/analytics";

const origin = "https://crustjs.com";
afterEach(() => vi.unstubAllGlobals());

it("omits the browser URL, cookies and search text and respects browser privacy signals", () => {
	const send = vi.fn<typeof fetch>().mockRejectedValue(new Error("offline"));
	vi.stubGlobal("fetch", send);
	vi.stubGlobal("location", new URL(origin + "/es/docs?key=secret"));
	vi.stubGlobal("navigator", {});
	const search = { event: "search_completed", result_count: 0, selected: false } as const;
	track(search);
	expect(send).toHaveBeenCalledWith(
		"/api/telemetry",
		expect.objectContaining({
			credentials: "omit",
			referrerPolicy: "no-referrer",
			body: JSON.stringify({ locale: "es", action: search }),
		}),
	);
	vi.stubGlobal("navigator", { doNotTrack: "1" });
	track(search);
	vi.stubGlobal("navigator", { globalPrivacyControl: true });
	track(search);
	vi.stubGlobal("navigator", {});
	vi.stubGlobal("location", new URL("https://preview.example/"));
	track(search);
	expect(send).toHaveBeenCalledTimes(1);
});
