// Aborting fetch can leave Node's TLS handshake alive after the promise
// rejects. Use Node's default agent so configured proxies still apply.
export function postTelemetry(url: string, body: string, signal: AbortSignal): Promise<void> {
	const { request } = process.getBuiltinModule("node:https");
	return new Promise((resolve, reject) => {
		const req = request(
			url,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				signal: AbortSignal.any([signal, AbortSignal.timeout(250)]),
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
