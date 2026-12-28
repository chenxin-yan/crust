import { rejects } from "node:assert/strict";
import http from "node:http";
import { createServer } from "node:net";

import { postTelemetry, TELEMETRY_TIMEOUT_MS } from "../../src/telemetry-request.ts";

const mode = process.argv[2];
// Only the client should keep this process alive.
const server = createServer((socket) => {
	socket.unref();
	if (mode === "direct") {
		process.stdout.write("direct\n");
		return;
	}
	socket.once("data", (chunk: Buffer) => {
		if (!chunk.toString().startsWith("CONNECT ")) {
			throw new Error("Bypassed the configured proxy");
		}
		if (mode === "tunnel") {
			socket.write("HTTP/1.1 200 Connection established\r\n\r\n");
			socket.once("data", () => process.stdout.write("tunnel\n"));
		} else {
			process.stdout.write("proxy\n");
		}
	});
});
await new Promise<void>((resolve) => {
	server.listen(0, "127.0.0.1", resolve);
});
server.unref();
const address = server.address();
if (!address || typeof address === "string") {
	throw new Error("Expected a TCP port");
}
const host = `127.0.0.1:${address.port}`;
if (mode !== "direct") {
	http.setGlobalProxyFromEnv({ HTTPS_PROXY: `http://${host}` });
}
await rejects(postTelemetry(`https://${host}/`, "{}", AbortSignal.timeout(TELEMETRY_TIMEOUT_MS)));
