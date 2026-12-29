import { spawnSync } from "node:child_process";
import { globSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { getRequestUrl } from "@tanstack/react-start/server";
import { flattenTree } from "fumadocs-core/page-tree";
import { staticClient } from "fumadocs-core/search/client/orama-static";
import { getLayoutTabs } from "fumadocs-ui/layouts/shared";
import { getLocale } from "gt-tanstack-start";
import { assert, expect, it, onTestFinished, vi } from "vite-plus/test";

import gt from "../gt.config.json";
import { MODULE_PAGES } from "../package-pages";
import docsConfig from "../source.config";
import { serveGithubStars } from "../src/lib/github-stars";
import { homeMessages, uiMessages } from "../src/lib/i18n";
import { redirectToPreferredLocale } from "../src/lib/layout.shared";
import { localeFromPath } from "../src/lib/locales";
import { PACKAGES } from "../src/lib/packages";

// HAST is checked by twoslash.test.ts; these tests only need the route's static configuration.
vi.mock("virtual:landing-twoslash", () => ({ default: {} }));

vi.mock("@tanstack/react-start/server", () => ({ getRequestUrl: vi.fn() }));
vi.mock("gt-tanstack-start", () => ({ getLocale: vi.fn() }));

it("redirects unprefixed HTML to the negotiated locale without caching a visitor's preference", () => {
	const location = {
		pathname: "/docs/guide/commands",
		searchStr: "?tag=%5B%22a%22%2C%22b%22%5D&ref=1234567890123456800",
	};
	const query = "?tag=a&tag=b&ref=1234567890123456789";
	vi.mocked(getRequestUrl).mockReturnValue(
		new URL("https://crustjs.com" + location.pathname + query),
	);
	vi.mocked(getLocale).mockReturnValue("ja");
	let response: unknown;
	try {
		redirectToPreferredLocale({ params: {}, location });
	} catch (error) {
		response = error;
	}
	assert.instanceOf(response, Response);
	expect(response.status).toBe(307);
	expect(response.headers.get("Location")).toBe("/ja/docs/guide/commands" + query);
	expect(response.headers.get("Cache-Control")).toBe("private, no-store");
	expect(redirectToPreferredLocale({ params: { lang: "es" }, location })).toBeUndefined();
	vi.mocked(getLocale).mockReturnValue("en");
	expect(redirectToPreferredLocale({ params: {}, location })).toBeUndefined();
});

// Keep Fumadocs URL generation real without compiling every MDX page.
vi.mock("../src/lib/collections", () => ({
	docs: {
		toFumadocsSource: () => {
			const cwd = fileURLToPath(new URL("../content/docs", import.meta.url));
			return {
				files: globSync(["**/*.mdx", "**/meta.json"], { cwd }).map((path) =>
					path.endsWith(".json")
						? { type: "meta", path, data: JSON.parse(readFileSync(join(cwd, path), "utf8")) }
						: {
								type: "page",
								path,
								data: {
									title: path,
									structuredData: { headings: [], contents: [] },
									getText: async () => `body of ${path}`,
								},
							},
				),
			};
		},
	},
}));

const { Route: sitemap } = await import("../src/routes/sitemap[.]xml");
const { SCAFFOLD_COMMANDS } = await import("../src/routes/{-$lang}/index");
const { docsLlms, serveDocsText, serveSearchIndex, source } = await import("../src/lib/source");
const { absoluteUrl, buildPageMeta } = await import("../src/lib/seo");

it("shares the GitHub star count across visits and backs off on invalid counts", async () => {
	const entries = new Map<string, Response>();
	const delayed = Promise.withResolvers<void>();
	let lookups = 0;
	const cache = {
		match: async (key: string) => {
			const hit = entries.get(key)?.clone();
			// One visitor's initial miss arrives after the other visitors finish refreshing.
			if (++lookups === 2) {
				await delayed.promise;
			}
			return hit;
		},
		put: async (key: string, response: Response) => {
			entries.set(key, response);
		},
	};
	const github = vi
		.fn<typeof fetch>()
		.mockResolvedValueOnce(Response.json({ stargazers_count: 0 }))
		.mockResolvedValueOnce(Response.json({ stargazers_count: -1 }));
	onTestFinished(() => {
		vi.unstubAllGlobals();
	});
	vi.stubGlobal("caches", { open: async () => cache });
	vi.stubGlobal("fetch", github);

	const firstRequest = serveGithubStars();
	const slowRequest = serveGithubStars();
	const [first, concurrent] = await Promise.all([firstRequest, serveGithubStars()]);
	delayed.resolve();
	expect(await (await slowRequest).json()).toBe(0);
	expect(await concurrent.json()).toBe(0);
	expect(first.headers.get("Cache-Control")).toBe("public, max-age=300");
	expect(await first.json()).toBe(0);
	expect(await (await serveGithubStars()).json()).toBe(0);
	expect(github).toHaveBeenCalledTimes(1);
	// GitHub requires a User-Agent and Workers don't add one automatically.
	expect(new Headers(github.mock.calls[0][1]?.headers).get("User-Agent")).toBeTruthy();

	entries.clear();
	const unavailable = await serveGithubStars();
	expect(unavailable.headers.get("Cache-Control")).toBe("public, max-age=60");
	expect(await unavailable.json()).toBeNull();
	expect(await (await serveGithubStars()).json()).toBeNull();
	expect(github).toHaveBeenCalledTimes(2);
});

it("uses a crop-safe Open Graph image and the wide Split card on X", async () => {
	const { meta } = buildPageMeta({ canonical: "/docs" });
	expect(meta.filter((tag) => tag.property === "og:image")).toEqual([
		{ property: "og:image", content: absoluteUrl("/social.png?v=compact") },
	]);
	expect(meta).toContainEqual({ name: "twitter:card", content: "summary_large_image" });
	expect(meta).toContainEqual({ name: "twitter:image", content: absoluteUrl("/social-split.png") });

	for (const [file, width, height] of [
		["social.png", 1200, 630],
		["social-split.png", 1280, 640],
	] as const) {
		const png = await readFile(new URL("../public/" + file, import.meta.url));
		// The PNG header stores width and height as big-endian integers in the IHDR chunk.
		expect(png.toString("ascii", 12, 16)).toBe("IHDR");
		expect(png.readUInt32BE(16), file).toBe(width);
		expect(png.readUInt32BE(20), file).toBe(height);
	}
	expect(meta).toContainEqual({ property: "og:image:width", content: "1200" });
	expect(meta).toContainEqual({ property: "og:image:height", content: "630" });
});

it("checks prerendered links, fragments, canonical URLs, titles and search indexes", async () => {
	const cwd = await mkdtemp(join(tmpdir(), "crust-links-"));
	try {
		const root = join(cwd, "dist/client");
		await mkdir(join(root, "docs"), { recursive: true });
		await mkdir(join(root, "api/search"), { recursive: true });
		for (const locale of [gt.defaultLocale, ...gt.locales]) {
			await writeFile(join(root, "api/search", `${locale}.json`), "{}");
		}
		const head = (path: string, title: string) =>
			`<head><title>${title}</title><link rel="canonical" href="${absoluteUrl(path)}"></head>`;
		await writeFile(
			join(root, "docs/index.html"),
			head("/docs", "Docs") + '<h1 id="intro">Intro</h1>',
		);
		await mkdir(join(root, "docs/guide"));
		await writeFile(join(root, "docs/guide/index.html"), head("/docs/guide", "Guide"));
		await mkdir(join(root, "ja/docs"), { recursive: true });
		await writeFile(join(root, "ja/index.html"), head("/ja", "Home"));
		await writeFile(join(root, "ja/docs/index.html"), head("/ja/docs", "Docs"));
		const check = async (html: string) => {
			await writeFile(join(root, "index.html"), html);
			return spawnSync("bun", [fileURLToPath(new URL("../check-links.mjs", import.meta.url))], {
				cwd,
				encoding: "utf8",
				timeout: 5000,
			});
		};
		const home = head("/", "Home");
		const broken = await check(
			home +
				'<a href="/docs/missing">Page</a><a href="/docs#old">Heading</a><a href="/ja/docs/missing">日本語</a>',
		);
		expect(broken.status).toBe(1);
		expect(broken.stderr).toContain("/ → /docs/missing");
		expect(broken.stderr).toContain("/ → /docs#old");
		expect(broken.stderr).toContain("/ → /ja/docs/missing");
		const wrongUrl = await check(head("/docs", "Home"));
		expect(wrongUrl.status).toBe(1);
		expect(wrongUrl.stderr).toContain("wrong canonical");
		const duplicate = await check(head("/", "Docs"));
		expect(duplicate.status).toBe(1);
		expect(duplicate.stderr).toContain("share the title");
		const valid = await check(
			home + '<a href="/docs#intro">Intro</a><a href="/docs/#intro">Intro</a>',
		);
		expect(valid.status, valid.stderr).toBe(0);
		expect(await readFile(join(cwd, "dist/telemetry-pages.txt"), "utf8")).toBe(
			"/docs\n/docs/guide",
		);

		await rm(join(root, "api/search/es.json"));
		const missing = await check(home);
		expect(missing.status).toBe(1);
		expect(missing.stderr).toContain("/api/search/es.json");
	} finally {
		await rm(cwd, { recursive: true, force: true });
	}
});

it.each([gt.defaultLocale, ...gt.locales])(
	"links every %s translation from its own sidebar",
	(locale) => {
		const prefix = locale === "en" ? "" : `/${locale}`;
		const tabs = getLayoutTabs(source.getPageTree(locale));
		expect(tabs.map((tab) => tab.url)).toEqual(
			["guide", "modules", "api"].map((section) => `${prefix}/docs/${section}`),
		);
		const linked = tabs.flatMap((tab) =>
			flattenTree(tab.$folder ? [tab.$folder] : []).map((page) => page.url),
		);
		expect(source.getPage([], locale)?.path).toBe(
			locale === "en" ? "index.mdx" : `index.${locale}.mdx`,
		);
		const pages = source.getPages("en").map((page) => `${prefix}${page.url}`);
		linked.sort();
		pages.sort();
		expect(linked).toEqual(pages);
	},
);

it.each([gt.defaultLocale, ...gt.locales])(
	"the %s search index finds only its own Quick start page",
	async (locale) => {
		const response = await serveSearchIndex(locale);
		const from = URL.createObjectURL(await response.blob());
		onTestFinished(() => URL.revokeObjectURL(from));

		// A client-side locale filter would hide an index containing every language.
		const results = await staticClient({ from }).search("quick");
		const prefix = locale === "en" ? "" : `/${locale}`;
		expect(results.map(({ url }) => url)).toContain(`${prefix}/docs/quick-start`);
		expect(results.every(({ url }) => localeFromPath(url) === locale)).toBe(true);
	},
);

it("sitemap lists each Fumadocs page once, including the docs index", async () => {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TanStack types `handlers` as a map or a factory of handlers that take a request context; this route declares a map whose GET takes none.
	const handlers = sitemap.options.server?.handlers as { GET: () => Promise<Response> };
	const response = await handlers.GET();
	const xml = await response.text();
	const locations = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]);
	expect(response.headers.get("Content-Type")).toBe("application/xml");
	expect(locations).toContain("https://crustjs.com/docs");
	expect(locations).toEqual([
		absoluteUrl("/"),
		...gt.locales.map((locale) => absoluteUrl(`/${locale}`)),
		absoluteUrl("/privacy"),
		...gt.locales.map((locale) => absoluteUrl(`/${locale}/privacy`)),
		...source.getPages().map((page) => absoluteUrl(page.url)),
	]);
	expect(new Set(locations).size).toBe(locations.length);
});

