import { defineCommand, defineExtension, execute } from "crustjs";
import { help, json, version } from "crustjs/extensions";

const invoice = defineCommand("invoice", { description: "Show an invoice" })
	.args({ name: "id", type: "string", required: true })
	.action(({ args }) => ({ invoice: args.id, status: "paid" }))
	.print(({ invoice: id, status }) => `invoice ${id}: ${status}`);

const billingPolicy = defineExtension("acme:billing-policy")
	.flags({ summary: { type: "boolean", description: "Show billing summary" } })
	.globalFlags({ approved: { type: "boolean", description: "Confirm billing access" } })
	.preRun(({ flags, scope, commandPathOf, stderr }) => {
		if (!flags.approved) {
			throw new Error(`Pass --approved under "${scope.path.join(" ")}"`);
		}
		const target = commandPathOf(invoice);
		if (target) {
			stderr(`policy scope: ${scope.path.join(" ")} (invoice at ${target.join(" ")})`);
		}
	});

// Reusable command: carries its own subtree Extension and no entry-only Extensions.
export const billing = defineCommand("billing", { description: "Manage billing" })
	.extend(billingPolicy)
	.add(invoice);

// Standalone entry: add entry-only Extensions here, or execute `billing` directly.
export const standalone = billing.extend(help(), version("2.0.0"), json());

// Host entry: attach `billing` directly or renamed with `.as()`; `status` stays unaffected.
const status = defineCommand("status", { description: "Show service status" }).action(
	({ stdout }) => stdout("ok"),
);

export const acme = defineCommand("acme", { version: "1.0.0" })
	.extend(help(), version(), json())
	.add(status, billing, billing.as("replica"));

await execute(acme);
