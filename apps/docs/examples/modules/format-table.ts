import { table, truncate, wrap } from "@crustjs/format";

const services = [
	{ name: "api", port: 3000, description: "Public HTTP API" },
	{ name: "worker", port: 808, description: "Background job processing" },
] as const;

console.log(table(services, { columns: ["name", "port"] }));
// name    port
// api     3000
// worker  808

console.log(
	table(services, {
		columns: [
			{ header: "NAME", value: (s) => truncate(s.name, 12) },
			{ header: "PORT", value: (s) => s.port, align: "right" },
			{ header: "DESCRIPTION", value: (s) => wrap(s.description, 15) },
		],
	}),
);
// NAME    PORT  DESCRIPTION
// api     3000  Public HTTP API
// worker   808  Background job
//               processing
