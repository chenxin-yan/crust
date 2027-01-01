import { useGT } from "gt-tanstack-start";
import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

import { track } from "@/lib/analytics";

export function CopyButton({
	text,
	placement,
}: {
	text: string;
	placement: "hero" | "tabs" | "prompt";
}) {
	const t = useGT();
	const [status, setStatus] = useState<"copied" | "error">();
	useEffect(() => {
		if (status) {
			const timer = setTimeout(() => setStatus(undefined), 1800);
			return () => clearTimeout(timer);
		}
		return undefined;
	}, [status]);
	async function copy() {
		try {
			await navigator.clipboard.writeText(text);
			setStatus("copied");
			if (placement === "prompt") {
				track({ event: "agent_prompt_copy", page: "/" });
				return;
			}
			const manager = text.split(" ", 1)[0];
			if (manager === "npm" || manager === "pnpm" || manager === "yarn" || manager === "bun") {
				track({ event: "install_copy", manager, placement });
			}
		} catch {
			setStatus("error");
		}
	}
	const prompt = placement === "prompt";
	const idle = prompt ? t`Copy prompt` : t`Copy`;
	const label = status === "copied" ? t`Copied` : status === "error" ? t`Copy failed` : idle;
	return (
		<button
			type="button"
			className={prompt ? "prompt-copy" : "install-command"}
			onClick={() => void copy()}
			title={label}
			aria-label={prompt ? undefined : label + ": " + text}
		>
			{!prompt && <code dir="ltr">{text}</code>}
			{status === "copied" ? <Check size={17} /> : <Copy size={17} />}
			<output className={prompt ? undefined : status === "error" ? "copy-error" : "sr-only"}>
				{prompt || status ? label : ""}
			</output>
		</button>
	);
}
