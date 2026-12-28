// Bit positions match the Node package builds in toast-builds.json.
export const mcpBit = 32;
export const features = [
	{
		bit: 1,
		label: "Help",
		icon: "help",
		call: "help",
		module: "crustjs/extensions",
		syntax: "--help",
	},
	{
		bit: 2,
		label: "JSON",
		icon: "json",
		call: "json",
		module: "crustjs/extensions",
		syntax: "--json",
	},
	{
		bit: 4,
		label: "Completion",
		icon: "completion",
		call: "completion",
		module: "crustjs/completion",
		syntax: "completion zsh",
	},
	{
		bit: 8,
		label: "Did you mean?",
		icon: "suggest",
		call: "didYouMean",
		module: "crustjs/extensions",
		syntax: "--buter",
	},
	{
		bit: 16,
		label: "Skills",
		icon: "skills",
		call: "skills",
		module: "crustjs/skills",
		syntax: "skills",
	},
	{
		bit: mcpBit,
		label: "MCP",
		icon: "mcp",
		call: "mcp",
		module: "@crustjs/mcp",
		syntax: "mcp",
	},
] as const;
