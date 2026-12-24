import { defineCommand } from "crustjs";
import { writeSkills } from "crustjs/skills";

const app = defineCommand("probe", { description: "Example CLI" }).action(({ stdout }) =>
	stdout("ok"),
);

export function generate(outDir) {
	return writeSkills({ app, outDir });
}
