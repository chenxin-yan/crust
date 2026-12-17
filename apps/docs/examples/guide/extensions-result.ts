import { Crust, defineExtension, run } from "crustjs";
import { json } from "crustjs/extensions";

const changes = defineExtension("acme:changes").onResult((result, { exitCode, stdout }) => {
	if (result !== "changed") {
		return undefined;
	}
	exitCode(1);
	return () => stdout("Changes detected");
});

const app = new Crust("check").extend(changes, json()).action(() => "changed");

const outcome = await run(app, []);
console.log(outcome.status, outcome.exitCode); // completed 1
console.log(outcome.stdout); // Changes detected
