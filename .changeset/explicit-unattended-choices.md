---
"crustjs": minor
"create-crust": minor
---

**Breaking:** Unattended commands no longer accept preselected prompt answers. For `skills`, supply any missing scope, skill and agent choices with `--scope`, `--skill` and `--agent`, or use `--all` for an entire install or uninstall.

For `create-crust`, pass a directory, `--runtime`, `--install` or `--no-install`, and (outside a repository) `--git` or `--no-git`. The runtime still determines the default build output. Overwriting still requires `--overwrite` without a terminal.
