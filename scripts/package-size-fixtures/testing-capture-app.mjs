import { Crust } from "crustjs";
import { captureExecute } from "crustjs/testing";

const app = new Crust("probe").action(({ stdout }) => stdout("ok"));

export const result = await captureExecute(app, []);
