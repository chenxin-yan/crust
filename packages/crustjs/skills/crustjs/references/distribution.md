# Ship the application users tested

## Choose what runs on the user's machine

Use `crustjs` in the app and `@crustjs/cli` as a local dev dependency. The build CLI runs on Node.js and needs `bun` on `PATH` even for Node targets. Check installed `crust build --help` for flags. In `package.json`:

- Map each `bin` key to its executable source entry. The key must match the corresponding `defineCommand(name)` root. Keep definitions deterministic: preparation needs to discover the same commands as a normal run. Move network calls, credential reads and costly action-only imports into the action or lazy Context setup.
- Prefer static imports for tree-shakeable modules. Load an expensive package with `await import("pkg")` in the action that uses it. Node.js ESM source has no bare `require()`. A single-file bundle can hoist a helper’s static built-in imports even if you load the helper dynamically. For example, call `process.getBuiltinModule("node:child_process")` only in the branch that starts a child.
- Choose `crust.runtime` for the actual runtime (Node or Bun). Set `crust.artifact` to `"package"` when users supply it, or `"binary"` to embed it. Declare release `crust.targets` for binaries. Use `crust.external` only for runtime packages that need dependencies installed separately, such as native addons. Keep the framework bundled.
- Runtime packages cache compiled code by default on Node.js, not Bun. Set `crust.codeCache: true` for a Bun CLI users run often between updates, not one-shot tools or CLIs that import sensitive configuration. The second launch pays for compilation, and Bun can retain source from runtime imports. `--bytecode` takes precedence.
- Ship static directories via `crust.include` using project-relative paths. Resolve the shipped copy with `artifactPath("templates/base")` from `crustjs`. The user's working directory is for user input, not package assets.

## Generate discovery material from the tree

Declare descriptions, choices and sections once on the command. Set `literal` to preserve line breaks and `only` or `except` to limit a section's audience. Attach these generators to the root:

- Use `completion()` from `crustjs/completion` for shell scripts. Prefer static choices. A live `complete` callback replaces normal candidates and can run on every Tab; keep it cheap and free of side effects.
- Use `man()` from `crustjs/man` for build-time manual pages. It doesn't add a runtime command.
- For an agent to **operate this application**, use `skills()` from `crustjs/skills` for generated files and link management, or `skillFiles()` when another installer owns links. Give the generated skill a nonblank description on the root or in the options so agents know when to select it. Without one, generation fails.
- For a custom consumer import `snapshot` from `crustjs`, inspect `await snapshot(app)`, and use `buildCommandDocumentation` or `visibleSectionsFor` from `crustjs/tooling`. Don't scrape terminal help.

For custom artifacts, see [Extension build hooks](extensions.md). Keep secrets out of `PUBLIC_*` variables and build constants: their values ship in the output.

## Verify the stage

Run the validating build before inspecting `.crust/`: failure can leave an older stage intact. Run the staged command outside the project to catch missing assets. Bun AOT builds only for the host; combine matching stages for a multi-platform release. Preview with `crust publish --dry-run` before an authorized publish. Publishing uses the existing stage without rebuilding.
