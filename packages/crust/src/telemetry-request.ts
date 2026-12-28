const TIMEOUT_MS = 250;

// Aborting fetch can leave Node's TLS handshake alive after the promise rejects.
export function postTelemetry(url: string, body: string, signal: AbortSignal): Promise<void> {
	const { Agent, globalAgent, request } = process.getBuiltinModule("node:https");
	const limits = {
		timeout: TIMEOUT_MS,
		signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
	};
	// During CONNECT the proxy socket still belongs to the agent, not the
	// request. Bound tunnel setup and the subsequent TLS handshake as well.
	const agent = globalAgent.options.proxyEnv
		? new Agent({ ...globalAgent.options, ...limits })
		: globalAgent;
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
