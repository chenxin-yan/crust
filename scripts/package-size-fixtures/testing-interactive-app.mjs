import { Crust } from "crustjs";
import { runInteractive } from "crustjs/testing/interactive";

const app = new Crust("probe").action(({ stdout }) => stdout("ok"));

export const result = await runInteractive(app, []).done;
