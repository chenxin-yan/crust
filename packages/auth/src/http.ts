import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";

import {
	AbortError,
	AuthError,
	HttpError,
	NetworkError,
	OAuthError,
	oauthErrorCode,
	ResponseTooLargeError,
	TimeoutError,
} from "./errors.ts";

/** Response body cap for every authorization-server request. */
export const MAX_RESPONSE_BYTES: number = 1024 * 1024;
/** Discovery, token and device requests. */
const REQUEST_TIMEOUT_MS = 30_000;
/** Revocation requests. */
export const REVOCATION_TIMEOUT_MS = 10_000;

/** The `fetch` the library calls; injectable for tests and custom transports. */
export type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/** A signal linked by {@link linkSignal}; `clear()` stops its timer and unlinks it. */
interface LinkedSignal {
	signal: AbortSignal;
	clear(): void;
}

/** A signal that aborts with {@link AbortError} on `signal`, or with `onTimeout()` after `ms`. */
export function linkSignal(
	signal: AbortSignal | undefined,
	ms: number,
	onTimeout: () => Error = () => new TimeoutError(),
): LinkedSignal {
	const controller = new AbortController();
	// setTimeout, not AbortSignal.timeout(), so fake timers drive it in tests.
	const timer = setTimeout(() => controller.abort(onTimeout()), ms);
	const onAbort = () => controller.abort(new AbortError());
	if (signal?.aborted) {
		onAbort();
	} else {
		signal?.addEventListener("abort", onAbort, { once: true });
	}
	return {
		signal: controller.signal,
		clear() {
			clearTimeout(timer);
			signal?.removeEventListener("abort", onAbort);
		},
	};
}

/** Rejects with {@link AbortError} when `signal` is already aborted. */
export function throwIfAborted(signal: AbortSignal | undefined): void {
	if (signal?.aborted) {
		throw new AbortError();
	}
}

/** Status and parsed JSON body (`undefined` when the body is not JSON). */
export interface JsonResponse {
	status: number;
	body: JsonValue | undefined;
}

/**
 * Sends one request to the authorization server: never follows a redirect, caps
 * the body while streaming and enforces a timeout. The request is
 * sent once; nothing here retries.
 */
export async function requestJson(
	fetchImpl: Fetch,
	url: string,
	init: { method: "GET" | "POST"; headers?: Record<string, string>; body?: URLSearchParams },
	options: { signal?: AbortSignal | undefined; timeoutMs?: number },
): Promise<JsonResponse> {
	throwIfAborted(options.signal);
	const link = linkSignal(options.signal, options.timeoutMs ?? REQUEST_TIMEOUT_MS);
	try {
		const response = await fetchImpl(url, {
			method: init.method,
			headers: { accept: "application/json", ...init.headers },
			body: init.body ?? null,
			redirect: "manual",
			signal: link.signal,
		});
		if ((response.status >= 300 && response.status < 400) || response.type === "opaqueredirect") {
			await response.body?.cancel().catch(() => {});
			throw new HttpError(response.status);
		}
		const text = await readCapped(response);
		let body: JsonValue | undefined;
		try {
			body = parseJsonText(text);
		} catch {
			body = undefined;
		}
		return { status: response.status, body };
	} catch (error) {
		if (link.signal.aborted) {
			throw link.signal.reason;
		}
		if (error instanceof AuthError) {
			throw error;
		}
		// Transport and stream failures carry no message, property or cause of their own.
		const networkError = new NetworkError();
		if (fetchImpl === globalThis.fetch && isConnectFailure(error)) {
			unsentRequests.add(networkError);
		}
		throw networkError;
	} finally {
		link.clear();
	}
}

/**
 * Network errors of requests that provably never reached the server: the runtime's own `fetch`
 * failed to resolve or connect on its single attempt. Kept off the error object.
 */
export const unsentRequests: WeakSet<NetworkError> = new WeakSet();

const CONNECT_FAILURES = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED"]);

/**
 * A DNS or connect failure of the built-in `fetch`, before any request byte was written: Node
 * (undici) reports its string `code` on the `cause` of a `TypeError`, Bun on the error itself. Other
 * errors, such as a reset after the request was written, a timeout or TLS, or a code that is not a
 * string, may follow a sent request.
 */
function isConnectFailure(error: unknown): boolean {
	if (!(error instanceof TypeError)) {
		return false;
	}
	try {
		const code = "code" in error ? error.code : undefined;
		if (code !== undefined && code !== null) {
			return typeof code === "string" && CONNECT_FAILURES.has(code);
		}
		const { cause } = error;
		if (typeof cause !== "object" || cause === null || !("code" in cause)) {
			return false;
		}
		const causeCode = cause.code;
		return typeof causeCode === "string" && CONNECT_FAILURES.has(causeCode);
	} catch {
		// An error whose fields throw can't be classified, so it may follow a sent request.
		return false;
	}
}

async function readCapped(response: Response): Promise<string> {
	// A refused body is cancelled without waiting: one branch of a teed stream settles its cancel
	// only once the other branch is cancelled too, which may be never.
	if (Number(response.headers.get("content-length")) > MAX_RESPONSE_BYTES) {
		void response.body?.cancel().catch(() => {});
		throw new ResponseTooLargeError();
	}
	if (!response.body) {
		return "";
	}
	// A custom fetch's Response can carry a stream of anything: each chunk is checked.
	const reader = response.body.getReader();
	const chunks: Array<Uint8Array> = [];
	let total = 0;
	try {
		for (;;) {
			const result = await reader.read();
			if (result.done) {
				break;
			}
			const value: unknown = result.value;
			if (!process.getBuiltinModule("node:util").types.isUint8Array(value)) {
				void reader.cancel().catch(() => {});
				throw new TypeError("The response body is not bytes");
			}
			// One copy, of at most a byte past what the cap still allows: `slice` reads the chunk's own
			// length once, not a byteLength property the stream may have set, and a chunk over shared
			// memory that grows meanwhile cannot make the copy longer.
			const remaining = MAX_RESPONSE_BYTES - total;
			const bytes = Uint8Array.prototype.slice.call(value, 0, remaining + 1);
			if (bytes.byteLength > remaining) {
				void reader.cancel().catch(() => {});
				throw new ResponseTooLargeError();
			}
			total += bytes.byteLength;
			chunks.push(bytes);
		}
	} finally {
		try {
			reader.releaseLock();
		} catch {
			// Unlocking is for a fetch that keeps its Response; it never replaces the error reported.
		}
	}
	return Buffer.concat(chunks).toString("utf8");
}

/** A JSON object body, or `undefined`. */
export function jsonObject(body: JsonValue | undefined): JsonObject | undefined {
	return isJsonObject(body) ? body : undefined;
}

/**
 * The error for a failed OAuth response: an allowlisted {@link OAuthError} when
 * the body is a JSON object with a string `error`, otherwise {@link HttpError}. Nothing from
 * the body except the allowlisted code is kept.
 */
export function oauthFailure(response: JsonResponse): OAuthError | HttpError {
	const error = jsonObject(response.body)?.error;
	return typeof error === "string"
		? new OAuthError(oauthErrorCode(error), response.status)
		: new HttpError(response.status);
}
