// Aborting fetch can leave Node's TLS handshake alive after the promise
// rejects. Own the connection and close it as soon as we get a response.
export function postTelemetry(url: string, body: string, signal: AbortSignal): Promise<void> {
	const { request } = process.getBuiltinModule("node:https");
	return new Promise((resolve, reject) => {
		const req = request(
			url,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				agent: false,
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
