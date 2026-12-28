import { absoluteUrl, siteConfig } from "./seo.ts";

export async function githubStars(): Promise<number | null> {
	try {
		const repo = new URL(siteConfig.githubUrl).pathname;
		const response = await fetch("https://api.github.com/repos" + repo, {
			headers: { "User-Agent": "crust-docs" },
			signal: AbortSignal.timeout(2000),
		});
		if (response.ok) {
			const data: unknown = await response.json();
			if (
				data &&
				typeof data === "object" &&
				"stargazers_count" in data &&
				typeof data.stargazers_count === "number" &&
				Number.isSafeInteger(data.stargazers_count) &&
				data.stargazers_count >= 0
			) {
				return data.stargazers_count;
			}
		}
	} catch {
		// A star count is optional, not a prerequisite for serving the docs.
	}
	return null;
}

const key = absoluteUrl("/api/github-stars");
// An error from another isolate must not replace a successful refresh.
const backoffKey = key + "?unavailable";

function starResponse(stars: number | null) {
	return Response.json(stars, {
		headers: { "Cache-Control": stars === null ? "public, max-age=60" : "public, max-age=300" },
	});
}

async function refresh(cache: Cache) {
	const stars = await githubStars();
	await cache.put(stars === null ? backoffKey : key, starResponse(stars));
	return stars;
}

// Capture the batch before any cache I/O. A slow miss can still use its batch's
// completed refresh, while later visits start with a fresh cache lookup.
let batch: { refresh?: Promise<number | null> } = {};

export async function serveGithubStars() {
	const current = batch;
	const cache = await caches.open("github-stars");
	const cached = (await cache.match(key)) ?? (await cache.match(backoffKey));
	if (cached) {
		return cached;
	}

	current.refresh ??= refresh(cache).finally(() => {
		batch = {};
	});
	return starResponse(await current.refresh);
}
