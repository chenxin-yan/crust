import { Crust } from "@crustjs/core";
import { didYouMean, help, noColor, version } from "@crustjs/extensions";

export const app = new Crust("my-cli", { version: "0.2.0" }).extend(
	noColor(),
	version(),
	help(),
	didYouMean(),
);
