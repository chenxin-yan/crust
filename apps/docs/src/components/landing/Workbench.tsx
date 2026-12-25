import { T, useGT } from "gt-tanstack-start";
import { Check, Copy, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import HIGHLIGHTED, { greetingSource } from "virtual:landing-twoslash";

import { useLocale } from "@/lib/layout.shared";
import { localizedPath } from "@/lib/locales";

import { Code } from "./Code";
import builds from "./greet-builds.json";

export function CopyButton({ text, command = false }: { text: string; command?: boolean }) {
	const t = useGT();
	const [status, setStatus] = useState<"copied" | "error">();
	useEffect(() => {
		if (status) {
			const timer = setTimeout(() => setStatus(undefined), 1800);
			return () => clearTimeout(timer);
		}
		return undefined;
	}, [status]);
	async function copy() {
		try {
			await navigator.clipboard.writeText(text);
			setStatus("copied");
		} catch {
			setStatus("error");
		}
	}
	const label = status === "copied" ? t`Copied` : status === "error" ? t`Copy failed` : t`Copy`;
	return (
		<button
			type="button"
			className={command ? "install-command" : "copy-source"}
			onClick={() => void copy()}
			title={label}
			aria-label={command ? label + ": " + text : label}
		>
			{command && <code dir="ltr">{text}</code>}
			{status === "copied" ? <Check size={17} /> : <Copy size={17} />}
			<output className={status === "error" ? "copy-error" : "sr-only"}>
				{status ? label : ""}
			</output>
		</button>
	);
}

export function Pixel({ name }: { name: string }) {
	return (
		<svg width="32" height="32" viewBox="0 0 16 16" aria-hidden="true">
			<use href={"/pixels.svg#" + name} />
		</svg>
	);
}

function invocation(name: string, json: boolean, bin = "greet") {
	const flag = json ? " --json" : "";
	if (!name) {
		return bin + flag;
	}
	const arg = /^[\w.-]+$/.test(name) ? name : "'" + name.replaceAll("'", String.raw`'\''`) + "'";
	return bin + (name.startsWith("-") ? flag + " -- " + arg : " " + arg + flag);
}

const features = [
	{ bit: 1, id: "help", label: "Help", syntax: "--help" },
	{ bit: 2, id: "json", label: "JSON", syntax: "--json" },
	{ bit: 4, id: "schema", label: "Schema", syntax: "schema" },
	{ bit: 8, id: "skills", label: "Skills", syntax: "skills" },
	{ bit: 16, id: "completion", label: "Completion", syntax: "completion" },
	{ bit: 32, id: "mcp", label: "MCP", syntax: "mcp" },
];

// Registration order matches the measured builds.
function sourceFor(mask: number) {
	const enabled = features.filter((f) => mask & f.bit);
	const imports = new Map<string, Array<string>>();
	for (const { id } of enabled) {
		const module =
			id === "mcp"
				? "@crustjs/mcp"
				: id === "skills" || id === "completion"
					? "crustjs/" + id
					: "crustjs/extensions";
		imports.set(module, [...(imports.get(module) ?? []), id]);
	}
	const calls = enabled.map((f) => f.id + "()");
	const lines = greetingSource.trim().split("\n");
	return [
		lines[0],
		...Array.from(
			imports,
			([module, names]) => "import { " + names.join(", ") + ' } from "' + module + '";',
		),
		"",
		'const greet = defineCommand("greet", {',
		'  description: "Greet someone by name",',
		'  version: "1.0.0",',
		"})",
		...(calls.length ? ["  .extend(" + calls.join(", ") + ")"] : []),
		...lines.slice(lines.findIndex((line) => line.includes(".args("))),
	].join("\n");
}

function outputFor(mask: number, bit: number, name: string, message: string) {
	switch (bit) {
		case 1:
			return ["greet --help", builds.help[mask >> 1]];
		case 2:
			return [invocation(name, true), JSON.stringify({ message })];
		case 4:
			return ["greet schema", JSON.stringify(builds.schema, null, 2)];
		case 8:
			return ["crust build · skills/greet/SKILL.md", builds.skills + "\n…"];
		case 16:
			return ["greet completion zsh", builds.completion + "\n…"];
		case 32:
			return [
				"greet mcp · tools/call → structuredContent",
				JSON.stringify({ name: "greet", arguments: name ? { name } : {} }, null, 2) +
					"\n\n" +
					JSON.stringify({ message }),
			];
		default:
			return [invocation(name, false), message];
	}
}

const kb = (bytes: number) => (bytes / 1000).toFixed(1) + " kB";

function BundleSize({ mask }: { mask: number }) {
	// Uncompressed .js totals for all 64 Node package builds, including the launcher.
	// Each step pays for only the bytes not already included by the previous steps.
	const parts = [{ bit: 0, label: "CLI", size: builds.bytes[0] }];
	let previous = 0;
	for (const { bit, label } of features) {
		if (!(mask & bit)) {
			continue;
		}
		const next = previous | bit;
		parts.push({ bit, label, size: builds.bytes[next] - builds.bytes[previous] });
		previous = next;
	}
	return (
		<div className="bundle">
			<div className="landing-row">
				<h3>
					<T>Node.js bundle size</T>
				</h3>
				<output>{kb(builds.bytes[mask])}</output>
			</div>
			<div aria-hidden="true" className="bundle-bar">
				{parts.map(({ bit, size }) => (
					<span
						data-part={bit}
						key={bit}
						style={{ width: (100 * size) / builds.bytes[63] + "%" }}
					/>
				))}
			</div>
			<ul>
				{parts.map(({ bit, label, size }) => (
					<li key={bit} data-part={bit}>
						{label}{" "}
						<code>
							{bit ? "+" : ""}
							{kb(size)}
						</code>
					</li>
				))}
			</ul>
			<p>
				<T>Uncompressed JavaScript. Shared code counts once, in the order shown.</T>
			</p>
		</div>
	);
}

export function Workbench() {
	const locale = useLocale();
	const [name, setName] = useState("Ada");
	const [mask, setMask] = useState(1);
	const [focus, setFocus] = useState(1);
	const [code, setCode] = useState(false);

	const message = "Hello, " + (name || "world") + "!";
	const [cmd, output] = outputFor(mask, focus, name, message);
	const preview = code ? sourceFor(mask) : output;

	function branch(bit: number, label: string) {
		return (
			<button
				key={bit}
				type="button"
				aria-pressed={!code && focus === bit}
				onClick={() => {
					setFocus(bit);
					setCode(false);
				}}
			>
				{label}
			</button>
		);
	}
	return (
		<>
			<section className="landing-section landing-frame">
				<div className="landing-row">
					<h2>
						<T>Example</T>
					</h2>
					<a href={localizedPath("/docs/quick-start", locale)}>
						<T>Getting started</T> →
					</a>
				</div>
				<div className="demo-pair">
					<div className="demo-source">
						<div className="landing-row filebar">
							<code>
								<b>TS</b> cli.ts
							</code>
							<CopyButton text={greetingSource.trimEnd()} />
						</div>
						<Code code={HIGHLIGHTED} />
					</div>
					<div className="demo-console">
						<label>
							<T>Your name</T>
							<input
								value={name}
								placeholder="world"
								autoComplete="off"
								maxLength={36}
								onChange={(e) => setName(e.target.value)}
							/>
						</label>
						<div className="greeting-results" aria-live="polite">
							{[false, true].map((json) => (
								<div key={String(json)}>
									<code className="shell">{invocation(name, json, "node cli.ts")}</code>
									<samp>{json ? JSON.stringify({ message }) : message}</samp>
								</div>
							))}
						</div>
					</div>
				</div>
			</section>
			<section className="landing-section landing-alt">
				<div className="landing-frame">
					<div className="landing-row">
						<h2>
							<T>Extensions</T>
						</h2>
						<a href={localizedPath("/docs/modules/extensions", locale)}>
							<T>All extensions</T> →
						</a>
					</div>
					<div className="feature-keys">
						{features.map(({ bit, id, label }) => {
							const active = !!(bit & mask);
							return (
								<button
									key={bit}
									type="button"
									aria-pressed={active}
									onClick={() => {
										setMask((current) => current ^ bit);
										setFocus((current) => (active ? (current === bit ? 0 : current) : bit));
									}}
								>
									<Pixel name={id} />
									{label}
									{active ? <Check size={16} /> : <Plus size={16} />}
								</button>
							);
						})}
					</div>
					<div className="workbench">
						<div className="command-tree">
							<h3>
								<T>Command tree</T>
							</h3>
							<div>
								{branch(0, "greet [name]")}
								<div>{features.map((f) => (f.bit & mask ? branch(f.bit, f.syntax) : null))}</div>
							</div>
						</div>
						<div className="work-preview">
							<div className="landing-row filebar">
								<div>
									<button type="button" onClick={() => setCode(false)} aria-pressed={!code}>
										<T>Output</T>
									</button>
									<button type="button" onClick={() => setCode(true)} aria-pressed={code}>
										<code>cli.ts</code>
									</button>
								</div>
								<CopyButton text={preview} />
							</div>
							<div className="preview-content" key={code ? "source-" + mask : cmd}>
								{code ? (
									<pre>
										{preview.split("\n").map((line, i) => (
											<span
												className={
													line.includes(".extend(") || (i > 0 && line.startsWith("import"))
														? "new-line"
														: undefined
												}
												key={i}
											>
												{line + "\n"}
											</span>
										))}
									</pre>
								) : (
									<>
										<code className="shell">{cmd}</code>
										<pre>{output}</pre>
									</>
								)}
							</div>
						</div>
					</div>
					<BundleSize mask={mask} />
				</div>
			</section>
		</>
	);
}
