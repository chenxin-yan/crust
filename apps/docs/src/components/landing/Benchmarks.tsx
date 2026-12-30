import { Tabs, TabsContent, TabsList, TabsTrigger } from "fumadocs-ui/components/ui/tabs";
import { T, useGT } from "gt-tanstack-start";
import { useState } from "react";

import { siteConfig } from "@/lib/seo";

import { Pixel } from "./Pixel";

type Measurements = (typeof CRUST_BENCHMARKS.runtimes)[number];

const ticks = [0, 1, 2, 3, 4];
const formatCount = (value: number) => value.toLocaleString("en-US");

function Scaling({
	data,
	selected,
	select,
}: {
	data: Measurements;
	selected: number;
	select: (index: number) => void;
}) {
	const t = useGT();
	const { counts, series } = data;
	const active = series[selected];
	const endIndex = counts.length - 1;
	const maxCount = counts[endIndex];
	const maximum = Math.max(...series.flatMap(({ times }) => times));
	const step = Math.ceil(maximum / 40) * 10;
	const x = (count: number) => `${(100 * count) / maxCount}%`;
	const y = (time: number) => `${100 - (25 * time) / step}%`;
	const change = active.times[endIndex] - active.times[0];
	const lines = series.map(({ name, times }, index) => ({ name, index, end: times[endIndex] }));
	const paintOrder = [...series.filter((row) => row !== active), active];
	// Keep the endpoint labels in vertical order. The leaders fan out to
	// evenly spaced touch targets even when several measurements coincide.
	lines.sort((a, b) => b.end - a.end);
	return (
		<>
			<div className="landing-row scale-heading">
				<span>
					<T>Launch to exit (ms)</T>
				</span>
				<span>{t`At ${formatCount(maxCount)} commands`}</span>
			</div>
			<div className="scale-plot">
				<div className="scale-lines" aria-hidden="true">
					{ticks.map((tick) => (
						<span key={tick} style={{ bottom: `${tick * 25}%` }}>
							{tick * step}
						</span>
					))}
					<svg width="100%" height="100%">
						{paintOrder.map((line) => (
							<g key={line.name} data-series={line.name} data-selected={line === active}>
								{line.times.slice(1).map((ms, i) => (
									<line
										key={counts[i]}
										x1={x(counts[i])}
										y1={y(line.times[i])}
										x2={x(counts[i + 1])}
										y2={y(ms)}
									/>
								))}
								{line.times.map((ms, i) => (
									<rect
										key={counts[i]}
										x={x(counts[i])}
										y={y(ms)}
										width="5"
										height="5"
										transform="translate(-2.5 -2.5)"
									/>
								))}
							</g>
						))}
					</svg>
					<div className="scale-axis">
						{ticks.map((tick) => (
							<span key={tick}>{(tick * maxCount) / 4}</span>
						))}
					</div>
					<div className="scale-unit">
						<T>Commands</T>
					</div>
				</div>
				<svg width="100%" height="100%" aria-hidden="true" className="scale-leaders">
					{lines.map(({ name, end }, i) => (
						<line
							key={name}
							data-series={name}
							x1="0"
							y1={y(end)}
							x2="100%"
							y2={`${(100 * (i + 0.5)) / lines.length}%`}
						/>
					))}
				</svg>
				<fieldset aria-label={t`Select a framework for exact times`} className="scale-keys">
					{lines.map(({ name, end, index }) => (
						<button
							key={name}
							type="button"
							data-series={name}
							aria-pressed={index === selected}
							onClick={() => select(index)}
						>
							<span>{name}</span>
							<span>
								{end.toFixed(1)}
								<span className="sr-only"> ms</span>
							</span>
						</button>
					))}
				</fieldset>
			</div>
			<div className="scale-values" aria-live="polite" aria-atomic="true">
				<div className="landing-row">
					<strong>{active.name} · ms</strong>
					<span>
						{counts[0]} → {formatCount(maxCount)}: {change > 0 ? "+" : ""}
						{change.toFixed(1)} ms
					</span>
				</div>
				<dl>
					{counts.map((count, i) => (
						<div key={count}>
							<dt>
								{count}
								<span className="sr-only"> {t`commands`}</span>
							</dt>
							<dd>
								{active.times[i].toFixed(1)}
								<span className="sr-only"> ms</span>
							</dd>
						</div>
					))}
				</dl>
			</div>
		</>
	);
}

type Metric = "greet" | "size";
type Order = { metric: Metric; descending: boolean };

const metrics = ["greet", "size"] as const;
// Each column has its own zero-based scale, fixed across both runtimes.
const samples = CRUST_BENCHMARKS.runtimes.flatMap(({ small, reference }) => [...small, reference]);
const limits = {
	greet: Math.max(...samples.map((row) => row.greet)),
	size: Math.max(...samples.map((row) => row.size)),
};

function MetricCells({ values }: { values: Measurements["reference"] }) {
	return (
		<>
			{metrics.map((metric) => (
				<td key={metric}>
					<div className="metric-value">
						<span aria-hidden="true">
							<span style={{ width: `${(100 * values[metric]) / limits[metric]}%` }} />
						</span>
						{values[metric].toFixed(1)}
					</div>
				</td>
			))}
		</>
	);
}

