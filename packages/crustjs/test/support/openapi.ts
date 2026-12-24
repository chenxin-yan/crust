import type { Server } from "node:net";

import { isJsonObject } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";

export function jsonObject(value: JsonValue | undefined, what: string): JsonObject {
	if (!isJsonObject(value)) {
		throw new Error(`Expected ${what} to be a JSON object`);
	}
	return value;
}

export function portOf(server: Server): number {
	const address = server.address();
	if (address === null || typeof address === "string") {
		throw new Error("Expected the server to listen on a TCP port");
	}
	return address.port;
}
