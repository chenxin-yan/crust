<h1 align="center">
  <img src="assets/crust-logo.png" alt="Crust logo" width="120">
  <br>
  Crust
</h1>
<p align="center">A TypeScript CLI framework with composable modules for humans and agents.</p>

<p align="center">
  <a href="https://github.com/chenxin-yan/crust/blob/main/LICENSE"><img src="https://img.shields.io/npm/l/@crustjs/crust" alt="license"></a>
  <a href="https://github.com/chenxin-yan/crust"><img src="https://img.shields.io/github/stars/chenxin-yan/crust" alt="stars"></a>
</p>

<p align="center">
  <a href="https://crustjs.com">Website & Docs</a>
  <span>&nbsp;&nbsp;•&nbsp;&nbsp;</span>
  <a href="./CONTRIBUTING.md">Contributing</a>
  <span>&nbsp;&nbsp;•&nbsp;&nbsp;</span>
  <a href="https://github.com/chenxin-yan/crust/issues">Issues</a>
  <span>&nbsp;&nbsp;•&nbsp;&nbsp;</span>
  <a href="https://discord.gg/sQF8hdN6Ht">Discord</a>
</p>

## What is Crust?

Crust is a TypeScript CLI framework for humans and agents. Define a command once with full type inference, and it runs as a CLI, packages as an agent skill, and can be exposed over MCP. Composable modules add prompts, progress, TUI, styling, persistence, man pages, and testing helpers as you need them. It runs on Bun and Node.js, with native Bun integrations. Its defaults follow the modern best practices in the [Command Line Interface Guidelines](https://clig.dev), so a CLI built with Crust behaves the way people expect from the tools they already use.

## Who uses Crust?

- [gyst](https://github.com/chenxin-yan/gyst)
- [Nia](https://github.com/nozomio-labs/nia-cli) by [Nozomio Labs](https://www.trynia.ai/)

## Getting Started

### Bun

```sh
bun create crust@latest my-cli
cd my-cli
bun run dev
```

### npm

```sh
npm create crust@latest my-cli
cd my-cli
npm run dev
```

### pnpm

```sh
pnpm create crust@latest my-cli
cd my-cli
pnpm run dev
```

### Yarn (2+)

```sh
yarn dlx create-crust@latest my-cli
cd my-cli
yarn run dev
```

## Packages

| Package                                                                    | Description                                                                                                                        | Version                                                                                                       | Downloads                                                                                                            |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| [`@crustjs/crust`](https://www.npmjs.com/package/@crustjs/crust)           | CLI to build and publish Crust apps as npm packages or standalone binaries                                                         | [![npm](https://img.shields.io/npm/v/@crustjs/crust)](https://www.npmjs.com/package/@crustjs/crust)           | [![downloads](https://img.shields.io/npm/dm/@crustjs/crust)](https://www.npmjs.com/package/@crustjs/crust)           |
| [`@crustjs/core`](https://www.npmjs.com/package/@crustjs/core)             | Define, parse, route, and run type-safe CLI commands with Contexts and Extensions                                                  | [![npm](https://img.shields.io/npm/v/@crustjs/core)](https://www.npmjs.com/package/@crustjs/core)             | [![downloads](https://img.shields.io/npm/dm/@crustjs/core)](https://www.npmjs.com/package/@crustjs/core)             |
| [`@crustjs/man`](https://www.npmjs.com/package/@crustjs/man)               | Generate mdoc(7) manual pages from Crust command definitions                                                                       | [![npm](https://img.shields.io/npm/v/@crustjs/man)](https://www.npmjs.com/package/@crustjs/man)               | [![downloads](https://img.shields.io/npm/dm/@crustjs/man)](https://www.npmjs.com/package/@crustjs/man)               |
| [`@crustjs/testing`](https://www.npmjs.com/package/@crustjs/testing)       | Test helpers for Crust CLIs with captured output and fake interactive terminals                                                    | [![npm](https://img.shields.io/npm/v/@crustjs/testing)](https://www.npmjs.com/package/@crustjs/testing)       | [![downloads](https://img.shields.io/npm/dm/@crustjs/testing)](https://www.npmjs.com/package/@crustjs/testing)       |
| [`@crustjs/extensions`](https://www.npmjs.com/package/@crustjs/extensions) | Official Crust Extensions for help, version, JSON I/O, schemas, search, prompts, confirmations, next steps, telemetry, and updates | [![npm](https://img.shields.io/npm/v/@crustjs/extensions)](https://www.npmjs.com/package/@crustjs/extensions) | [![downloads](https://img.shields.io/npm/dm/@crustjs/extensions)](https://www.npmjs.com/package/@crustjs/extensions) |
| [`@crustjs/completion`](https://www.npmjs.com/package/@crustjs/completion) | Shell completion scripts for bash, zsh, fish, and PowerShell from Crust command definitions                                        | [![npm](https://img.shields.io/npm/v/@crustjs/completion)](https://www.npmjs.com/package/@crustjs/completion) | [![downloads](https://img.shields.io/npm/dm/@crustjs/completion)](https://www.npmjs.com/package/@crustjs/completion) |
| [`@crustjs/style`](https://www.npmjs.com/package/@crustjs/style)           | Terminal styling, colors, and hyperlinks                                                                                           | [![npm](https://img.shields.io/npm/v/@crustjs/style)](https://www.npmjs.com/package/@crustjs/style)           | [![downloads](https://img.shields.io/npm/dm/@crustjs/style)](https://www.npmjs.com/package/@crustjs/style)           |
| [`@crustjs/format`](https://www.npmjs.com/package/@crustjs/format)         | ANSI-aware terminal width, padding, wrapping, truncation, and tables                                                               | [![npm](https://img.shields.io/npm/v/@crustjs/format)](https://www.npmjs.com/package/@crustjs/format)         | [![downloads](https://img.shields.io/npm/dm/@crustjs/format)](https://www.npmjs.com/package/@crustjs/format)         |
| [`@crustjs/progress`](https://www.npmjs.com/package/@crustjs/progress)     | Spinners and determinate progress indicators for terminal tasks                                                                    | [![npm](https://img.shields.io/npm/v/@crustjs/progress)](https://www.npmjs.com/package/@crustjs/progress)     | [![downloads](https://img.shields.io/npm/dm/@crustjs/progress)](https://www.npmjs.com/package/@crustjs/progress)     |
| [`@crustjs/prompts`](https://www.npmjs.com/package/@crustjs/prompts)       | Interactive terminal prompts — input, password, confirm, select, multiselect, filter, multifilter, and editor                      | [![npm](https://img.shields.io/npm/v/@crustjs/prompts)](https://www.npmjs.com/package/@crustjs/prompts)       | [![downloads](https://img.shields.io/npm/dm/@crustjs/prompts)](https://www.npmjs.com/package/@crustjs/prompts)       |
| [`@crustjs/tui`](https://www.npmjs.com/package/@crustjs/tui)               | Bun-only OpenTUI lifecycle runner for full-screen terminal apps and Crust Command Actions                                          | [![npm](https://img.shields.io/npm/v/@crustjs/tui)](https://www.npmjs.com/package/@crustjs/tui)               | [![downloads](https://img.shields.io/npm/dm/@crustjs/tui)](https://www.npmjs.com/package/@crustjs/tui)               |
| [`@crustjs/effect`](https://www.npmjs.com/package/@crustjs/effect)         | Effect.ts v4 adapter for Crust Command Actions, Contexts, schemas, and errors                                                      | [![npm](https://img.shields.io/npm/v/@crustjs/effect)](https://www.npmjs.com/package/@crustjs/effect)         | [![downloads](https://img.shields.io/npm/dm/@crustjs/effect)](https://www.npmjs.com/package/@crustjs/effect)         |
| [`@crustjs/env`](https://www.npmjs.com/package/@crustjs/env)               | Typed, validated environment variables as a Crust Context, documented in help, man pages, and agent skills                         | [![npm](https://img.shields.io/npm/v/@crustjs/env)](https://www.npmjs.com/package/@crustjs/env)               | [![downloads](https://img.shields.io/npm/dm/@crustjs/env)](https://www.npmjs.com/package/@crustjs/env)               |
| [`@crustjs/config`](https://www.npmjs.com/package/@crustjs/config)         | Typed CLI settings backed by config files, wired into Crust flags and a built-in config command                                    | [![npm](https://img.shields.io/npm/v/@crustjs/config)](https://www.npmjs.com/package/@crustjs/config)         | [![downloads](https://img.shields.io/npm/dm/@crustjs/config)](https://www.npmjs.com/package/@crustjs/config)         |
| [`@crustjs/store`](https://www.npmjs.com/package/@crustjs/store)           | Typed JSON persistence for CLI config, data, state, and cache files                                                                | [![npm](https://img.shields.io/npm/v/@crustjs/store)](https://www.npmjs.com/package/@crustjs/store)           | [![downloads](https://img.shields.io/npm/dm/@crustjs/store)](https://www.npmjs.com/package/@crustjs/store)           |
| [`@crustjs/skills`](https://www.npmjs.com/package/@crustjs/skills)         | Generate and install agent skills for AI coding assistants from Crust commands                                                     | [![npm](https://img.shields.io/npm/v/@crustjs/skills)](https://www.npmjs.com/package/@crustjs/skills)         | [![downloads](https://img.shields.io/npm/dm/@crustjs/skills)](https://www.npmjs.com/package/@crustjs/skills)         |
| [`@crustjs/mcp`](https://www.npmjs.com/package/@crustjs/mcp)               | Serve a Crust CLI as MCP tools over stdio                                                                                          | [![npm](https://img.shields.io/npm/v/@crustjs/mcp)](https://www.npmjs.com/package/@crustjs/mcp)               | [![downloads](https://img.shields.io/npm/dm/@crustjs/mcp)](https://www.npmjs.com/package/@crustjs/mcp)               |
| [`@crustjs/openapi`](https://www.npmjs.com/package/@crustjs/openapi)       | Commands, a typed client and an api command from a CLI's pinned OpenAPI spec                                                       | [![npm](https://img.shields.io/npm/v/@crustjs/openapi)](https://www.npmjs.com/package/@crustjs/openapi)       | [![downloads](https://img.shields.io/npm/dm/@crustjs/openapi)](https://www.npmjs.com/package/@crustjs/openapi)       |
| [`@crustjs/auth`](https://www.npmjs.com/package/@crustjs/auth)             | OAuth sign-in for CLIs: browser and device-code login, plus the OAuth building blocks                                              | [![npm](https://img.shields.io/npm/v/@crustjs/auth)](https://www.npmjs.com/package/@crustjs/auth)             | [![downloads](https://img.shields.io/npm/dm/@crustjs/auth)](https://www.npmjs.com/package/@crustjs/auth)             |
| [`@crustjs/create`](https://www.npmjs.com/package/@crustjs/create)         | Headless scaffolding engine for building project generators                                                                        | [![npm](https://img.shields.io/npm/v/@crustjs/create)](https://www.npmjs.com/package/@crustjs/create)         | [![downloads](https://img.shields.io/npm/dm/@crustjs/create)](https://www.npmjs.com/package/@crustjs/create)         |
| [`create-crust`](https://www.npmjs.com/package/create-crust)               | Scaffold a new Crust CLI project for Bun or Node.js                                                                                | [![npm](https://img.shields.io/npm/v/create-crust)](https://www.npmjs.com/package/create-crust)               | [![downloads](https://img.shields.io/npm/dm/create-crust)](https://www.npmjs.com/package/create-crust)               |
