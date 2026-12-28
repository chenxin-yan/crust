import { RecipeBook, Toast, ToastHand } from "../toast";
import type { ToastLevel } from "../toast";
import { features, mcpBit } from "./features";

type Props = { level: ToastLevel; butter: boolean; mask: number; flickId: number };
const ink = "#45232a";

function McpHand({ flickId }: { flickId: number }) {
	return (
		<g key={flickId} className={flickId ? "palm-flick" : undefined}>
			<ToastHand />
			<g transform="translate(53 24)">
				<g className="mcp-twins">
					<use href="/pixels.svg#mcp-star" className="mcp-star" />
					<use href="/pixels.svg#mcp-twin" className="mcp-twin" />
					<use href="/pixels.svg#mcp-fleck" className="mcp-fleck" />
				</g>
			</g>
		</g>
	);
}

// A baker's kit. Nothing covers the expression or the butter, even with all six.
const accessories = {
	help: <RecipeBook />,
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
	skills: <use href="/pixels.svg#skills" x="14" y="-2" width="36" height="25" />,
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
			<path className="bird-wing" fill="#347ec2" d="M52 14h4v2h2v2h-5v-1h-1Z" />
			<path fill="#b7edff" d="M48 10h5v1h-5ZM46 11h2v1h-2Z" />
			<path fill="#ffad3f" d="M41 14h5v2h-5Z" />
			<path className="bird-eye" fill={ink} d="M47 12h2v3h-2Z" />
		</g>
	),
};

// MCP owns the hand. The bird perches in front of the hat regardless of button order.
const layers = [
	...features.filter((feature) => feature.icon !== "completion" && feature.icon !== "mcp"),
	...features.filter((feature) => feature.icon === "completion"),
];

export function ToastAvatar({ level, butter, mask, flickId }: Props) {
	return (
		<Toast
			level={level}
			butter={butter}
			rightHand={mask & mcpBit ? <McpHand flickId={flickId} /> : undefined}
		>
			{layers.map(({ bit, icon }) =>
				mask & bit ? (
					<g className={"toast-prop prop-" + icon} key={icon}>
						{accessories[icon]}
					</g>
				) : null,
			)}
		</Toast>
	);
}
