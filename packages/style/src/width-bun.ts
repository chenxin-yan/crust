declare const Bun: {
	stringWidth(value: string, options: { countAnsiEscapeCodes: boolean }): number;
};

export function stringWidth(input: string): number {
	return Bun.stringWidth(input, { countAnsiEscapeCodes: false });
}
