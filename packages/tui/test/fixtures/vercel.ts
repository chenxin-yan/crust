import { text } from "tui";

import { runTui } from "../../src/vercel.ts";

const inline = process.argv[2] === "inline";
let sent = false;
try {
	await runTui(
		() => ({
			view(frame) {
				if (!process.stdin.isRaw) {
					throw new Error("redrew after terminal restoration");
				}
				if (inline) {
					text(frame, 0, 0, sent ? "Final" : "Ready");
				}
				if (sent) {
					return;
				}
				sent = true;
				setImmediate(() => {
					if (process.argv[2] === "signal") {
						process.kill(process.pid, "SIGTERM");
					} else if (process.argv[2] === "focus") {
						process.stdin.emit("data", Buffer.from("\u001b[I"));
					} else {
						process.stdin.emit("data", Buffer.from("\u0003x\u0003"));
					}
				});
			},
			keys(key) {
				if (key.text === "x") {
					throw new Error("received input after Ctrl+C");
				}
				return false;
			},
		}),
		{
			...(inline && { rows: 2 }),
			mouse: true,
			onFocusChange() {
				throw Object.assign(new Error("focus failed"), { name: "FocusError" });
			},
			onSignal: (signal) => console.log(`cleanup:${signal}`),
		},
	);
} catch (error) {
	if (!(error instanceof Error)) {
		throw error;
	}
	console.log(`cleanup:${error.name}`);
}
