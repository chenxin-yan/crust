import { Crust } from "@crustjs/core";
import { version } from "@crustjs/extensions";
import { skills } from "@crustjs/skills";

// [!code highlight]
const release = process.env.APP_RELEASE ?? "dev";

const app = new Crust("my-cli", { description: "Manage deployments", version: release })
	.extend(version(), skills({}))
	.action(() => {});

await app.execute();