it("links only the individual Markdown routes from /llms.txt", async () => {
	const index = await serveDocsText(new Request(absoluteUrl("/llms.txt")));
	const text = await index.text();
	expect(text).toContain(`# Crust ${uiMessages.es.docs}\n`);
	const links = Array.from(text.matchAll(/\]\(([^)]+)\)/g), (match) => match[1]);
	const pages = source.getPages().map((page) => absoluteUrl(`${page.url}.md`));
	links.sort();
	pages.sort();
	expect(links).toEqual(pages);
});

it.each(["/llms.txt", "/llms-full.txt"])("limits %s to the requested language", async (file) => {
	const get = (lang: string) => serveDocsText(new Request(absoluteUrl(`${file}?lang=${lang}`)));
	const text = await (await get("ja")).text();
	expect(text).toContain(absoluteUrl("/ja/docs/quick-start"));
	expect(text).not.toContain(absoluteUrl("/docs/quick-start"));
	expect((await get("unknown")).status).toBe(400);
	expect((await get("")).status).toBe(400);
});

it("serves each page's Markdown at the `${url}.md` the page actions link", async () => {
	for (const page of source.getPages()) {
		const response = await docsLlms.serve(`${page.url}.md`);
		expect(response?.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
		expect(await response?.text()).toContain(`body of ${page.path}`);
	}
});

it("the module registry covers every module page", () => {
	const linked = MODULE_PAGES.map(({ slug }) => `modules/${slug}`);
	const pages = source
		.getPages("en")
		.filter((page) => page.slugs.length === 2 && page.slugs[0] === "modules")
		.map((page) => page.slugs.join("/"));
	// Sorted in place: the docs app's `lib` is ES2022, without `toSorted`.
	linked.sort();
	pages.sort();
	expect(linked).toEqual(pages);
});

it("module versions match the manifests shipped with this release", () => {
	const versions = new Map(Object.values(PACKAGES).map((pkg) => [pkg.name, pkg.version]));
	for (const m of MODULE_PAGES) {
		const owner = m.name.startsWith("crustjs/") ? "crustjs" : m.name;
		expect(m.version).toBe(versions.get(owner));
	}
});

it("the root README uses the English landing page subtitle", async () => {
	const readme = await readFile(new URL("../../../README.md", import.meta.url), "utf8");
	expect(readme).toContain(homeMessages.en.description);
});

it("landing and Quick start share the same create commands and package manager selection", async () => {
	const quickStart = await readFile(
		new URL("../content/docs/quick-start.mdx", import.meta.url),
		"utf8",
	);
	const landing = await readFile(
		new URL("../src/routes/{-$lang}/index.tsx", import.meta.url),
		"utf8",
	);
	const groupId = /const PACKAGE_MANAGER_GROUP_ID = "([^"]+)"/.exec(landing)?.[1];
	expect(landing).toMatch(/<Tabs\s[^>]*groupId=\{PACKAGE_MANAGER_GROUP_ID\}/);
	expect(docsConfig.mdxOptions).toMatchObject({ remarkNpmOptions: { persist: { id: groupId } } });
	expect(quickStart).toContain(`groupId="${groupId}" persist`);
	const commands = Object.fromEntries(
		Array.from(
			quickStart.matchAll(/<Tab value="([^"]+)">\s+```sh\n(.+)\ncd my-cli\n/g),
			([, manager, cmd]) => [manager, cmd],
		),
	);
	expect(commands).toEqual(SCAFFOLD_COMMANDS);
});
