import { execute, defineCommand } from "crustjs";

const app = defineCommand("deploy").action(() => {
	throw new Error("Could not connect to api.example.com. Check your network connection.");
});

await execute(app);
