import { execute, defineCommand } from "crustjs";
import { version } from "crustjs/extensions";
import { skills } from "crustjs/skills";

// [!code highlight]
const release = process.env.APP_RELEASE ?? "dev";

const app = defineCommand("my-cli", { description: "Manage deployments", version: release })
	.extend(version(), skills())
	.action(() => {});

await execute(app);
