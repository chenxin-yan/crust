import { join, posix, win32 } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { configDir, dataDir, isFullyQualified, resolveStorePath } from "./path.ts";
import type { PlatformEnv } from "./path.ts";

// ────────────────────────────────────────────────────────────────────────────
// Test helpers
// ────────────────────────────────────────────────────────────────────────────

function pathError(message: string) {
	return {
		name: "CrustStoreError",
		code: "PATH",
		message: expect.stringContaining(message),
	};
}

type EnvOverrides = { homedir?: string } & Record<string, string | undefined>;

function linuxEnv({ homedir = "/home/testuser", ...env }: EnvOverrides = {}): PlatformEnv {
	return { platform: "linux", env, homedir };
}

function darwinEnv({ homedir = "/Users/testuser", ...env }: EnvOverrides = {}): PlatformEnv {
	return { platform: "darwin", env, homedir };
}

function win32Env({
	homedir = String.raw`C:\Users\testuser`,
	...env
}: EnvOverrides = {}): PlatformEnv {
	return { platform: "win32", env, homedir };
}

// ────────────────────────────────────────────────────────────────────────────
// Shared appName validation tests — all helpers share the same validator
// ────────────────────────────────────────────────────────────────────────────

describe("appName validation", () => {
	it("should reject whitespace-only appName", () => {
		expect(() => configDir("   ", linuxEnv())).toThrow(
			expect.objectContaining(pathError("non-empty")),
		);
	});

	it.each(["my/app", String.raw`my\app`])(
		"should reject appName %j with path separators",
		(appName) => {
			expect(() => configDir(appName, linuxEnv())).toThrow(
				expect.objectContaining(pathError("path separators")),
			);
		},
	);

	it.each([".", ".."])("should reject appName %j", (appName) => {
		expect(() => configDir(appName, linuxEnv())).toThrow(
			expect.objectContaining(pathError('"." or ".."')),
		);
	});
});

// ────────────────────────────────────────────────────────────────────────────
// configDir()
// ────────────────────────────────────────────────────────────────────────────

describe("configDir", () => {
	describe("Linux", () => {
		it("should use XDG_CONFIG_HOME when set", () => {
			const env = linuxEnv({ XDG_CONFIG_HOME: "/custom/config" });
			expect(configDir("my-cli", env)).toBe(join("/custom/config", "my-cli"));
		});

		it("should fall back to ~/.config when XDG_CONFIG_HOME is not set", () => {
			const env = linuxEnv();
			expect(configDir("my-cli", env)).toBe(join("/home/testuser", ".config", "my-cli"));
		});

		it("should ignore a relative XDG_CONFIG_HOME", () => {
			const env = linuxEnv({ XDG_CONFIG_HOME: "relative/config" });
			expect(configDir("my-cli", env)).toBe(join("/home/testuser", ".config", "my-cli"));
		});

		it("should reject a relative or empty home directory instead of returning a relative path", () => {
			for (const homedir of ["relative", ""]) {
				expect(() => configDir("my-cli", linuxEnv({ homedir }))).toThrow(
					expect.objectContaining(pathError("set HOME or XDG_CONFIG_HOME to an absolute path")),
				);
			}
		});

		it("should not need the home directory when XDG_CONFIG_HOME is set", () => {
			const env = linuxEnv({ XDG_CONFIG_HOME: "/custom/config", homedir: "relative" });
			expect(configDir("my-cli", env)).toBe(join("/custom/config", "my-cli"));
		});
	});

	describe("macOS (XDG convention)", () => {
		it("should fall back to ~/.config (XDG default)", () => {
			const env = darwinEnv();
			expect(configDir("my-cli", env)).toBe(join("/Users/testuser", ".config", "my-cli"));
		});
	});

	describe("Windows", () => {
		it("should use APPDATA when set", () => {
			const env = win32Env({
				APPDATA: String.raw`C:\Users\testuser\AppData\Roaming`,
			});
			expect(configDir("my-cli", env)).toBe(
				join(String.raw`C:\Users\testuser\AppData\Roaming`, "my-cli"),
			);
		});

		it("should fall back to ~/AppData/Roaming when APPDATA is not set", () => {
			const env = win32Env();
			expect(configDir("my-cli", env)).toBe(
				join(String.raw`C:\Users\testuser`, "AppData", "Roaming", "my-cli"),
			);
		});

		it("should fall back to ~/AppData/Roaming when APPDATA is empty or relative", () => {
			for (const APPDATA of ["", String.raw`AppData\Roaming`]) {
				expect(configDir("my-cli", win32Env({ APPDATA }))).toBe(
					join(String.raw`C:\Users\testuser`, "AppData", "Roaming", "my-cli"),
				);
			}
		});

		it("should reject a relative home directory", () => {
			expect(() => configDir("my-cli", win32Env({ homedir: String.raw`Users\testuser` }))).toThrow(
				expect.objectContaining(pathError("set USERPROFILE or APPDATA to an absolute path")),
			);
		});

		it("should treat a path rooted on the current drive as relative", () => {
			const env = win32Env({ APPDATA: String.raw`\Users\testuser\AppData\Roaming` });
			expect(configDir("my-cli", env)).toBe(
				join(String.raw`C:\Users\testuser`, "AppData", "Roaming", "my-cli"),
			);
			expect(() => configDir("my-cli", win32Env({ homedir: String.raw`\Users\testuser` }))).toThrow(
				expect.objectContaining(pathError("set USERPROFILE or APPDATA to an absolute path")),
			);
		});
	});

	describe("unsupported platform", () => {
		it("should throw CrustStoreError with PATH code", () => {
			const env: PlatformEnv = {
				platform: "freebsd",
				env: {},
				homedir: "/home/user",
			};

			expect(() => configDir("my-cli", env)).toThrow(expect.objectContaining(pathError("freebsd")));
		});
	});
});

