import type { AgentTarget } from "../../src/skills/agents.ts";
import { getSkillStatus, installSkill, uninstallSkill } from "../../src/skills/install.ts";

// Compile-time regression checks; intentionally never invoked.
// agent lists accept readonly arrays
function _typecheckAcceptsReadonlyAgents() {
	const agents = ["claude-code"] as const satisfies ReadonlyArray<AgentTarget>;
	void installSkill({ sourceDir: "skills/demo", agents });
	void uninstallSkill({ name: "demo", agents });
	void getSkillStatus({ name: "demo", sourceDir: "skills/demo", agents });
}
