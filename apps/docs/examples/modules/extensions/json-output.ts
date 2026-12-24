import { execute, defineCommand } from "crustjs";
import { json } from "crustjs/extensions";
import { z } from "zod";

async function waitForApproval(): Promise<string> {
	return "ada";
}

//#region users
const users = defineCommand("users", { description: "List users" })
	// [!code highlight]
	.result(z.array(z.object({ id: z.number(), name: z.string() })))
	.action(() => [
		{ id: 1, name: "Ada" },
		{ id: 2, name: "Linus" },
	])
	.print((rows, { stdout }) => {
		stdout("ID  NAME");
		for (const row of rows) {
			stdout(`${row.id}   ${row.name}`);
		}
	});
//#endregion

//#region login
const login = defineCommand("login", { description: "Log in" })
	.result(z.object({ user: z.string() }))
	.action(async ({ stderr }) => {
		// stderr() is always live, so the user sees this while the command waits.
		// [!code highlight]
		stderr("Open https://example.com/device and enter ABCD-1234");
		return { user: await waitForApproval() };
	});
//#endregion

const app = defineCommand("my-cli").extend(json()).add(users, login);

await execute(app);
