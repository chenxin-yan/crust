import { execute, defineCommand } from "crustjs";
import { z } from "zod";

// [!code highlight]
const Port = z.coerce.number().int().min(1).max(65_535);

const app = defineCommand("serve")
	// [!code highlight]
	.args({ name: "port", schema: Port.default(3000) })
	.action(({ args, stdout }) => {
		stdout(`listening on port ${args.port}`);
		//                               ^?
	});

await execute(app);
