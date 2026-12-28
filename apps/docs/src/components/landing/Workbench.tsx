import { T, useGT } from "gt-tanstack-start";
import { Check, ChevronDown, Copy, Plus, Star, Terminal, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { track } from "@/lib/analytics";
import { useLocale } from "@/lib/layout.shared";
import { localizedPath } from "@/lib/locales";
import { siteConfig } from "@/lib/seo";

import { Code } from "./Code";
import { features, mcpBit } from "./features";
import builds from "./toast-builds.json";
import { ToastAvatar } from "./ToastAvatar";

export function CopyButton({ text, placement }: { text: string; placement: "hero" | "tabs" }) {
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
			const manager = text.split(" ", 1)[0];
			if (manager === "npm" || manager === "pnpm" || manager === "yarn" || manager === "bun") {
				track({ event: "install_copy", manager, placement });
			}
		} catch {
			setStatus("error");
		}
	}
	const label = status === "copied" ? t`Copied` : status === "error" ? t`Copy failed` : t`Copy`;
	return (
		<button
			type="button"
			className="install-command"
			onClick={() => void copy()}
			title={label}
			aria-label={label + ": " + text}
		>
			<code dir="ltr">{text}</code>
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

const levels = ["light", "golden", "burnt"] as const;
type Level = (typeof levels)[number];
type Order = { level: Level; butter: boolean };

function invocation({ level, butter }: Order) {
	return "toast " + level + (butter ? " --butter" : "");
}
function printed({ level, butter }: Order) {
	return level + " toast" + (butter ? " with butter" : "");
}

function outputFor(mask: number, bit: number, order: Order) {
	switch (bit) {
		case 1:
			return ["toast --help", builds.help[mask >> 1]];
		case 2:
			return [invocation(order) + " --json", JSON.stringify(order, null, 2)];
		case 4:
			return ["toast completion zsh", builds.completion + "\n…"];
		case 8:
			return ["toast " + order.level + " --buter", builds.typo];
		case 16:
			return ["crust build", "skills/toast/SKILL.md\n\n" + builds.skills + "\n…"];
		case mcpBit:
			return ["tools/call", JSON.stringify({ name: "toast", arguments: order }, null, 2)];
		default:
			return [invocation(order), printed(order)];
	}
}

const kb = (bytes: number) => (bytes / 1000).toFixed(1) + " kB";

function BundleSize({ mask }: { mask: number }) {
	const [open, setOpen] = useState(false);
	const t = useGT();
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
		<div className="bundle" data-open={open}>
			<div className="landing-row">
				<h3>
					<T>Node.js bundle size</T>
				</h3>
				<output>{kb(builds.bytes[mask])}</output>
				<button
					type="button"
					aria-expanded={open}
					aria-controls="size-breakdown"
					aria-label={t`Bundle size breakdown`}
					onClick={() => setOpen(!open)}
				>
					<ChevronDown size={16} />
				</button>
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
			<ul id="size-breakdown">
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
		</div>
	);
}

const explanationBits = [0, ...features.map(({ bit }) => bit)];

function explanation(bit: number) {
	switch (bit) {
		case 1:
			return <T>My recipe book lists every argument and flag. Try --help.</T>;
		case 2:
			return <T>With --json, scripts get my return value instead of a sentence.</T>;
		case 4:
			return <T>Press Tab and my little helper suggests commands and flags.</T>;
		case 8:
			return <T>I spotted a typo! Did you mean --butter?</T>;
		case 16:
			return <T>My SKILL.md shows agents how to run toast in a shell.</T>;
		case mcpBit:
			return <T>Run toast mcp so agents can order toast without a shell.</T>;
		default:
			return <T>Try a different toast level, or add an extension.</T>;
	}
}

// Give keyboard users a tab stop only when there's content to scroll.
function focusWhenScrollable(pane: HTMLElement) {
	const resize = new ResizeObserver(() => {
		if (pane.scrollHeight > pane.clientHeight || pane.scrollWidth > pane.clientWidth) {
			pane.tabIndex = 0;
		} else {
			pane.removeAttribute("tabindex");
		}
	});
	resize.observe(pane);
	for (const child of pane.children) {
		resize.observe(child);
	}
	return () => resize.disconnect();
}

function Source({ mask }: { mask: number }) {
	const [open, setOpen] = useState(false);
	const panel = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		if (open) {
			panel.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
		}
	}, [open]);
	return (
		<div ref={panel} className="demo-source" data-open={open}>
			<div className="filebar">
				<code>
					<b>TS</b> cli.ts
				</code>
				<button
					type="button"
					aria-expanded={open}
					aria-controls="toast-file"
					onClick={() => setOpen(!open)}
				>
					<code>
						<b>TS</b> cli.ts
					</code>
					<ChevronDown size={16} aria-hidden="true" />
				</button>
			</div>
			<section id="toast-file" key={mask} aria-label="cli.ts" ref={focusWhenScrollable}>
				<Code mask={mask} />
			</section>
		</div>
	);
}

