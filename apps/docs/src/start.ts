import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";

const errors = createMiddleware().server(async ({ request, next }) => {
	if (new URL(request.url).pathname === "/api/telemetry") {
		return next();
	}
	try {
		return await next();
	} catch (error) {
		await report(request, error);
		throw error;
	}
});

async function report(request: Request, error: unknown) {
	try {
		const { handleFault } = await import("./lib/server-fault.server");
		handleFault(request, error);
	} catch {
		// Preserve the original failure.
	}
}

const csrfMiddleware = createCsrfMiddleware({
	filter: (ctx) => ctx.handlerType === "serverFn",
});

export const startInstance = createStart(() => {
	return {
		requestMiddleware: [csrfMiddleware, errors],
	};
});
