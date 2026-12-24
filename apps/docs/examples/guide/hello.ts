import { execute, defineCommand } from "crustjs";

const app = defineCommand("hello").action(({ stdout }) => {
	stdout("Hello!");
});

await execute(app);
