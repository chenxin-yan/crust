import { defineCommand } from "crustjs";
import { runInteractive } from "crustjs/testing/interactive";

const app = defineCommand("probe").action(({ stdout }) => stdout("ok"));

export const result = await runInteractive(app, []).done;
