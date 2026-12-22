import { execute, defineCommand } from "crustjs";
import { help } from "crustjs/extensions";

const deploy = defineCommand("deploy", {
	description: "Deploy a release",
	// [!code highlight]
	sections: [{ title: "Exit codes", body: "0  Deployed\n1  Deploy failed" }],
}).action(({ stdout }) => stdout("Deploying"));

const app = defineCommand("my-cli", {
	// [!code highlight]
	sections: [{ title: "Environment", body: "DEPLOY_TOKEN  Token sent with every request" }],
})
	.extend(help())
	.add(deploy);

await execute(app);