export function Workbench({ guide }: { guide: React.RefObject<HTMLDivElement | null> }) {
	const locale = useLocale();
	const t = useGT();
	const [order, setOrder] = useState<Order>({ level: "golden", butter: false });
	const [mask, setMask] = useState(0);
	const [selected, setSelected] = useState(0);
	// A fresh key replays the entrance even when MCP is already selected.
	const [flickId, setFlickId] = useState(0);
	const [preview, setPreview] = useState<number | null>(null);
	const active = selected & mask;
	const current = preview ?? active;
	const [cmd, output] = outputFor(mask, active, order);
	const isMcp = active === mcpBit;
	const previewLabel = isMcp ? t`MCP tool call` : t`Output`;
	const explain = (bit: number) => ({
		onPointerEnter: (e: React.PointerEvent) => {
			if (e.pointerType === "mouse") {
				setPreview(bit);
			}
		},
		onPointerLeave: () => setPreview(null),
		onFocus: () => setPreview(bit),
		onBlur: () => setPreview(null),
	});
	function select(bit: number) {
		setSelected(bit);
		setFlickId((previous) => (bit === mcpBit ? previous + 1 : 0));
		setPreview(null);
	}
	function choose(next: Order) {
		setOrder(next);
		setFlickId(0);
		if (active !== 2 && !isMcp) {
			setSelected(0);
		}
		setPreview(null);
	}
	return (
		<section className="landing-section landing-frame workshop" id="example">
			<div className="landing-row">
				<h2>
					<T>Try it out</T>
				</h2>
				<a href={localizedPath("/docs/quick-start", locale)}>
					<T>Getting started</T> →
				</a>
			</div>
			<div id="extensions" className="workbench">
				<div className="bench-controls">
					<div className="toast-controls">
						<fieldset className="toast-level">
							<legend>
								<T>Toast level</T>
							</legend>
							<div>
								{levels.map((level) => (
									<button
										type="button"
										key={level}
										aria-pressed={order.level === level}
										onClick={() => choose({ ...order, level })}
									>
										{level}
									</button>
								))}
							</div>
						</fieldset>
						<button
							type="button"
							className="toast-butter"
							aria-pressed={order.butter}
							onClick={() => choose({ ...order, butter: !order.butter })}
						>
							<T>Butter</T>
							<span className="mini-switch" aria-hidden="true" />
						</button>
					</div>
					<div className="landing-row extension-heading">
						<h3>
							<T>Extensions</T>
						</h3>
						<a href={localizedPath("/docs/modules/extensions", locale)}>
							<T>All extensions</T> →
						</a>
					</div>
					<fieldset className="feature-keys" aria-label={t`Extensions`}>
						{features.map(({ bit, label, icon }) => {
							const enabled = !!(mask & bit);
							return (
								<button
									key={bit}
									type="button"
									aria-pressed={enabled}
									aria-describedby={"effect-" + bit}
									{...explain(bit)}
									onClick={() => {
										setMask((value) => value ^ bit);
										select(enabled ? 0 : bit);
									}}
								>
									<Pixel name={icon} />
									{label}
									{enabled ? (
										<Check size={15} aria-hidden="true" />
									) : (
										<Plus size={15} aria-hidden="true" />
									)}
								</button>
							);
						})}
					</fieldset>
				</div>
				<div className="toast-stage">
					<div className="guide-bubble" aria-hidden="true">
						{explanationBits.map((bit) => (
							<span key={bit} id={"effect-" + bit} data-current={bit === current}>
								{explanation(bit)}
							</span>
						))}
					</div>
					<div ref={guide} className="guide-sprite">
						<button
							className="travel-toast"
							type="button"
							aria-label={t`Move the toast`}
							aria-keyshortcuts="ArrowLeft ArrowRight Escape"
						>
							<ToastAvatar {...order} mask={mask} flickId={flickId} />
						</button>
						<div hidden className="star-invite">
							<a
								data-star-invite
								href={siteConfig.githubUrl}
								target="_blank"
								rel="noopener noreferrer"
							>
								<Star size={18} fill="currentColor" aria-hidden="true" />
								<span>
									<T>Star me on GitHub!</T>
								</span>
								<strong hidden={CRUST_GITHUB_STARS === null}>
									{CRUST_GITHUB_STARS?.toLocaleString(locale)}
								</strong>
							</a>
							<button type="button" aria-label={t`Dismiss star invitation`}>
								<X size={15} aria-hidden="true" />
							</button>
						</div>
					</div>
				</div>
				<Source mask={mask} />
				<div className="work-preview">
					<div className="filebar">
						<T>Command tree</T>
					</div>
					<div className="command-tree">
						<button
							type="button"
							className="root-command"
							aria-pressed={active === 0}
							{...explain(0)}
							onClick={() => select(0)}
						>
							{invocation(order)}
						</button>
						<div className="command-branches">
							{features.map(({ bit, syntax, label }) =>
								mask & bit ? (
									<button
										key={bit}
										type="button"
										aria-pressed={active === bit}
										aria-describedby={"effect-" + bit}
										{...explain(bit)}
										onClick={() => select(bit)}
									>
										<code className={bit === 8 ? "typo" : undefined}>{syntax}</code>
										<span>{bit === 8 ? <T>Try a typo</T> : label}</span>
									</button>
								) : null,
							)}
						</div>
					</div>
					<div className="filebar output-title">
						<Terminal size={16} aria-hidden="true" />
						{previewLabel}
					</div>
					<section
						className="preview-content"
						key={cmd + mask}
						aria-label={previewLabel}
						ref={focusWhenScrollable}
					>
						<code className={isMcp ? "mcp-method" : "shell"}>{cmd}</code>
						<pre aria-live="polite" className={active === 8 ? "typo" : undefined}>
							{output}
						</pre>
					</section>
				</div>
			</div>
			<BundleSize mask={mask} />
		</section>
	);
}
