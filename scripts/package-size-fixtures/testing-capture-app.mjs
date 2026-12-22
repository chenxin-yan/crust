import { defineCommand } from "crustjs";
import { captureExecute } from "crustjs/testing";

const app = defineCommand("probe").action(({ stdout }) => stdout("ok"));

export const result = await captureExecute(app, []);
