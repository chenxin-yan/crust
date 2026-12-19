import { spawnSync } from "node:child_process";
import { globSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { getRequestUrl } from "@tanstack/react-start/server";
import { remarkNpm } from "fumadocs-core/mdx-plugins";
import { flattenTree } from "fumadocs-core/page-tree";
import { getLayoutTabs } from "fumadocs-ui/layouts/shared";
import { getLocale } from "gt-tanstack-start";
import { VFile } from "vfile";
import { assert, expect, it, vi } from "vite-plus/test";

import gt from "../gt.config.json";
import type { MdastRoot } from "../package-pages";
import docsConfig from "../source.config";
import { uiMessages } from "../src/lib/i18n";
import { redirectToPreferredLocale } from "../src/lib/layout.shared";
import { i18n, localizedPath } from "../src/lib/locales";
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
						: { type: "page", path, data: { title: path, getText: async () => `body of ${path}` } },
				),
			};
		},
	},
}));

const { Route: sitemap } = await import("../src/routes/sitemap[.]xml");
const { MODULES, SCAFFOLD_COMMANDS } = await import("../src/routes/{-$lang}/index");
const { docsLlms, serveDocsText, source } = await import("../src/lib/source");
const { absoluteUrl } = await import("../src/lib/seo");

it("checks rendered pages and fragments with or without a trailing slash", async () => {
	const cwd = await mkdtemp(join(tmpdir(), "crust-links-"));
	try {
		const root = join(cwd, "dist/client");
		await mkdir(join(root, "docs"), { recursive: true });
		await writeFile(join(root, "docs/index.html"), '<h1 id="intro">Intro</h1>');
		const check = async (html: string) => {
			await writeFile(join(root, "index.html"), html);
			return spawnSync("bun", [fileURLToPath(new URL("../check-links.mjs", import.meta.url))], {
				cwd,
				encoding: "utf8",
				timeout: 5000,
			});
		};
		const broken = await check(
			'<a href="/docs/missing">Page</a><a href="/docs#old">Heading</a><a href="/ja/docs/missing">日本語</a>',
		);
		expect(broken.status).toBe(1);
		expect(broken.stderr).toContain("/ → /docs/missing");
		expect(broken.stderr).toContain("/ → /docs#old");
		expect(broken.stderr).toContain("/ → /ja/docs/missing");
		const valid = await check('<a href="/docs#intro">Intro</a><a href="/docs/#intro">Intro</a>');
		expect(valid.status, valid.stderr).toBe(0);
	} finally {
		await rm(cwd, { recursive: true, force: true });
	}
});

