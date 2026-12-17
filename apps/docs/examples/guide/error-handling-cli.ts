import { execute, Crust } from "crustjs";

const app = new Crust("deploy").action(() => {
	throw new Error("Could not connect to api.example.com. Check your network connection.");
});

await execute(app);
