import { runTui } from "@crustjs/tui/vercel";
import { defineCommand, execute } from "crustjs";
import { text } from "tui";

const app = defineCommand("app").action(({ signal }) =>
	runTui(
		({ stop }) => ({
			view(frame) {
				text(frame, 0, 0, "Hello! Press q to quit.");
			},
			keys(key) {
				if (!key.alone || key.text !== "q") {
					return false;
				}
				stop();
				return true;
			},
		}),
		{ signal },
	),
);

await execute(app);
