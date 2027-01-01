import { run, defineCommand } from "crustjs";

const app = defineCommand("tool").add(
	defineCommand("sync").action(async function* ({ stderr }) {
		for (const file of ["a.txt", "b.txt"]) {
			stderr(`Syncing ${file}`);
			yield { file };
		}
		return { synced: 2 };
	}),
);

const outcome = await run(
	app,
	["sync"],
	{},
	{
		stderr: (chunk) => {
			process.stderr.write(chunk);
		},
		onEvent: (event) => console.log(event),
	},
);
if (outcome.status === "completed") {
	console.log(outcome.events); // => [{ file: "a.txt" }, { file: "b.txt" }]
	console.log(outcome.result); // => { synced: 2 }
}
