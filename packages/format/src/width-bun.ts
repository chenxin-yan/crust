declare const Bun: {
	stringWidth(value: string): number;
};

export function stringWidth(input: string): number {
	return Bun.stringWidth(input);
}
