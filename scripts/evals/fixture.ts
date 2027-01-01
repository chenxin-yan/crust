import { defineCommand, execute } from "crustjs";
import { didYouMean, help, json } from "crustjs/extensions";

const deployments = [
	{ id: "d-18", project: "Cedar", state: "inactive" },
	{ id: "d-42", project: "Cedar", state: "active" },
	{ id: "d-73", project: "Cedar", state: "inactive" },
	{ id: "d-56", project: "Birch", state: "inactive" },
	{ id: "d-29", project: "Birch", state: "active" },
];

const list = defineCommand("list", { description: "List deployments for a project" })
	.flags({
		project: { type: "string", required: true, description: "Project name" },
		cursor: { type: "string", description: "Continue from a previous page" },
	})
	.action(({ flags, stderr }) => {
		const rows = deployments.filter((row) => row.project === flags.project);
		if (flags.cursor !== undefined) {
			if (flags.cursor !== "more" || rows.length <= 2) {
				throw new Error("Invalid cursor");
			}
			return { items: rows.slice(2) };
		}
		const items = rows.slice(0, 2);
		if (rows.length > items.length) {
			const message = "Partial results. Continue with --cursor more.";
			if (process.env.EVAL_GUIDANCE === "structured") {
				return { items, notice: { message, nextCursor: "more" } };
			}
			stderr(message);
		}
		return { items };
	})
	.print(({ items, notice }, { stdout }) => {
		if (notice) {
			stdout(notice.message);
		}
		for (const row of items) {
			stdout(`${row.id} ${row.project} ${row.state}`);
		}
	});

export const app = defineCommand("deployments").extend(help(), json(), didYouMean()).add(list);

if (import.meta.main) {
	await execute(app);
}
