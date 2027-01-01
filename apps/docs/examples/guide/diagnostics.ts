//#region report
import { defineCommand, defineDiagnostic, run } from "crustjs";

export const truncated = defineDiagnostic("TRUNCATED", (limit: number) => ({
	level: "warning",
	message: `Showing only the first ${limit} items.`,
	details: { limit },
}));

export const list = defineCommand("list").action(({ report }) => {
	const items = ["api", "web", "worker"];
	const limit = 2;
	if (items.length > limit) {
		report(truncated(limit));
	}
	return { items: items.slice(0, limit), hasMore: items.length > limit };
});
//#endregion

//#region inspect
const outcome = await run(list, []);
export const limits = outcome.diagnostics
	.filter(truncated.is)
	.map((record) => record.details.limit);
//#endregion
