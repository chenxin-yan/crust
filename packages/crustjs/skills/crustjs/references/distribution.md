# Ship the application users tested

## Choose what runs on the user's machine

Keep `crustjs` as the framework and `@crustjs/cli` as the local build tool. The CLI runs on Node.js. Check that `bun` is on `PATH` before building, even for Node.js targets. For operating flags, consult the installed `crust` command's help. Configure the project in `package.json`:

- Map each `bin` key to its executable source entry. The key must match the corresponding `defineCommand(name)` root. Keep definitions deterministic: preparation needs to discover the same commands as a normal run. Move network calls, credential reads and costly action-only imports into the action or lazy Context setup.
- Choose `crust.runtime` for the actual runtime (Node or Bun). Set `crust.artifact` to `"package"` when users supply it, or `"binary"` to embed it. Declare release `crust.targets` for binaries. Use `crust.external` only for runtime packages that need dependencies installed separately, such as native addons. Keep the framework bundled.
- Ship static directories via `crust.include` using project-relative paths. Resolve the shipped copy with `artifactPath("templates/base")` from `crustjs`. The user's working directory is for user input, not package assets.

## Generate discovery material from the tree

Put descriptions, choices and sections on commands where every consumer can see them. Use a section's `literal` flag for text that must keep line breaks and `only` or `except` for audience-specific instructions.

- Extend the root with `completion()` from `crustjs/completion` (root-only) for shell scripts. Prefer static choices. A live `complete` callback replaces normal candidates and can run on every Tab; keep it cheap and free of side effects.
- Use `man()` from `crustjs/man` (root-only) for build-time manual pages. It doesn't add a runtime command.
- For an agent to **operate this application**, use `skills()` from `crustjs/skills` (root-only) for generated files and link management, or `skillFiles()` (root-only) when another installer owns links. Keep library authoring instructions separate from these operating skills.
- Custom `.build(({ snapshot, scope }) => …)` hooks run once per placement across the command tree against one frozen root `snapshot` and each placement's `scope` (`{ path, command }`), deduplicating identical path and bytes from the same Extension across placements.
- Interactive `skills install` asks all overwrite questions before writing. With `--all` or `--agent`, conflicts are skipped with a warning, not overwritten.
- Run `skills repair --scope project` with the project's installed CLI to migrate working links out of a versioned store. Crust uses the stable `node_modules` path only for the same package and skills directory. Don't redirect a global CLI to a different project copy.
- For a custom consumer import `snapshot` from `crustjs`, inspect `await snapshot(app)`, and use `buildCommandDocumentation` or `visibleSectionsFor` from `crustjs/tooling`. Don't scrape terminal help.

Run the project's validating build and check its exit status before inspecting `.crust/`: a failed build can leave an older stage intact. Exercise the staged command from a different directory. Verify included assets and each generated artifact in what will actually ship, not just the development tree.