it("rejects broken metadata in prerendered HTML", { timeout: 30_000 }, async () => {
	const cwd = await mkdtemp(join(tmpdir(), "crust-metadata-"));
	try {
		const root = join(cwd, "dist/client");
		const image = absoluteUrl("/social.png");
		function head(path: string, title: string) {
			const url = absoluteUrl(path);
			const alternates = i18n.languages.map(
				(lang) =>
					`<link rel="alternate" hreflang="${lang}" href="${absoluteUrl(localizedPath(path, lang))}">`,
			);
			return `<head><title>${title}</title><meta name="description" content="A CLI framework">
				<link rel="canonical" href="${url}">${alternates.join("")}
				<meta property="og:url" content="${url}"><meta property="og:image" content="${image}">
				<meta name="twitter:image" content="${image}"></head>`;
		}
		// Titles can match across locales, but not across pages in the same locale.
		for (const locale of i18n.languages) {
			for (const path of ["/", "/docs"]) {
				const url = localizedPath(path, locale);
				const dir = join(root, url);
				await mkdir(dir, { recursive: true });
				await writeFile(join(dir, "index.html"), head(url, path === "/" ? "Home" : "Docs"));
			}
		}
		await writeFile(join(root, "social.png"), "");
		const script = fileURLToPath(new URL("../check-metadata.mjs", import.meta.url));
		const check = () => spawnSync("bun", [script], { cwd, encoding: "utf8", timeout: 5000 });
		const valid = check();
		expect(valid.status, valid.stderr).toBe(0);

		const docs = head("/docs", "Docs");
		for (const [html, diagnostic] of [
			[head("/docs", "Home"), "share the title"],
			[docs.replace("<head>", "<head><title>Extra</title>"), "expected one title"],
			[
				docs.replace("<head>", '<head><meta name="description" content="Extra">'),
				"duplicate description",
			],
			[docs.replace('rel="canonical"', 'rel="other"'), "wrong canonical"],
			[docs.replace('hreflang="ja"', 'hreflang="xx"'), "wrong hreflang for ja"],
			[docs.replace('hreflang="ja"', 'hreflang="en"'), "duplicate hreflang"],
			[docs.replace('property="og:image"', 'name="og:image"'), "missing og:image"],
			[docs.replace("A CLI framework", " "), "missing title or description"],
			[docs.replaceAll(image, absoluteUrl("/docs")), "missing /docs"],
		] as const) {
			await writeFile(join(root, "docs/index.html"), html);
			const result = check();
			expect(result.status, diagnostic).toBe(1);
			expect(result.stderr).toContain(diagnostic);
		}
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

it("sitemap lists each Fumadocs page once, including the docs index", async () => {
	expect(source.getPage([])?.url).toBe("/docs");
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TanStack types `handlers` as a map or a factory of handlers that take a request context; this route declares a map whose GET takes none.
	const handlers = sitemap.options.server?.handlers as { GET: () => Promise<Response> };
	const response = await handlers.GET();
	const xml = await response.text();
	const locations = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]);
	expect(response.headers.get("Content-Type")).toBe("application/xml");
	expect(locations).toEqual([
		absoluteUrl("/"),
		...gt.locales.map((locale) => absoluteUrl(`/${locale}`)),
		...source.getPages().map((page) => absoluteUrl(page.url)),
	]);
	expect(new Set(locations).size).toBe(locations.length);
});

it("links only the individual Markdown routes from /llms.txt", async () => {
	const index = await serveDocsText(new Request(absoluteUrl("/llms.txt")));
	const text = await index.text();
	expect(text).toContain(`# CrustJS ${uiMessages.es.docs}\n`);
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

it("landing module list links every module page", () => {
	const linked = MODULES.flatMap((m) => (m.doc ? [m.doc] : []));
	const pages = source
		.getPages("en")
		.filter((page) => page.slugs.length === 2 && page.slugs[0] === "modules")
		.map((page) => page.slugs.join("/"));
	// Sorted in place: the docs app's `lib` is ES2022, without `toSorted`.
	linked.sort();
	pages.sort();
	expect(linked).toEqual(pages);
});

it("landing badges match the manifests shipped with this release", () => {
	const versions = new Map(Object.values(PACKAGES).map((pkg) => [pkg.name, pkg.version]));
	for (const m of MODULES) {
		const owner = m.pkg.startsWith("crustjs/") ? "crustjs" : m.pkg;
		expect(m.version).toBe(versions.get(owner));
	}
});

it("every landing snippet the page renders exists on disk", async () => {
	// vite/landing-twoslash.ts reads these at build time; a typo would only surface as a build failure.
	const { SNIPPET_SOURCES } = await import("../src/components/landing/snippets");
	for (const { file } of Object.values(SNIPPET_SOURCES)) {
		expect((await stat(new URL(`../${file}`, import.meta.url))).isFile()).toBe(true);
	}
});

type JsxElement = Extract<MdastRoot["children"][number], { type: "mdxJsxFlowElement" }>;

const attribute = (node: JsxElement, name: string) =>
	node.attributes.find((entry) => entry.type === "mdxJsxAttribute" && entry.name === name)?.value;

it("landing scaffold tabs match the Quick start `npm` fence and share its group", async () => {
	const quickStart = await readFile(
		new URL("../content/docs/quick-start.mdx", import.meta.url),
		"utf8",
	);
	const scaffoldLine = /```npm\n(.*)\n/.exec(quickStart)?.[1];
	expect(scaffoldLine).toBe(SCAFFOLD_COMMANDS.npm);
	if (scaffoldLine === undefined) {
		throw new Error("Expected an `npm` fence in the Quick start");
	}

	const tree: MdastRoot = {
		type: "root",
		children: [{ type: "code", lang: "npm", value: scaffoldLine }],
	};
	// Same transform and options the docs build applies to that fence.
	const remarkNpmOptions = { persist: { id: "package-manager" } };
	expect(docsConfig.mdxOptions).toMatchObject({ remarkNpmOptions });
	await remarkNpm(remarkNpmOptions)(tree, new VFile(), () => {});
	const [tabs] = tree.children;
	if (tabs?.type !== "mdxJsxFlowElement") {
		throw new Error(`Expected the fence to become a JSX element, got ${tabs?.type}`);
	}
	expect(tabs.name).toBe("CodeBlockTabs");
	const landingSource = await readFile(
		new URL("../src/routes/{-$lang}/index.tsx", import.meta.url),
		"utf8",
	);
	const landingGroup = /const PACKAGE_MANAGER_GROUP_ID = "([^"]+)"/.exec(landingSource)?.[1];
	expect(landingGroup).toBeDefined();
	expect(landingSource).toMatch(/<Tabs\s[^>]*groupId=\{PACKAGE_MANAGER_GROUP_ID\}/);
	expect(attribute(tabs, "groupId")).toBe(landingGroup);
	const commands = Object.fromEntries(
		tabs.children.flatMap((child) => {
			if (!("name" in child) || child.name !== "CodeBlockTab") {
				return [];
			}
			const [code] = child.children;
			if (child.type !== "mdxJsxFlowElement" || code?.type !== "code") {
				throw new Error(`Expected a tab to hold a code block, got ${child.type} > ${code?.type}`);
			}
			return [[attribute(child, "value"), code.value]];
		}),
	);
	expect(commands).toEqual(SCAFFOLD_COMMANDS);
});
