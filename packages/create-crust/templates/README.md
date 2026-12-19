# <%~ it.name %>

A CLI built with [Crust](https://crustjs.com).

Runtime: **<%~ it.runtime %>**. Build output: **<%~ it.artifact %>**.

## Development

Install dependencies if you skipped installation or just cloned the project:

```sh
<%~ it.install %>
```

```sh
# Run in dev mode
<%~ it.run %> dev

# Run the tests in src/*.test.ts
<%~ it.run %> test

# Type-check
<%~ it.run %> check:types

# Build into .crust/
<%~ it.run %> build

# Run the built CLI
<%~ it.run %> start
```

## Build and distribution

`<%~ it.run %> build` type-checks the project with `tsc --noEmit`, then stages the selected output and npm metadata in `.crust/`:

- `package`: a JavaScript bundle in `.crust/root/` that requires the selected runtime installed.
- `binary`: a standalone executable for this machine. `crust.targets` in `package.json` lists the platforms a release ships. Remove any you do not ship.

To switch from a binary to a runtime package, update `package.json`:

- Set `crust.artifact` to `"package"` and remove `crust.targets` and `crust.aot` if present.
- Set `scripts.build` to `crust build` and remove `scripts.build:release`.
- Set `scripts.start` to `<%~ it.runtime %> .crust/root/bin/<%~ it.name %>.js`.

After switching, use `<%~ it.run %> build` to stage the release. Skip the binary staging steps below.

The `crust` command runs on Node.js 24+. Install [Bun](https://bun.com/docs/installation) <%~ it.bunVersion %> on `PATH` locally and in CI for all builds, including Node.js targets. Node binaries additionally need Node 26+ and the `tsdown` and `@tsdown/exe` devDependencies, at the exact versions `@crustjs/cli` asks for. Crust does not install or upgrade compilers. See [compiler requirements](https://crustjs.com/docs/guide/build-and-distribution#binary-runtime-version).

### Release

<%~ it.stage %>

`<%~ it.run %> release` publishes the existing `.crust/` to npm **without rebuilding**. Check that staging succeeded for the current revision first. Preview with `npx crust publish --dry-run` first.

Publishing to npm is optional. For direct downloads, Homebrew or Scoop, distribute the executable and adjacent assets from `.crust/<platform>/bin/`. Direct binaries need no separately installed JavaScript runtime; the generated npm binary launcher needs Node.js. Crust does not generate installer definitions or publish release archives. See [custom distribution](https://crustjs.com/docs/guide/build-and-distribution#custom-distribution).

## Usage

```sh
# Run the CLI
<%~ it.name %> world
<%~ it.name %> --greet Hey world
```
