import { rejects } from "node:assert/strict";
import { createServer } from "node:net";

import { postTelemetry } from "../../src/telemetry-request.ts";

// Only the client should keep this process alive.
const server = createServer((socket) => {
	socket.unref();
	process.stdout.write("connected\n");
});
await new Promise<void>((resolve) => {
	server.listen(0, "127.0.0.1", resolve);
});
server.unref();
const address = server.address();
if (!address || typeof address === "string") {
	throw new Error("Expected a TCP port");
}
await rejects(
	postTelemetry(`https://127.0.0.1:${address.port}/`, "{}", new AbortController().signal),
	{ name: "AbortError" },
);
