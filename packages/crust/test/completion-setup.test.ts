import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { snapshot, defineCommand } from "crustjs";
import { completion } from "crustjs/completion";
import { renderCommandIndex } from "crustjs/extensions";
import { renderManPageMdoc } from "crustjs/man";
import { writeSkillsFromSnapshot } from "crustjs/skills";
import { expect, it } from "vite-plus/test";

it("shows completion()'s Setup lines as written in a man page, a generated skill and --llms", async () => {
	const root = await snapshot(
		defineCommand("mycli", { description: "My CLI", version: "1.0.0" })
			.extend(completion())
			.action(() => {}),
	);
	const lines = "# bash, in ~/.bashrc\nsource <(mycli completion bash)\n";
	const dir = mkdtempSync(join(tmpdir(), "crust-completion-setup-"));
	try {
		await writeSkillsFromSnapshot(root, { outDir: join(dir, "skills") });

		expect(renderManPageMdoc({ root, path: ["completion"] })).toContain(
			`.Sh SETUP\n.Bd -literal -offset indent\n${lines}`,
		);
		expect(
			readFileSync(join(dir, "skills", "mycli", "commands", "completion.md"), "utf8"),
		).toContain(`## Setup\n\`\`\`\n${lines}`);
		expect(await renderCommandIndex(root)).toContain(`### Setup\n\n\`\`\`\n${lines}`);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
