//#region extension
import { defineCommand } from "crustjs";
import { help } from "crustjs/extensions";
import { skills } from "crustjs/skills";

const deploy = defineCommand("deploy", { description: "Deploy the app" }).action(() => {});

export const app = defineCommand("my-cli", { description: "Manage deployments", version: "1.2.3" })
	.add(deploy)
	.extend(help(), skills());
//#endregion

//#region files
import { defineCommand as defineFilesCommand } from "crustjs";
import { skillFiles } from "crustjs/skills";

export const filesApp = defineFilesCommand("my-cli", {
	description: "Manage deployments",
	version: "1.2.3",
}).extend(skillFiles({ extras: ["skills/deploy-guide"] }));
//#endregion

//#region write
import { writeSkills } from "crustjs/skills";

const files = await writeSkills({
	app,
	outDir: "dist/skills",
	version: "1.2.3",
});
console.log(files);
// ["my-cli/SKILL.md", "my-cli/commands/my-cli.md", "my-cli/commands/deploy.md",
//  "my-cli/commands/skills.md", "my-cli/commands/skills/install.md",
//  "my-cli/commands/skills/repair.md", "my-cli/commands/skills/uninstall.md"]
//#endregion

//#region sections
import { defineCommand as defineSectionCommand } from "crustjs";
import { skills as sectionSkills } from "crustjs/skills";

export const documentedDeploy = defineSectionCommand("deploy", {
	sections: [
		{ title: "Safety", body: "Run preview first." },
		{
			title: "Agent procedure",
			body: "Inspect preview output.",
			only: [sectionSkills],
		},
	],
}).action(() => {});
//#endregion
