import { features } from "./features";

const crusts = {
	light: ["#b86636", "#f1a961", "#ffe4aa", "#fff2ce"],
	golden: ["#a64625", "#ec8031", "#ffc364", "#ffdd8c"],
	burnt: ["#5b2b25", "#964629", "#c57137", "#e79b53"],
};
type Props = { level: keyof typeof crusts; butter: boolean; mask: number };
const ink = "#45232a";

// A baker's kit. Nothing covers the expression or the butter, even with all six.
const accessories = {
	// A pocket recipe book, held open at the bookmarked page.
	help: (
		<g>
			<path fill={ink} d="M3 34h5v-1h7v1h5v2h2v15h-4v-1h-5v-1H9v1H3v-2H2V35h1Z" />
			<path fill="#ffefd1" d="M4 35h5v-1h3v2h3v-1h4v2h-5v1H9v-1H4Z" />
			<path fill="#ad4040" d="M4 37h5v1h4v1h3v-1h4v11h-4v-1h-5v-1H4Z" />
			<path fill="#f47256" d="M5 38h4v1h3v8H9v-1H5ZM16 39h3v9h-3Z" />
			<path fill="#ffe4a6" d="M7 40h4v2h-1v1H8v-1H7ZM8 44h2v1H8Z" />
			<path fill="#ffe477" d="M16 35h2v6h-1v-1h-1Z" />
			<path fill={ink} d="M2 40h3v1h2v5H5v1H1v-6h1Z" />
			<path fill="#ffd27c" d="M2 42h3v3H2Z" />
		</g>
	),
	// A work apron embroidered with braces.
	json: (
		<g>
			<path fill="#293654" d="M18 37h4v2h3v2h14v-2h3v-2h4v14H18Z" />
			<path fill="#4762a0" d="M19 38h2v2h3v2h16v-2h3v-2h2v11H19Z" />
			<path fill="#718ed1" d="M21 42h3v1h16v-1h3v5H21Z" />
			<path
				fill="#fff6dc"
				d="M28 42h3v1h-2v2h-1v1h1v2h2v1h-3v-2h-2v-3h2ZM36 42h-3v1h2v2h1v1h-1v2h-2v1h3v-2h2v-3h-2Z"
			/>
			<path fill="#ffcd69" d="M22 41h2v2h-2ZM40 41h2v2h-2Z" />
		</g>
	),
	// A rolled blueprint with an input tree.
	schema: (
		<g>
			<path fill={ink} d="M46 34h13v2h2v4h-2v9h-2v2H44v-2h-1v-4h2v-9h1Z" />
			<path fill="#4488a8" d="M47 37h10v12H47Z" />
			<path fill="#7aced4" d="M48 38h8v9h-8Z" />
			<path
				fill="#f8ffea"
				d="M48 36h11v2H48ZM45 47h10v2H45ZM49 39h3v2h-1v1h2v-1h2v2h-4v1h4v2h-2v-1h-3v-4h-1Z"
			/>
			<path fill={ink} d="M56 41h5v1h2v4h-2v1h-5v-1h-1v-4h1Z" />
			<path fill="#ffd27c" d="M57 42h3v1h1v2h-4Z" />
		</g>
	),
	// A starred chef's toque.
	skills: (
		<g>
			<path fill={ink} d="M26 1h11v2h3v2h5v2h3v7h-2v2h-3v4H21v-4h-3v-2h-2V7h2V5h5V3h3Z" />
			<path fill="#d3c5ba" d="M27 3h9v2h2v3h2V7h5v2h1v4h-2v1h-3v4H23v-4h-4v-1h-1V9h2V7h5V5h2Z" />
			<path
				fill="#fff9e9"
				d="M27 3h9v2h2v6h-2v2h-8V9h-2v4h-5v-1h-3V9h2V7h5V5h2ZM39 7h5v1h1v3h-2v2h-4ZM23 15h18v3H23Z"
			/>
			<path fill="#efa032" d="M31 9h2v3h2v1h2v2h-3v2h-1v2h-2v-2h-1v-2h-3v-2h2v-1h2Z" />
			<path fill="#ffdc60" d="M31 12h2v1h2v2h-2v1h-2v-1h-2v-2h2Z" />
		</g>
	),
	// A bluebird perched on the crust suggests the next word.
	completion: (
		<g>
			<path fill={ink} d="M49 20h2v4h-4v-2h2ZM54 20h2v4h-4v-2h2Z" />
			<path
				fill="#29314b"
				d="M48 8h6v1h2v2h2v4h2v-1h3v4h-2v2h-4v2H47v-1h-2v-3h-2v-2h-3v-2h3v-3h2V9h3Z"
			/>
			<path fill="#60bdeb" d="M48 10h6v1h2v2h1v4h4v1h-5v2h-9v-2h-2v-6h3Z" />
			<path fill="#f9f3d3" d="M45 16h5v1h2v3h-5v-1h-2Z" />
			<path fill="#347ec2" d="M52 14h4v2h2v2h-5v-1h-1Z" />
			<path fill="#b7edff" d="M48 10h5v1h-5ZM46 11h2v1h-2Z" />
			<path fill="#ffad3f" d="M41 14h5v2h-5Z" />
			<path fill={ink} d="M47 12h2v3h-2Z" />
		</g>
	),
	// Round proofreading glasses.
	suggest: (
		<g>
			<path
				fill="#5d3028"
				fillRule="evenodd"
				d="M16 29h3v-1h2v-2h8v2h2v2h3v-2h2v-2h8v2h2v1h3v2h-3v3h-2v2h-8v-2h-2v-2h-3v2h-2v2h-8v-2h-2v-3h-3ZM21 29h1v-1h6v1h1v5h-1v1h-6v-1h-1ZM36 29h1v-1h6v1h1v5h-1v1h-6v-1h-1Z"
			/>
			<path fill="#fff7e2" d="M21 29h2v1h-2ZM36 29h2v1h-2Z" />
		</g>
	),
};

