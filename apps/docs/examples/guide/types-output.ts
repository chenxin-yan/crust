import { run, defineCommand } from "crustjs";
import { z } from "zod";

const User = z.object({ id: z.number(), role: z.enum(["admin", "member"]).default("member") });

const whoami = defineCommand("whoami")
	.result(User)
	.action(() => ({ id: 1 }));

const outcome = await run(whoami, []);
if (outcome.status === "completed") {
	const user = outcome.result;
	//    ^?
	console.log(user.role); // "member"
}
