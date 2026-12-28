import type { ReactNode } from "react";

const crusts = {
	light: ["#b86636", "#f1a961", "#ffe4aa", "#fff2ce"],
	golden: ["#a64625", "#ec8031", "#ffc364", "#ffdd8c"],
	burnt: ["#5b2b25", "#964629", "#c57137", "#e79b53"],
};

const ink = "#45232a";

export type ToastLevel = keyof typeof crusts;

export function RecipeBook() {
	return (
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
	);
}

export function ToastHand() {
	return (
		<g className="toast-hand">
			<path fill={ink} d="M48 37h7v2h2v5h-2v1h-5v-1h-2Z" />
			<path d="M50 39h5v4h-5Z" />
		</g>
	);
}

type Props = {
	level: ToastLevel;
	butter?: boolean;
	crossedEyes?: boolean;
	rightHand?: ReactNode;
	children?: ReactNode;
};

export function Toast({
	level,
	butter = false,
	crossedEyes = false,
	rightHand = <ToastHand />,
	children,
}: Props) {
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
				<path fill={ink} d="M9 37h8v5H9Z" />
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
					{crossedEyes ? (
						<path d="M22 29h2v2h2v-2h2v2h-2v2h2v2h-2v-2h-2v2h-2v-2h2v-2h-2ZM36 29h2v2h2v-2h2v2h-2v2h2v2h-2v-2h-2v2h-2v-2h2v-2h-2Z" />
					) : level === "light" ? (
						<path d="M22 32h2v-2h3v2h2v2h-2v-2h-3v2h-2ZM36 32h2v-2h3v2h2v2h-2v-2h-3v2h-2Z" />
					) : level === "burnt" ? (
						<path d="M22 29h2v1h2v1h2v2h-2v1h-2v1h-2v-2h2v-2h-2ZM42 29h-2v1h-2v1h-2v2h2v1h2v1h2v-2h-2v-2h2Z" />
					) : (
						<g className="toast-eyes">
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
				<path fill={ink} d="M9 37h6v2h1v5h-2v1H9v-1H7v-5h2Z" />
				<path fill={face} d="M9 39h5v4H9Z" />
				<g fill={face}>{rightHand}</g>
				{children}
			</g>
		</svg>
	);
}