function Comparison({
	data,
	order,
	onOrder,
}: {
	data: Measurements;
	order: Order;
	onOrder: (order: Order) => void;
}) {
	const t = useGT();
	const columns = [
		{ key: "greet", label: t`Startup`, unit: "ms", sort: t`Sort by startup time (ms)` },
		{ key: "size", label: t`Bundle`, unit: "kB", sort: t`Sort by bundle size (kB)` },
	] as const;
	const { metric, descending } = order;
	const rows = data.small.slice();
	rows.sort((a, b) => (a[metric] - b[metric]) * (descending ? -1 : 1));

	return (
		<table className="bench-table">
			<caption className="sr-only">{t`Three-command CLI startup and bundle size on ${data.runtime}`}</caption>
			<thead>
				<tr>
					<th scope="col">
						<T>Framework</T>
					</th>
					{columns.map(({ key, label, unit, sort }) => (
						<th
							key={key}
							scope="col"
							aria-sort={metric !== key ? undefined : descending ? "descending" : "ascending"}
						>
							<button
								type="button"
								aria-label={sort}
								onClick={() => onOrder({ metric: key, descending: metric === key && !descending })}
							>
								<span aria-hidden="true">{metric !== key ? "↕" : descending ? "↓" : "↑"}</span>
								{label} <small>{unit}</small>
							</button>
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{rows.map((row) => (
					<tr key={row.name} data-series={row.name}>
						<th scope="row">{row.name}</th>
						<MetricCells values={row} />
					</tr>
				))}
			</tbody>
			<tfoot>
				<tr data-series="parseArgs">
					<th scope="row">
						<code>parseArgs</code>
						<small>
							<T>No framework</T>
						</small>
					</th>
					<MetricCells values={data.reference} />
				</tr>
			</tfoot>
		</table>
	);
}

export function Benchmarks() {
	const t = useGT();
	const { date, runs, runtimes, ref } = CRUST_BENCHMARKS;
	const [selected, setSelected] = useState(0);
	const [order, setOrder] = useState<Order>({ metric: "greet", descending: false });
	const [view, setView] = useState("scaling");
	const scaling = view === "scaling";
	// A local refresh can be ahead of the version on GitHub.
	const results = import.meta.env.DEV
		? "/benchmarks/results.md"
		: `${siteConfig.githubUrl}/blob/${ref}/benchmarks/results.md`;
	return (
		<section
			id="benchmarks"
			className="landing-section landing-frame"
			aria-labelledby={scaling ? "scaling-title" : "comparison-title"}
		>
			<div>
				<div className="bench-heading">
					<Pixel name="stopwatch" />
					<T>Benchmarks</T>
				</div>
				<div className="bench-stack">
					<div aria-hidden={!scaling}>
						<h2 id="scaling-title">
							<T>Startup at scale</T>
						</h2>
						<p>
							<T>
								We time the last command in each minified bundle. Crust uses <code>.defer()</code>.
							</T>
						</p>
					</div>
					<div aria-hidden={scaling}>
						<h2 id="comparison-title">
							<T>Startup &amp; size</T>
						</h2>
						<p>
							<T>
								We measure <code>greet</code> startup and minified bundle size for a three-command
								CLI.
							</T>
						</p>
					</div>
				</div>
				<a href={`${results}#${scaling ? "command-scaling" : "startup-time"}`}>
					<T>Full results</T> →
				</a>
			</div>
			<Tabs defaultValue={runtimes[0].runtime}>
				<div className="landing-row">
					<fieldset>
						<legend className="sr-only">
							<T>Benchmark</T>
						</legend>
						<div>
							{[
								["scaling", t`Scaling`],
								["small", t`Startup & size`],
							].map(([value, label]) => (
								<label key={value}>
									<input
										className="sr-only"
										type="radio"
										name="benchmark-view"
										value={value}
										checked={view === value}
										onChange={() => setView(value)}
									/>
									<span>{label}</span>
								</label>
							))}
						</div>
					</fieldset>
					<TabsList aria-label={t`Runtime`}>
						{runtimes.map((data) => (
							<TabsTrigger key={data.runtime} value={data.runtime}>
								{data.runtime}
							</TabsTrigger>
						))}
					</TabsList>
				</div>
				{runtimes.map((data) => (
					<TabsContent key={data.runtime} value={data.runtime}>
						<div className="bench-stack">
							<div aria-hidden={!scaling} inert={!scaling}>
								<Scaling data={data} selected={selected} select={setSelected} />
							</div>
							<div aria-hidden={scaling} inert={scaling}>
								<Comparison data={data} order={order} onOrder={setOrder} />
							</div>
						</div>
					</TabsContent>
				))}
				<div className="landing-row">
					<span>{t`Median of ${runs} warm runs · lower is better`}</span>
					<time dateTime={date}>{date}</time>
				</div>
			</Tabs>
		</section>
	);
}
