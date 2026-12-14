import { Crust } from "crustjs";

const app = new Crust("hello").action(({ stdout }) => {
	stdout("Hello!");
});

await app.execute();
