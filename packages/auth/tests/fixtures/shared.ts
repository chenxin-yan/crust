// What the fixtures share. Kept free of the test runner: a fixture is run by Node and Bun alone.
import type { Server } from "node:net";

/** The `code` of a thrown error, when it has a string one. */
export function codeOf(error: unknown): string | undefined {
	return error instanceof Error && "code" in error && typeof error.code === "string"
		? error.code
		: undefined;
}

/** The `reason` of a thrown error, when it has a string one. */
export function reasonOf(error: unknown): string | undefined {
	return error instanceof Error && "reason" in error && typeof error.reason === "string"
		? error.reason
		: undefined;
}

/** The TCP port `server` listens on; throws when it listens on none. */
export function portOf(server: Pick<Server, "address">): number {
	const address = server.address();
	if (address === null || typeof address === "string") {
		throw new Error("Expected a server listening on a TCP port");
	}
	return address.port;
}
