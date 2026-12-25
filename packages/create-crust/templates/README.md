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

Install [Bun](https://bun.com/docs/installation) <%~ it.bunVersion %> on `PATH` locally and in CI, even for Node.js targets. The build CLI itself runs on Node.js 24+. See [build requirements](https://crustjs.com/docs/modules/crust#install) for target-specific tools.

`<%~ it.run %> build` type-checks the project and stages the selected output in `.crust/`. Run `<%~ it.run %> start` to test it.

### Release

<%~ it.stage %>

Publishing to npm is optional. Check that staging succeeded for this revision and preview with `npx crust publish --dry-run`. `<%~ it.run %> release` publishes the existing stage **without rebuilding**.

See [Build and distribution](https://crustjs.com/docs/guide/build-and-distribution) to change artifacts, choose release targets, or distribute binaries outside npm.

## Usage

```sh
# Run the CLI
<%~ it.name %> world
<%~ it.name %> --greet Hey world
```
