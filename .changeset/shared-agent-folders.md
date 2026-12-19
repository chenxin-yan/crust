---
"crustjs": patch
---

Follow the `skills@1.11.0` registry. Goose now uses the shared `.agents/skills` folder for project installs, and Zencoder uses it for both project and global installs. For an existing Goose project, remove the old `.goose/skills/<name>` symlink only if it points to the shared `.agents/skills/<name>` entry.
