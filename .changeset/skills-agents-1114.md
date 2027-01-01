---
"crustjs": minor
---

**Breaking:** The `skills@1.12.2` registry removes `iflow-cli` and makes Replit project-only. Remove `iflow-cli` from agent selections and use project scope for Replit. Cursor, Goose, Kiro, OpenCode and other agents now read the shared `.agents/skills` directory at both scopes. Uninstall no longer visits their former directories. Remove an old symlink only after checking that it points to the shared skill.

Global installs, detection and removal now follow the active Hermes and OpenClaw profiles.
