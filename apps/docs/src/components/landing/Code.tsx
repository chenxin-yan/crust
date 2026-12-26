import { Popup, PopupContent, PopupTrigger } from "fumadocs-twoslash/ui";
import { toJsxRuntime } from "hast-util-to-jsx-runtime";
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import example from "virtual:landing-twoslash";

const components = { Popup, PopupContent, PopupTrigger };

export function Code({ mask }: { mask: number }) {
	const { imports, extend } = example.variants[mask];
	const lines = [
		example.first,
		...imports.map((i) => example.extras[i]),
		...example.definition,
		...extend.map((i) => example.extras[i]),
		...example.body,
	];
	const children = lines.flatMap((node, i) =>
		i === 0 ? [node] : [{ type: "text" as const, value: "\n" }, node],
	);
	return (
		<pre className="shiki twoslash">
			<code>{toJsxRuntime({ type: "root", children }, { Fragment, jsx, jsxs, components })}</code>
		</pre>
	);
}
