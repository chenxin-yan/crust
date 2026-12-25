import { Button } from "tui";

import { runTui } from "../../src/vercel.ts";

const inline = process.argv[2] === "inline";
const click = "\u001b[<0;2;1M\u001b[<0;2;1m";
let presses = 0;
let interrupted = false;
let sent = false;
try {
	await runTui(
		() => ({
			view(frame) {
				if (!process.stdin.isRaw) {
					throw new Error("redrew after terminal restoration");
				}
				Button.Root(
					frame,
					{
						label: interrupted ? "Final" : "Ready",
						onPress() {
							presses++;
						},
					},
					(root) => Button.Content(root, frame.rect),
				);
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
						// Only the click before Ctrl+C should reach the button.
						process.stdin.emit("data", Buffer.from(`${click}\u0003${click}x\u0003`));
					}
				});
			},
			keys(key) {
				if (key.ctrl && key.base === "c") {
					interrupted = true;
				}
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
	console.log(`cleanup:${error.name} presses:${presses}`);
}
