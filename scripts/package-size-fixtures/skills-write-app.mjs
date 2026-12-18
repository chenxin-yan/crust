import { Crust } from "crustjs";
import { writeSkills } from "crustjs/skills";

const app = new Crust("probe", { description: "Example CLI" }).action(({ stdout }) => stdout("ok"));

export function generate(outDir) {
	return writeSkills({ app, outDir });
}
