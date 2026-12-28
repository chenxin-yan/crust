export const TELEMETRY_TIMEOUT_MS = 250;

// Aborting fetch can leave Node's TLS handshake alive after the promise rejects.
export function postTelemetry(url: string, body: string, signal: AbortSignal): Promise<void> {
	const { Agent, globalAgent, request } = process.getBuiltinModule("node:https");
	const limits = { timeout: TELEMETRY_TIMEOUT_MS, signal };
	// During CONNECT the proxy socket still belongs to the agent, not the
	// request. Bound tunnel setup and the subsequent TLS handshake as well.
	let agent = globalAgent;
	if (globalAgent.options.proxyEnv) {
		agent = new Agent({ ...globalAgent.options, ...limits });
		// TODO: Remove when Node closes refused CONNECT sockets and applies the
		// request signal while waiting for a complete proxy response.
		const connect = agent.createConnection.bind(agent);
		agent.createConnection = (options, callback) => {
			const pending = connect(options, (error, socket) => {
				if (error) {
					socket?.destroy();
				}
				callback?.(error, socket);
			});
			// A trickle of header bytes defeats the agent's idle timeout.
			if (pending) {
				process.getBuiltinModule("node:stream").addAbortSignal(signal, pending);
			}
			return pending;
		};
	}
	return new Promise((resolve, reject) => {
		const req = request(
			url,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				agent,
				...limits,
			},
			(response) => {
				response.destroy();
				resolve();
			},
		);
		req.on("error", reject);
		req.end(body);
	});
}
