import { execute, defineCommand } from "crustjs";

const parseDuration = (raw: string): number => {
	const match = /^(\d+)(ms|s)$/.exec(raw);
	if (!match) {
		throw new Error('expected a duration like "500ms" or "30s"');
	}
	const [, amount, unit] = match;
	return Number(amount) * (unit === "s" ? 1000 : 1);
};

const deploy = defineCommand("deploy")
	// [!code highlight]
	.flags({ timeout: { type: "string", parse: parseDuration } })
	.action(({ flags, stdout }) => {
		const timeout = flags.timeout;
		//    ^?
		stdout(`timeout: ${timeout ?? 5000}ms`);
	});

await execute(deploy);
