# create-crust

Scaffold a new Crust CLI project for Bun or Node.js

## Usage

```sh
npm create crust@latest my-cli
# or
pnpm create crust@latest my-cli
# or
bun create crust@latest my-cli
```

Choose a runtime and build output, then decide whether to install dependencies and initialize Git. Bun binaries also offer a choice of bytecode or experimental AOT.

To skip prompts:

```sh
npx create-crust@latest my-cli --runtime node --artifact binary --no-install --no-git
npx create-crust@latest my-tool --runtime bun --aot --no-install --no-git
```

## Options

Without a terminal, pass a directory, `--runtime`, `--install` or `--no-install`, and (outside a repository) `--git` or `--no-git`. Pass `--overwrite` for an existing destination, even an empty one. For the current directory (`.`), you need it only if the directory is nonempty.

| Option                          | Default                                 | Effect                                                                                                                       |
| ------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `[directory]`                   | prompt, `my-cli`                        | The directory name becomes the package and command name. Use `.` for the current directory.                                  |
| `--runtime`                     | `bun`                                   | Set `crust.runtime` to `bun` or `node` for development and builds.                                                           |
| `--artifact`                    | `binary` for Bun, `package` for Node.js | Set `crust.artifact` to a standalone executable (`binary`) or a JavaScript bundle (`package`).                               |
| `--aot`, `--no-aot`             | bytecode for Bun binaries               | Enable experimental AOT (`crust.aot: true`) for Bun binaries only. Requires Bun 1.5+ and a matching host per release target. |
| `--install`, `--no-install`     | install                                 | Install dependencies with the detected package manager.                                                                      |
| `--git`, `--no-git`             | initialize                              | Initialize Git outside an existing repository. Commit the scaffold only in a fresh destination.                              |
| `--overwrite`, `--no-overwrite` | prompt, don't overwrite                 | Replace conflicting files without deleting unrelated files.                                                                  |

Use a [valid new npm package name](https://github.com/npm/validate-npm-package-name#naming-rules): start with a lowercase letter or digit, use only lowercase letters, digits, `.`, `_`, and `-`, and avoid Node.js module names such as `http`.

`start` uses the selected runtime for a package and a Node.js launcher for a binary. Binary projects list all targets for the runtime in `crust.targets`. [Node.js binaries](https://crustjs.com/docs/guide/build-and-distribution#nodejs-binaries) also get `tsdown` and `@tsdown/exe` as dev dependencies.

For installation and README commands, the initializer uses the destination lockfile, then the invoking package manager. When run by path without either, it uses Bun for Bun projects and npm for Node.js projects.

## Documentation

[Quick start](https://crustjs.com/docs/quick-start) · [Build and distribution](https://crustjs.com/docs/guide/build-and-distribution)
