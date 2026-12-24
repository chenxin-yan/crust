import { runTui } from "../../src/vercel.ts";

let sent = false;
try {
	await runTui(
		() => ({
			view() {
				if (sent) {
					return;
				}
				sent = true;
				setImmediate(() => {
					if (process.argv[2] === "signal") {
						process.kill(process.pid, "SIGTERM");
					} else {
						process.stdin.emit("data", Buffer.from("\u0003"));
					}
				});
			},
		}),
		{ onSignal: (signal) => console.log(`cleanup:${signal}`) },
	);
} catch (error) {
	if (!(error instanceof Error)) {
		throw error;
	}
	console.log(`cleanup:${error.name}`);
}
