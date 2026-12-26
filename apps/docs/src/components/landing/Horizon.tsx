// Integer steps keep the shoreline crisp and identical on the server and client.
function ridge(steps: number) {
	// Extend the flat base past the clip so only the steps cast a shadow.
	let path = "M0 160";
	for (let i = 0; i < steps; i++) {
		const x = i / steps;
		const height = Math.round(
			(0.5 + 0.28 * Math.sin(10 * x + 1.2) + 0.2 * Math.cos(23 * x + 0.72)) * 6,
		);
		path += "V" + (90 - height * 14) + "H" + Math.round((1000 * (i + 1)) / steps);
	}
	return path + "V160Z";
}

// Render the permanent sky with the page, before the 3D module arrives.
export function Sky() {
	return (
		<div className="beacon-sky" aria-hidden="true">
			<svg
				className="sky-stars"
				viewBox="0 0 600 300"
				fill="currentColor"
				preserveAspectRatio="none"
			>
				<path d="M18 63h2v2h-2zM82 202h2v2h-2zM113 88h2v2h-2zM177 62h2v2h-2zM210 223h2v2h-2zM264 90h2v2h-2zM358 185h2v2h-2zM375 57h2v2h-2zM422 117h2v2h-2zM515 234h2v2h-2zM570 72h2v2h-2zM592 155h2v2h-2zM28 138h2v2h-2zM224 134h2v2h-2zM336 106h2v2h-2zM468 168h2v2h-2zM121 260h2v2h-2z" />
				<path
					d="M0 1h9M4.5-3.5v9M124 169h10m-5-5v10M292 43h7m-3.5-3.5v7M483 80h10m-5-5v10M390 221h8m-4-4v8M562 196h7m-3.5-3.5v7"
					stroke="currentColor"
					strokeWidth="1.8"
				/>
			</svg>
			<div className="sky-cloud" />
			<div className="sky-cloud" />
			<div className="sky-cloud" />
			<div className="sky-cloud" />
			<div className="sky-cloud" />
		</div>
	);
}

export function Terraces() {
	return (
		<svg
			className="beacon-edge"
			viewBox="0 -14 1000 124"
			preserveAspectRatio="none"
			aria-hidden="true"
		>
			<path d={ridge(32)} />
			<path d={ridge(15)} />
		</svg>
	);
}
