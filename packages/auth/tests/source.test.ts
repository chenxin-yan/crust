// Source-level checks for rules a behavioral test cannot prove by absence.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vite-plus/test";

// oxlint-disable-next-line import/no-namespace -- The module object is the subject: a test lists every name it exports.
import * as api from "../src/oauth.ts";

const srcDir = join(import.meta.dirname, "..", "src");
const sources = readdirSync(srcDir)
	.filter((file) => file.endsWith(".ts") && !file.includes(".test"))
	.map((file) => ({ file, text: readFileSync(join(srcDir, file), "utf8") }));

const filesMatching = (pattern: RegExp) =>
	sources.filter(({ text }) => pattern.test(text)).map(({ file }) => file);

describe("library source", () => {
	it("never exits the process", () => {
		expect(filesMatching(/process\.exit/)).toEqual([]);
	});

	it("never uses Math.random", () => {
		expect(filesMatching(/Math\.random/)).toEqual([]);
	});

	it("never weakens TLS verification", () => {
		expect(
			filesMatching(/rejectUnauthorized|NODE_TLS_REJECT_UNAUTHORIZED|checkServerIdentity/),
		).toEqual([]);
	});

	// One helper reads the client's variables; client.test.ts checks which ones a call reads.
	it("reads the environment only to pick a login mode, for the client's env token and profile variable, and for the D-Bus session bus", () => {
		expect(filesMatching(/process\.env|Bun\.env|import\.meta\.env/)).toEqual([
			"client.ts",
			"keyring.ts",
			"login-mode.ts",
			"types.ts",
		]);
		expect(readFileSync(join(srcDir, "client.ts"), "utf8").match(/process\.env/g)).toHaveLength(1);
		expect(readFileSync(join(srcDir, "types.ts"), "utf8").match(/process\.env/g)).toHaveLength(1);
		expect(readFileSync(join(srcDir, "keyring.ts"), "utf8").match(/process\.env\.\w+/g)).toEqual([
			"process.env.DBUS_SESSION_BUS_ADDRESS",
			"process.env.XDG_RUNTIME_DIR",
		]);
	});

	// The browser launcher, the one process auth starts, lives in @crustjs/utils (`openUrl`).
	it("never runs a keyring command, and loads the optional keyring module only on use", () => {
		expect(filesMatching(/child_process|\bspawn\(|\bexec(File)?\(|secret-tool|"security"/)).toEqual(
			[],
		);
		expect(filesMatching(/["']@napi-rs\/keyring["']/)).toEqual(["keyring.ts"]);
		const keyring = readFileSync(join(srcDir, "keyring.ts"), "utf8");
		expect(keyring).not.toMatch(/^import[^;]*@napi-rs\/keyring/m);
		expect(keyring).toMatch(/await import\("@napi-rs\/keyring"\)\.catch\(/);
	});

	it("offers no password grant, credential form or embedded browser", () => {
		expect(
			Object.keys(api).filter((name) => /password|username|webview|embedded/i.test(name)),
		).toEqual([]);
		expect(
			filesMatching(/["']password["']|grant_type:\s*["'](?!authorization_code|refresh_token)/),
		).toEqual([]);
	});

	it("sets nonce nowhere; it is only a reserved name", () => {
		const uses = sources.flatMap(({ file, text }) =>
			text
				.split("\n")
				.filter((line) => line.includes('"nonce"'))
				.map((line) => `${file}: ${line.trim()}`),
		);
		expect(uses).toEqual(['endpoint.ts: "nonce",']);
	});

	it("never reads an id_token", () => {
		const code = sources.map(({ file, text }) => ({
			file,
			lines: text
				.split("\n")
				.filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line) && line.includes("id_token")),
		}));
		expect(code.filter(({ lines }) => lines.length > 0)).toEqual([]);
	});
});
