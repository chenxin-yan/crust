import { execute } from "crustjs";

import { app } from "./app.ts";
import { greetCommand } from "./commands/greet.ts";

await execute(app.add(greetCommand));