export function ToastAvatar({ level, butter, mask }: Props) {
	const [edge, side, face, highlight] = crusts[level];
	return (
		<svg
			aria-hidden="true"
			className="toast-avatar"
			viewBox="0 0 64 60"
			shapeRendering="crispEdges"
		>
			<path fill="currentColor" opacity=".12" d="M14 53H50V54H54V56H48V57H16V56H10V54H14Z" />
			<g className="toast-character" key={level + String(butter)}>
				<path fill={ink} d="M21 48h7v7H17v-3h2v-1h2ZM36 48h7v3h2v1h2v3H36Z" />
				<path fill="#a95535" d="M22 51h4v2h-7v-1h3ZM38 51h4v1h3v1h-7Z" />
				<path fill={ink} d="M9 37h8v5H9ZM47 37h8v5h-8Z" />
				<path
					fill={ink}
					d="M22 14h20v1h5v2h3v3h2v7h-2v2h-1v18h-2v3h-3v1H20v-1h-3v-3h-2V29h-1v-2h-2v-7h2v-3h3v-2h5Z"
				/>
				<path
					fill={edge}
					d="M22 16h20v1h5v2h2v2h1v5h-2v2h-1v19h-2v2H19v-2h-2V28h-1v-2h-2v-5h1v-2h2v-2h5Z"
				/>
				<path
					fill={side}
					d="M22 16h20v1h4v2h2v2h1v4h-2v2h-1v18h-2v2H19v-2h-2V27h-1v-2h-2v-4h1v-2h2v-2h5Z"
				/>
				<path fill={face} d="M23 18h18v1h4v2h2v4h-2v2h-1v17h-2v1H21v-1h-2V27h-1v-2h-2v-4h2v-2h5Z" />
				<path fill={highlight} d="M23 18h18v1h3v1h2v4h-2v2h-2v15h-1v1H21V26h-2v-2h-2v-3h2v-2h4Z" />
				<path
					fill={face}
					d="M19 22h5v1h-5ZM36 22h2v2h-2ZM40 24h2v1h-2ZM24 38h2v1h-2ZM39 39h1v1h-1Z"
				/>
				<path
					fill="#fff1bb"
					opacity={level === "burnt" ? 0.35 : 0.85}
					d="M19 20h5v1h-5ZM24 19h4v1h-4Z"
				/>
				{butter && (
					<g>
						<path fill="#bf7325" d="M26 21h11v1h1v4H25v-4h1Z" />
						<path fill="#ffdc4f" d="M26 21h11v4H26Z" />
						<path fill="#fff4a7" d="M26 21h10v1H26ZM26 22h2v1h-2Z" />
					</g>
				)}
				<path fill={level === "burnt" ? "#ff9167" : "#f8956c"} d="M19 36h6v2h-6ZM40 36h6v2h-6Z" />
				<g fill={ink}>
					{level === "light" ? (
						<path d="M22 32h2v-2h3v2h2v2h-2v-2h-3v2h-2ZM36 32h2v-2h3v2h2v2h-2v-2h-3v2h-2Z" />
					) : level === "burnt" ? (
						<path d="M22 29h2v1h2v1h2v2h-2v1h-2v1h-2v-2h2v-2h-2ZM42 29h-2v1h-2v1h-2v2h2v1h2v1h2v-2h-2v-2h2Z" />
					) : (
						<g>
							<path d="M24 29h3v1h1v4h-1v1h-3v-1h-1v-4h1ZM38 29h3v1h1v4h-1v1h-3v-1h-1v-4h1Z" />
							<path fill="#fff" d="M24 30h2v2h-2ZM38 30h2v2h-2Z" />
						</g>
					)}
					{level === "burnt" ? (
						<path d="M30 37h4v1h1v2h-1v-1h-4v1h-1v-2h1Z" />
					) : (
						<>
							<path d="M29 36h2v1h3v-1h2v2h-1v1h-1v1h-3v-1h-1v-1h-1Z" />
							<path fill="#fc8b7d" d="M31 38h3v1h-3Z" />
						</>
					)}
				</g>
				<path fill={ink} d="M9 37h6v2h1v5h-2v1H9v-1H7v-5h2ZM49 37h6v2h2v5h-2v1h-5v-1h-2v-5h1Z" />
				<path fill={face} d="M9 39h5v4H9ZM50 39h5v4h-5Z" />
				{features.map(({ bit, icon }) =>
					mask & bit ? (
						<g className={"toast-prop prop-" + icon} key={icon}>
							{accessories[icon]}
						</g>
					) : null,
				)}
			</g>
		</svg>
	);
}
