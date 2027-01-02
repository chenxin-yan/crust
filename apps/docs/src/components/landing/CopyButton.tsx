import { useGT } from "gt-tanstack-start";
import { Bot, Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { track } from "@/lib/analytics";

export function CopyButton({
	text,
	placement,
}: {
	text: string;
	placement: "hero" | "tabs" | "prompt";
}) {
	const t = useGT();
	const manual = useRef<HTMLDialogElement>(null);
	const [status, setStatus] = useState<"copied" | "manual">();
	useEffect(() => {
		if (status === "manual") {
			manual.current?.showModal();
			manual.current?.querySelector("textarea")?.select();
		}
		if (status === "copied") {
			const timer = setTimeout(() => setStatus(undefined), 1800);
			return () => clearTimeout(timer);
		}
		return undefined;
	}, [status]);
	async function copy() {
		try {
			await navigator.clipboard.writeText(text);
		} catch {
			// The Clipboard API is unavailable on non-local HTTP and can be denied by the browser.
			setStatus("manual");
			return;
		}
		setStatus("copied");
		if (placement === "prompt") {
			track({ event: "agent_prompt_copy", page: "/" });
			return;
		}
		const manager = text.split(" ", 1)[0];
		if (manager === "npm" || manager === "pnpm" || manager === "yarn" || manager === "bun") {
			track({ event: "install_copy", manager, placement });
		}
	}
	const prompt = placement === "prompt";
	const idle = prompt ? t`Copy prompt` : t`Copy`;
	const copied = status === "copied";
	const label = copied ? t`Copied` : idle;
	return (
		<>
			<button
				type="button"
				className={prompt ? "prompt-copy" : "install-command"}
				onClick={() => void copy()}
				title={prompt ? t`Copy a setup prompt for your coding agent` : label}
				aria-label={prompt ? label : label + ": " + text}
				data-idle={prompt ? idle : undefined}
			>
				{prompt ? (
					<output>
						{copied ? <Check size={17} /> : <Bot size={17} />}
						{label}
					</output>
				) : (
					<>
						<code dir="ltr">{text}</code>
						{copied ? <Check size={17} /> : <Copy size={17} />}
						<output className="sr-only">{copied ? label : ""}</output>
					</>
				)}
			</button>
			{status === "manual" && (
				<dialog
					ref={manual}
					className="manual-copy"
					aria-label={idle}
					onClose={() => setStatus(undefined)}
				>
					<form method="dialog">
						<label>
							{t`Automatic copy is unavailable. Copy the selected text instead.`}
							<textarea
								dir="ltr"
								readOnly
								value={text}
								rows={prompt ? 10 : 2}
								onClick={(event) => event.currentTarget.select()}
							/>
						</label>
						<button type="submit">{t`Close`}</button>
					</form>
				</dialog>
			)}
		</>
	);
}
