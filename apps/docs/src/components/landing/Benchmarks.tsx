import { Tabs, TabsContent, TabsList, TabsTrigger } from "fumadocs-ui/components/ui/tabs";
import { T, useGT } from "gt-tanstack-start";

import { siteConfig } from "@/lib/seo";

import { Pixel } from "./Pixel";

export function Benchmarks() {
	const t = useGT();
	const { date, runs, runtimes, max } = CRUST_BENCHMARKS;
	return (
		<section
			id="benchmarks"
			className="landing-section landing-frame"
			aria-labelledby="startup-title"
		>
			<div>
				<Pixel name="stopwatch" />
				<h2 id="startup-title">
					<T>CLI startup time</T>
				</h2>
				<p>
					<T>
						We time the same bundled command from launch to exit. <code>parseArgs</code> runs
						without a framework.
					</T>
				</p>
				<a href={`${siteConfig.githubUrl}/blob/main/benchmarks/results.md`}>
					<T>Full benchmark</T> →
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
					<span>
						<T>Lower is better</T>
					</span>
				</div>
				{runtimes.map(({ runtime, rows }) => (
					<TabsContent key={runtime} value={runtime}>
						<dl>
							{rows.map(({ name, ms }) => (
								<div key={name} data-fixture={name}>
									<dt>{name}</dt>
									<dd>
										<span aria-hidden="true">
											<span style={{ width: `${(ms / max) * 100}%` }} />
										</span>
										{ms.toFixed(1)} ms
									</dd>
								</div>
							))}
						</dl>
					</TabsContent>
				))}
				<div className="landing-row">
					<span>{t`Median of ${runs} runs after warm-up`}</span>
					<time dateTime={date}>{date}</time>
				</div>
			</Tabs>
		</section>
	);
}
