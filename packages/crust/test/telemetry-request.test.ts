import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import type { Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { which } from "@crustjs/utils/process";
import { expect, it, onTestFinished } from "vite-plus/test";

import { postTelemetry } from "../src/telemetry-request.ts";

async function listen(server: Server) {
	onTestFinished(() => {
		server.close();
	});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const address = server.address();
	if (!address || typeof address === "string") {
		throw new Error("Expected a TCP port");
	}
	return `127.0.0.1:${address.port}`;
}

it.skipIf(!("setGlobalProxyFromEnv" in http) || !which("openssl"))(
	"delivers one HTTPS POST through CONNECT and bypasses the proxy for NO_PROXY",
	async () => {
		const dir = mkdtempSync(join(tmpdir(), "crust-telemetry-tls-"));
		onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
		const key = join(dir, "key.pem");
		const ec = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes"];
		const subject = ["-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"];
		const cert = execFileSync(
			"openssl",
			["req", "-x509", ...ec, "-keyout", key, "-days", "1", ...subject],
			{ timeout: 10_000, stdio: "pipe" },
		);

		const received: Array<string> = [];
		const origin = https.createServer({ key: readFileSync(key), cert }, (req, res) => {
			let body = "";
			req.setEncoding("utf8").on("data", (chunk: string) => {
				body += chunk;
			});
			req.on("end", () => {
				received.push(`${req.method} ${req.url} ${req.headers["content-type"]} ${body}`);
				res.writeHead(204).end();
			});
		});
		const host = await listen(origin);
		const tunnels: Array<string | undefined> = [];
		const proxy = http.createServer().on("connect", (req, socket) => {
			tunnels.push(req.url);
			socket.write("HTTP/1.1 200 Connection established\r\n\r\n");
			// Hand the tunnel to the local TLS server without forwarding traffic off-host.
			origin.emit("connection", socket);
		});
		const HTTPS_PROXY = `http://${await listen(proxy)}`;
		const body = '{"command":"build"}';
		for (const NO_PROXY of ["", "127.0.0.1"]) {
			const restore = http.setGlobalProxyFromEnv({ HTTPS_PROXY, NO_PROXY });
			try {
				https.globalAgent.options.ca = cert;
				await postTelemetry(`https://${host}/events`, body, AbortSignal.timeout(3000));
			} finally {
				restore();
			}
			expect(tunnels).toEqual([host]);
			expect(received).toEqual([`POST /events application/json ${body}`]);
			received.length = 0;
		}
	},
	20_000,
);
