import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isJsonObject } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";
import { onTestFinished } from "vite-plus/test";

export function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "crust-openapi-"));
	onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
	return dir;
}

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
