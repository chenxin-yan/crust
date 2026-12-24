//#region runtime-secret
import { execute, defineCommand } from "crustjs";

const cli = defineCommand("my-cli").action(({ stdout }) => {
	// [!code highlight]
	const token = process.env.API_TOKEN;
	if (!token) {
		throw new Error("Missing API_TOKEN");
	}
	stdout("Deploying");
});
//#endregion

//#region build-constant
const app = cli.add(
	defineCommand("origin").action(({ stdout }) => {
		// [!code highlight]
		stdout(process.env.PUBLIC_API_ORIGIN ?? "No public origin configured");
	}),
);

await execute(app);
//#endregion
