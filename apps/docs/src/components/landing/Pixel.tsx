export function Pixel({ name }: { name: string }) {
	return (
		<svg width="32" height="32" viewBox="0 0 16 16" aria-hidden="true">
			<use href={"/pixels.svg#" + name} />
		</svg>
	);
}
