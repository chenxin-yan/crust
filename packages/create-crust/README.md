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

The initializer asks for the runtime, build output, dependency installation, and Git initialization. For a Bun standalone binary, it also asks for **Compilation mode**: **Bytecode** or **AOT (experimental)**. Pass flags to skip the prompts:

```sh
npx create-crust@latest my-cli --runtime node --artifact binary --no-install --no-git
npx create-crust@latest my-tool --runtime bun --aot --no-install --no-git
```

## Options

The defaults below are preselected at the prompt. Without an interactive terminal, pass a directory, `--runtime`, `--install` or `--no-install`, and (outside an existing repository) `--git` or `--no-git`. In that mode, `--artifact` is optional (the selected runtime determines the build output), and overwriting requires `--overwrite`.

| Option                          | Default                                 | Effect                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `[directory]`                   | prompt, `my-cli`                        | Destination. Its basename (the current directory's for `.`) becomes the package and command name, so it must meet both rules: a command name of letters, digits, `.`, `_`, and `-`, starting with a letter or digit, and [a name npm accepts for a new package](https://github.com/npm/validate-npm-package-name#naming-rules) (lowercase, not a Node.js core module name such as `http`, and so on) |
| `--runtime`                     | `bun`                                   | `bun` or `node`: the runtime used by the `dev` script, by `start` for a `package` artifact, and by `crust build`; a `binary` artifact's `start` runs its Node.js launcher. Saved as `crust.runtime` in `package.json`                                                                                                                                                                                |
| `--artifact`                    | `binary` for Bun, `package` for Node.js | `binary`: a standalone executable with the runtime embedded. `package`: a JavaScript bundle that needs the runtime installed. Saved as `crust.artifact`; a `binary` also gets every target of the runtime in `crust.targets`, the platforms a release ships, and a Node.js `binary` gets `tsdown` and `@tsdown/exe` as devDependencies                                                               |
| `--aot`, `--no-aot`             | bytecode                                | For Bun binaries, select AOT (experimental, Bun 1.5+) or bytecode. AOT writes `crust.aot: true` and requires a matching host per release target.                                                                                                                                                                                                                                                     |
| `--install`, `--no-install`     | install                                 | Install dependencies with the detected package manager                                                                                                                                                                                                                                                                                                                                               |
| `--git`, `--no-git`             | initialize                              | Initialize a Git repository and commit the scaffold; skipped inside an existing one. A destination that already held files gets the repository with nothing staged or committed                                                                                                                                                                                                                      |
| `--overwrite`, `--no-overwrite` | prompt, don't overwrite                 | When the destination exists (or the current directory is not empty), overwrite conflicting files instead of failing                                                                                                                                                                                                                                                                                  |

Installation, the next steps, and the generated README use the package manager detected from the destination's lockfiles, then the one running `create-crust`; run by path, they use the selected runtime's: bun for Bun, npm for Node.js. Node.js binaries have extra build requirements; see [Build and distribution](https://crustjs.com/docs/guide/build-and-distribution#nodejs-binaries).

## Generated scripts

- `build` stages one runtime package or a binary for the current machine (`--target host`).
- `build:release` is for binaries only. It stages all `crust.targets` for bytecode and Node.js binaries. For AOT, run it on each target host and [combine the stages](https://crustjs.com/docs/guide/build-and-distribution#combine-binary-builds).
- `release` publishes the existing stage without rebuilding. Stage the current revision and preview with `npx crust publish --dry-run` first.

## Documentation

Full docs: [crustjs.com/docs/quick-start](https://crustjs.com/docs/quick-start)
