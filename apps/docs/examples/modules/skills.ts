//#region extension
import { Crust, defineCommand } from "crustjs";
import { help } from "crustjs/extensions";
import { skills } from "crustjs/skills";

const deploy = defineCommand("deploy", { description: "Deploy the app" }, (command) =>
	command.action(() => {}),
);

export const app = new Crust("my-cli", { description: "Manage deployments", version: "1.2.3" })
	.add(deploy)
	.extend(help(), skills());
//#endregion

//#region files
import { Crust as FilesCrust } from "crustjs";
import { skillFiles } from "crustjs/skills";

export const filesApp = new FilesCrust("my-cli", {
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

export const documentedDeploy = defineSectionCommand(
	"deploy",
	{
		sections: [
			{ title: "Safety", body: "Run preview first." },
			{
				title: "Agent procedure",
				body: "Inspect preview output.",
				only: [sectionSkills],
			},
		],
	},
	(command) => command.action(() => {}),
);
//#endregion
