// oxlint-disable import/no-namespace -- Demonstrate a tree-shakable namespace import.
//#region styling
import * as s from "@crustjs/style";

const success = s.pipe(s.bold, s.green);
const brand = s.fg("#ff6600");
const badge = s.pipe(s.bold, s.white, s.bg("#2563eb"));
const docs = s.pipe(s.underline, s.link("https://crustjs.com"));

console.log(success("Built"), brand("Crust"), badge(" INFO "), docs("Docs"));
//#endregion
// oxlint-enable import/no-namespace

//#region control
import { bold, createStyle, red } from "@crustjs/style";

const paint = createStyle({ output: process.stderr });
const error = paint(bold, red);
process.stderr.write(error("Build failed") + "\n");
//#endregion
