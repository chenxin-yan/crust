const priorities = { debug: 0, info: 1, warn: 2, error: 3, silent: 4 };

export type LogLevel = Exclude<keyof typeof priorities, "silent">;
// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- custom sinks receive arbitrary application values, without conversion.
export type LogFields = Readonly<Record<string, unknown>>;

export interface LogEvent {
	readonly level: LogLevel;
	readonly message: string;
	readonly fields: LogFields;
}

export type LogSink = (event: LogEvent) => void;

export interface LoggerOptions {
	/** Receives each enabled event synchronously. */
	readonly sink: LogSink;
	/** Minimum severity to emit. @default "info" */
	readonly level?: LogLevel | "silent";
	/** Defaults overridden by child and event fields. */
	readonly fields?: LogFields;
}

export interface Logger {
	debug(message: string, fields?: LogFields): void;
	info(message: string, fields?: LogFields): void;
	warn(message: string, fields?: LogFields): void;
	error(message: string, fields?: LogFields): void;
	child(fields: LogFields): Logger;
}

/** Read once, without turning a failed getter into a failed command or logging its exception. */
export function readField<T, Key extends keyof T>(fields: T, key: Key): T[Key] | "[Unreadable]" {
	try {
		return fields[key];
	} catch {
		return "[Unreadable]";
	}
}

export function entries(fields: LogFields): Array<[string, unknown]> {
	try {
		return Object.keys(fields).map((key) => [key, readField(fields, key)]);
	} catch {
		// A revoked proxy cannot even enumerate its names.
		return [];
	}
}

/** Create a headless logger. No sink or output policy is implicit. */
export function createLogger({ sink, level = "info", fields }: LoggerOptions): Logger {
	const threshold = priorities[level];
	function logger(context: ReadonlyArray<LogFields>): Logger {
		const emit = (severity: LogLevel) => (message: string, extra?: LogFields) => {
			if (priorities[severity] < threshold) {
				return;
			}
			const sources = extra ? [...context, extra] : context;
			sink({ level: severity, message, fields: Object.fromEntries(sources.flatMap(entries)) });
		};
		return {
			debug: emit("debug"),
			info: emit("info"),
			warn: emit("warn"),
			error: emit("error"),
			child: (child) => logger([...context, child]),
		};
	}
	return logger(fields ? [fields] : []);
}