// ────────────────────────────────────────────────────────────────────────────
// dataDir()
// ────────────────────────────────────────────────────────────────────────────

describe("dataDir", () => {
	describe("Windows", () => {
		it("should use LOCALAPPDATA with Data bucket when set", () => {
			const env = win32Env({
				LOCALAPPDATA: String.raw`C:\Users\testuser\AppData\Local`,
			});
			expect(dataDir("my-cli", env)).toBe(
				join(String.raw`C:\Users\testuser\AppData\Local`, "my-cli", "Data"),
			);
		});
	});
});

// ────────────────────────────────────────────────────────────────────────────
// resolveStorePath() — dirPath + name → file path
// ────────────────────────────────────────────────────────────────────────────

describe("isFullyQualified", () => {
	it.each([
		String.raw`C:\state`,
		"C:/state",
		String.raw`\\server\share\state`,
		"//server/share/state",
		String.raw`\\?\C:\state`,
	])("accepts %j on Windows", (path) => {
		expect(isFullyQualified(path, win32)).toBe(true);
	});

	it.each([String.raw`\state`, "/state", String.raw`\\server`, "C:state", "state"])(
		"rejects %j on Windows, which depends on the working directory",
		(path) => {
			expect(isFullyQualified(path, win32)).toBe(false);
		},
	);

	it("follows the POSIX rule with node:path/posix", () => {
		expect(isFullyQualified("/state", posix)).toBe(true);
		expect(isFullyQualified(String.raw`C:\state`, posix)).toBe(false);
	});
});

describe("resolveStorePath", () => {
	describe("dirPath validation", () => {
		it("should reject relative dirPath", () => {
			expect(() => resolveStorePath("relative/path", "config")).toThrow(
				expect.objectContaining(pathError("absolute")),
			);
		});

		it("should reject dirPath ending in .json", () => {
			expect(() => resolveStorePath("/absolute/path/config.json", "config")).toThrow(
				expect.objectContaining(pathError(".json")),
			);
		});

		it.runIf(process.platform === "win32")("should accept Windows-style absolute dirPath", () => {
			const result = resolveStorePath(String.raw`C:\Users\test\config-dir`, "config");
			expect(result).toBe(join(String.raw`C:\Users\test\config-dir`, "config.json"));
		});

		it.skipIf(process.platform === "win32")(
			"should reject a Windows-style dirPath outside Windows",
			() => {
				expect(() => resolveStorePath(String.raw`C:\Users\test\config-dir`, "config")).toThrow(
					expect.objectContaining(pathError("absolute")),
				);
			},
		);
	});

	describe("name parameter", () => {
		it("should reject name ending with .json", () => {
			expect(() => resolveStorePath("/home/user/.config/my-cli", "auth.json")).toThrow(
				expect.objectContaining(pathError(".json")),
			);
		});
	});
});
