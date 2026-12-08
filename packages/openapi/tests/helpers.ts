import type { Server } from "node:net";

import { isJsonObject } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";

/** The JSON object `value` is, or an error that names what was not one. */
export function jsonObject(value: JsonValue | undefined, what: string): JsonObject {
	if (!isJsonObject(value)) {
		throw new Error(`Expected ${what} to be a JSON object`);
	}
	return value;
}

/** The value, or an error that names what was missing. */
export function defined<T>(value: T | null | undefined, what: string): T {
	if (value === null || value === undefined) {
		throw new Error(`Expected ${what}`);
	}
	return value;
}

/** The TCP port `server` listens on. */
export function portOf(server: Server): number {
	const address = server.address();
	if (address === null || typeof address === "string") {
		throw new Error("Expected the server to listen on a TCP port");
	}
	return address.port;
}
