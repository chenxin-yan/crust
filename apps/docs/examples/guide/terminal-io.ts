//#region write
import { defineCommand } from "crustjs";

// `ls -1 -0`: names separated by NUL, with no newline at the end.
export const list = defineCommand("ls")
	.flags({ null: { type: "boolean", short: "0" } })
	.action(({ flags, stdout }) => {
		const names = ["a.txt", "b.txt"];
		// [!code highlight:2]
		if (flags.null) {
			stdout.write(names.map((name) => `${name}\0`).join(""));
		} else {
			stdout(names.join("\n"));
		}
	});
//#endregion

//#region terminal
import { table } from "@crustjs/format";

const rows = [
	{ name: "api", state: "running" },
	{ name: "worker", state: "stopped" },
];

export const status = defineCommand("status")
	.action(() => rows)
	.print((services, { stdout }) => {
		// [!code highlight:3]
		if (!stdout.isTTY) {
			return services.map(({ name, state }) => `${name}\t${state}`).join("\n");
		}
		return table(services, { columns: ["name", "state"] });
	});
//#endregion

//#region stdin
import { readFile } from "node:fs/promises";

// `wc -l [file]`: a file, or stdin for `-` or no file.
export const lines = defineCommand("wc")
	.args({ name: "file", type: "string" })
	.action(async ({ args, stdin, stdout }) => {
		let text: string;
		if (args.file !== undefined && args.file !== "-") {
			text = await readFile(args.file, "utf8");
		} else {
			// [!code highlight:4]
			if (stdin.isTTY) {
				throw Object.assign(new Error("Pass a file, or pipe text to stdin."), { exitCode: 2 });
			}
			text = await stdin.text();
		}
		stdout(String(text.split("\n").length - 1));
	});
//#endregion

//#region stream
export const upper = defineCommand("upper").action(async ({ stdin, stdout }) => {
	const decoder = new TextDecoder();
	// [!code highlight]
	for await (const chunk of stdin.stream()) {
		stdout.write(decoder.decode(chunk, { stream: true }).toUpperCase());
	}
	stdout.write(decoder.decode());
});
//#endregion

//#region pager
import type { OutputStream } from "crustjs";

/** Show `text` in `$PAGER` on a terminal; print it as it is anywhere else. */
async function page(text: string, stdout: OutputStream, signal: AbortSignal): Promise<void> {
	const pager = process.env.PAGER ?? "less";
	if (!stdout.isTTY || pager === "" || pager === "cat") {
		stdout.write(text);
		return;
	}
	const { spawn } = process.getBuiltinModule("node:child_process");
	const { once } = process.getBuiltinModule("node:events");
	const child = spawn(pager, {
		shell: true,
		stdio: ["pipe", "inherit", "inherit"],
		env: { LESS: "FRX", ...process.env },
		signal,
	});
	// Quitting the pager early closes the pipe.
	child.stdin.on("error", () => {});
	child.stdin.end(text);
	await once(child, "exit");
	if (child.exitCode !== 0) {
		throw new Error("Pager failed. Set PAGER=cat to print directly.");
	}
}

export const log = defineCommand("log").action(async ({ stdout, signal }) => {
	const text = Array.from({ length: 500 }, (_, i) => `line ${i + 1}\n`).join("");
	// [!code highlight]
	await page(text, stdout, signal);
});
//#endregion
