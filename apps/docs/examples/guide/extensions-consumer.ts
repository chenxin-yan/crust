import { Crust, defineCommand, defineExtension } from "@crustjs/core";
import { visibleSectionsFor } from "@crustjs/core/tooling";

export const webDocs = defineExtension("acme:web-docs").build(({ snapshot }) => {
	// [!code highlight]
	const lines = visibleSectionsFor(snapshot, webDocs).flatMap(({ path, sections }) => [
		//                                                            ^?
		//                                                                  ^?
		`# ${[snapshot.meta.name, ...path].join(" ")}`,
		...sections.map((s) => `## ${s.title}\n\n${s.body}`),
	]);
	return [{ path: "web-docs/docs.md", content: lines.join("\n\n") }];
});

const deploy = defineCommand(
	"deploy",
	{
		sections: [
			{ title: "Safety", body: "Run preview first." },
			// [!code highlight]
			{ title: "Screenshots", body: "![preview](preview.png)", only: [webDocs] },
		],
	},
	(command) => command.action(() => {}),
);

const app = new Crust("my-cli").add(deploy).extend(webDocs);
await app.execute();
