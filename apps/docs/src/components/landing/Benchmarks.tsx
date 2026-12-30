import { Tabs, TabsContent, TabsList, TabsTrigger } from "fumadocs-ui/components/ui/tabs";
import { T, useGT } from "gt-tanstack-start";
import { useState } from "react";

import { siteConfig } from "@/lib/seo";

import { Pixel } from "./Pixel";

export function Benchmarks() {
	const t = useGT();
	const { date, runs, runtimes, ref } = CRUST_BENCHMARKS;
	const metrics = [
		{
			key: "startup",
			label: t`Startup`,
			unit: "ms",
			note: t`Launch to exit · median of ${runs} warm runs`,
		},
		{
			key: "size",
			label: t`Bundle size`,
			unit: "kB",
			note: t`Minified JavaScript, excluding the runtime`,
		},
		{
			key: "memory",
			label: t`Peak memory`,
			unit: "MB",
			note: t`Highest memory use in ${runs} runs, including the runtime`,
		},
	] as const;
	const [selected, setSelected] = useState(0);
	const { key, unit, note, label } = metrics[selected];
	// Keep the scale fixed when switching runtimes.
	const max = Math.max(...runtimes.flatMap(({ rows }) => rows.map((row) => row[key])));
	return (
		<section
			id="benchmarks"
			className="landing-section landing-frame"
			aria-labelledby="benchmarks-title"
		>
			<div>
				<Pixel name="stopwatch" />
				<h2 id="benchmarks-title">
					<T>CLI benchmarks</T>
				</h2>
				<p>
					<T>
						Each CLI prints the same greeting. The <code>parseArgs</code> version uses no framework.
					</T>
				</p>
				<a href={`${siteConfig.githubUrl}/blob/${ref}/benchmarks/results.md`}>
					<T>Full results</T> →
				</a>
			</div>
			<Tabs defaultValue="Node.js">
				<div className="landing-row">
					<TabsList aria-label={t`Runtime`}>
						{runtimes.map(({ runtime }) => (
							<TabsTrigger key={runtime} value={runtime}>
								{runtime}
							</TabsTrigger>
						))}
					</TabsList>
					<fieldset>
						<legend className="sr-only">{t`Metric`}</legend>
						{metrics.map((metric, i) => (
							<label key={metric.key}>
								<input
									className="sr-only"
									type="radio"
									name="benchmark-metric"
									value={metric.key}
									checked={selected === i}
									onChange={() => setSelected(i)}
								/>
								<span>{metric.label}</span>
							</label>
						))}
					</fieldset>
				</div>
				{runtimes.map(({ runtime, rows }) => {
					const ranked = rows.slice();
					ranked.sort((a, b) => a[key] - b[key]);
					return (
						<TabsContent key={runtime} value={runtime}>
							<dl aria-label={label}>
								{ranked.map((row) => (
									<div key={row.name} data-fixture={row.name}>
										<dt>{row.name}</dt>
										<dd>
											<span aria-hidden="true">
												<span style={{ width: `${(row[key] / max) * 100}%` }} />
											</span>
											{row[key].toFixed(key === "memory" ? 0 : 1)} {unit}
										</dd>
									</div>
								))}
							</dl>
						</TabsContent>
					);
				})}
				<div className="landing-row">
					<span aria-live="polite">{note}</span>
					<time dateTime={date}>{date}</time>
				</div>
			</Tabs>
		</section>
	);
}
