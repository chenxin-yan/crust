// The work each command does, shared so that the fixtures differ only in the library.
export function greet(name: string, greeting: string, times: number, shout: boolean): string {
	const line = `${greeting}, ${name}!`;
	return Array.from({ length: times }, () => (shout ? line.toUpperCase() : line)).join("\n");
}

export function add(a: number, b: number): string {
	return String(a + b);
}

export function init(dir: string, template: string, force: boolean): string {
	return `init ${dir} template=${template} force=${force}`;
}
