import { errorDetails, isErrorCode, isJsonObject, stringifyJsonValue } from "@crustjs/utils/json";
import type { JsonCompatible, JsonObject } from "@crustjs/utils/json";

import { isExitCode } from "../command/failure-status.ts";
import type { UnknownKeysBrand } from "../validation/shared.ts";

interface ErrorFields {
	readonly message: string;
	readonly details?: object | undefined;
	readonly exitCode?: number | undefined;
	readonly cause?: unknown;
}

type DetailsOf<Fields> = Fields extends unknown
	? "details" extends keyof Fields
		? Fields["details"]
		: undefined
	: never;

type ExitCodeOf<Fields> = Fields extends unknown
	? "exitCode" extends keyof Fields
		? Exclude<Fields["exitCode"], undefined> | (undefined extends Fields["exitCode"] ? 1 : never)
		: 1
	: never;

type PublicDetails<T> = T extends ReadonlyArray<unknown> ? never : JsonCompatible<T>;

/** An instance of a constructor returned by {@link defineError}. */
export interface ApplicationError<
	Code extends string,
	Details,
	ExitCode extends number = number,
> extends Error {
	readonly code: Code;
	readonly details: Details;
	readonly [errorDetails]: Details;
	readonly exitCode: ExitCode;
}

/**
 * Define an application error. Only the code, message and JSON details are public
 * under `--json`. The optional cause stays on the Error. The exit code defaults to 1.
 *
 * @see https://crustjs.com/docs/api/errors#defineerrorcode-make
 */
export function defineError<
	Code extends string,
	Args extends ReadonlyArray<unknown>,
	const Fields extends ErrorFields,
>(
	code: string extends Code ? never : Code,
	make: (...args: Args) => Fields &
		UnknownKeysBrand<Fields, ErrorFields> & {
			readonly details?: PublicDetails<DetailsOf<Fields>> | undefined;
			readonly exitCode?: Exclude<ExitCodeOf<Fields>, 0> | undefined;
		},
): new (...args: Args) => ApplicationError<Code, DetailsOf<Fields>, ExitCodeOf<Fields>>;
export function defineError<Args extends ReadonlyArray<unknown>>(
	code: string,
	make: (...args: Args) => ErrorFields,
): new (...args: Args) => ApplicationError<string, JsonObject | undefined> {
	if (!isErrorCode(code)) {
		throw new TypeError(
			"Expected an error code of 1–64 ASCII letters, digits, underscores, dots or dashes, starting with a letter.",
		);
	}
	return class extends Error {
		readonly code = code;
		readonly exitCode: number;
		readonly details: JsonObject | undefined;

		get [errorDetails]() {
			return this.details;
		}

		constructor(...args: Args) {
			const fields = make(...args);
			super(fields.message, fields);
			const { exitCode = 1, details } = fields;
			if (!isExitCode(exitCode) || exitCode === 0) {
				throw new RangeError(`${code}: expected an error exitCode from 1 to 255.`, {
					cause: this.cause,
				});
			}
			this.exitCode = exitCode;
			if (details !== undefined) {
				try {
					const { value } = stringifyJsonValue(details);
					if (isJsonObject(value)) {
						this.details = value;
						return;
					}
				} catch {
					throw new TypeError(`${code}: invalid JSON error details.`, { cause: this.cause });
				}
				throw new TypeError(`${code}: expected error details to be a JSON object.`, {
					cause: this.cause,
				});
			}
		}
	};
}
