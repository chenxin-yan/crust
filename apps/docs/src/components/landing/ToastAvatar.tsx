import { RecipeBook, Toast } from "../toast";
import type { ToastLevel } from "../toast";
import { features } from "./features";

type Props = { level: ToastLevel; butter: boolean; mask: number };
const ink = "#45232a";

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
	// A translucent visor with a pair of connected lights at the temples.
	mcp: (
		<g>
			<path fill="#24304b" d="M14 29h3v-2h30v2h3v5h-3v2H17v-2h-3Z" fillOpacity=".22" />
			<path
				fill="#20304d"
				fillRule="evenodd"
				d="M12 29h4v-2h32v2h4v5h-4v2H16v-2h-4ZM18 28h28v1h1v5h-1v1H18v-1h-1v-5h1Z"
			/>
			<path fill="#50d6ee" d="M13 30h3v3h-3ZM48 30h3v3h-3ZM18 28h28v1H18Z" />
			<path fill="#d3ffff" d="M14 30h1v1h-1ZM49 30h1v1h-1ZM19 29h3v1h-2v1h-1ZM42 29h3v1h-3Z" />
		</g>
	),
};

export function ToastAvatar({ level, butter, mask }: Props) {
	return (
		<Toast level={level} butter={butter}>
			{features.map(({ bit, icon }) =>
				mask & bit ? (
					<g className={"toast-prop prop-" + icon} key={icon}>
						{accessories[icon]}
					</g>
				) : null,
			)}
		</Toast>
	);
}
