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

export async function serveGithubStars() {
	const cache = await caches.open("github-stars");
	const key = absoluteUrl("/api/github-stars");
	const cached = await cache.match(key);
	if (cached) {
		return cached;
	}

	const stars = await githubStars();
	// Back off briefly on GitHub errors instead of retrying on every visit.
	const response = Response.json(stars, {
		headers: { "Cache-Control": stars === null ? "public, max-age=60" : "public, max-age=300" },
	});
	await cache.put(key, response.clone());
	return response;
}
