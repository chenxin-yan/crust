// The common pairing: tracks what help() and version() cost a shipped CLI, with
// the help renderer reachable only through its lazy import.
import { execute, Crust } from "crustjs";
import { help, version } from "crustjs/extensions";

const app = new Crust("probe", { version: "1.0.0" }).extend(help(), version()).action(() => {});

await execute(app);
