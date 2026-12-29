# Benchmarks

One small CLI, written with Crust and with each popular alternative, built and measured the same way. Separate [Crust workloads](#crust-workloads) measure real commands, cache use and binary distribution. [results.md](./results.md) is the last full run.

## Run

Needs Node.js, Bun and [hyperfine](https://github.com/sharkdp/hyperfine) 2.

```sh
# At the repository root: the benchmark measures this checkout's build of Crust.
pnpm install && pnpm run build:pkgs

cd benchmarks
pnpm install
bun bench.mjs               # everything; writes results.md
bun bench.mjs size types    # only some of startup, size, types; prints them
```

`BENCH_ROUNDS=1` shortens the startup section to a fifth for a quick look.

`bun bench.mjs compare <base> <head>` measures Crust alone as two built checkouts of this repository have it, and prints the measurements as JSON; `bun ../scripts/perf-report.ts <file>` renders them as the report a pull request gets. It needs neither this workspace's install nor the other libraries.

## In CI

[Performance Report](../.github/workflows/perf-report.yml) compares a PR's merge commit with its base. The comment highlights regressions first, then improvements. Expand a section to see all measurements. Each measured PR in this repository gets one comment, updated even when nothing stands out. Forks get the report in the Actions summary only.

In a folded timing table, **IQR** is the width of the middle 50% of individual wall times (base / PR), not a confidence interval. **Rounds** counts the paired round medians that agree with the overall change. For example, `8/10` explains why an otherwise large change wasn't highlighted. Startup subtracts the same median runtime floor from both sides, so the spread is unchanged.

- **Bundle size:** at least 1% and 100 B. Entry points and [fixture apps](../scripts/package-size-fixtures/) are minified and gzipped. The small CLI measures the Node.js bin files. Larger workloads measure Node.js and Bun runtime packages separately: minified JavaScript in `bin/`, generated files outside `bin/`, and the sum of per-file gzip sizes for both. This excludes the npm manifest, build directory and user caches.
- **Type checking:** at least 1% for type instantiations. For check-time scaling (400 vs. 200 commands, or 200 vs. 100 scoped commands), only increases of at least 20% are highlighted. The scoped fixtures put ten commands in each group, install a policy per group, override Context defaults, and make typed `run()` calls at both ends of the tree.
- **Times:** at least 5% and 0.3 ms, with the same direction in every shuffled round. Runtime-package startup is overhead above an empty process. Binary, cache, session and build times are whole-process wall times, without floor subtraction. Only Crust runs here, not the other frameworks.
- **Peak RSS:** for Bun’s direct and deferred 100-command packages, the report shows the median of each launch’s peak resident memory in MiB, including the runtime. It uses the same launches as `deploy-project` and root help. These rows are informational: they do not count as regressions or improvements.

The **with app** fixtures count code shared with the application once. For completion, config, telemetry and skills, they add one Extension to the small executable CLI with `__CRUST_BUILT__` set. The `captureExecute`, `runInteractive` and `writeSkills` fixtures pair each helper with a minimal app. To estimate the cost of adding an Extension, subtract the `crustjs` CLI fixture from its **with app** row. The standalone rows measure imports in isolation; config and telemetry also omit the finished-build marker.

CI runs Hyperfine separately for each shuffled target so warnings identify the workload, command, checkout (or empty runtime) and round. Three warm-ups precede each batch of six timed launches, for ten rounds. No samples are discarded. Download `perf-samples-<attempt>` from the linked workflow run within 14 days, or set `BENCH_SAMPLES_OUT=./samples.json` with `compare`. The JSON records sample order, startup wall times and peak RSS, warning flags, cache and build durations, and the steps of each build pair and mixed session in execution order. Warning text stays in the log.

Both checkouts use the PR's [Crust workloads](#crust-workloads). A missing capability on the base leaves just that workload and runtime without a baseline. On older versions that only support command recipes, both 100-command variants use recipes on the base. The direct row then measures the cost of migrating to ordinary declarations, not a direct-to-direct comparison.

The OpenAPI type check uses the [same CLI](./workloads/openapi.ts) as the runtime benchmark, including `api preview` and the `execute()` call. It measures service composition, not the number of operations in the spec file. On older versions it adds `api.commands` to the root instead of calling `api.command(app)`.

The standalone `defineApi` size fixture measures the defaults of each version. For equivalent features across the change to opt-in raw commands, use the OpenAPI **runtime package** sizes: that app always includes preview.

**Bun cache** compares the plain default and `crust.codeCache: true` separately. Each sequence starts with a fresh cache and repeats one command three times without warm-up: `greet`, `deploy-project` on the deferred 100-command CLI, or OpenAPI `status`. The opt-in rows include the cost of writing the cache on the second launch, which the warm startup tables exclude. Both checkouts get the same settings. On a base that ignores `codeCache` for Bun, the opt-in baseline is also plain.

**Build time** compares the deferred 100-command package with and without validation on Node.js and on Bun, including a separate Bun build with `crust.codeCache: true`. Each round runs one clean `crust build --no-typecheck` per configuration per checkout, removing the previous stage before timing. `--no-validate` also skips snapshots and generated artifacts, so the difference is not the isolated cost of validation.

A time that misses the threshold is inconclusive, not proof of equal performance. Performance changes never fail CI. A failed build or measurement step does. For Core releases before the imported runners, the type fixtures make the same five typed calls to `app.run()` and one to `app.at()` on the base. The PR must support the current API. If a fixture compiles on the PR but not on the base, the report shows `n/a` for the base and the step can still pass.

- **The release pull request** gets the same report, compared with the last release.
- **A pull request that changes `benchmarks/`**, such as a Dependabot bump of a pinned library, builds, type-checks and verifies every cross-library fixture ([`benchmark-fixtures.yml`](../.github/workflows/benchmark-fixtures.yml)).
- **`results.md` is not written by CI.** Its numbers are comparable because they come from one machine; refresh it there with `bun bench.mjs` when Crust or a pinned version changes.

This directory is its own pnpm workspace, so the alternatives stay out of the repository's lockfile. Crust is linked from `../packages`.

## What is compared

Every command framework on npm with at least 500,000 weekly downloads on 2026-12-10 that can express the CLI below, at its `latest` version, pinned in `package.json`. A command framework routes subcommands and writes their help.

| Fixture     | Packages                        | Weekly downloads |
| ----------- | ------------------------------- | ---------------: |
| `commander` | `commander`                     |      825,836,389 |
| `yargs`     | `yargs`                         |      417,641,136 |
| `argparse`  | `argparse`                      |      403,923,479 |
| `cac`       | `cac`                           |       74,658,352 |
| `citty`     | `citty`                         |       50,251,642 |
| `brocli`    | `@drizzle-team/brocli`          |       40,474,658 |
| `oclif`     | `@oclif/core`                   |       18,468,421 |
| `sade`      | `sade`                          |       16,651,209 |
| `clipanion` | `clipanion`, `typanion`         |        7,512,065 |
| `stricli`   | `@stricli/core`                 |        1,929,882 |
| `optique`   | `@optique/core`, `@optique/run` |        1,478,311 |
| `cleye`     | `cleye`                         |          823,188 |
| `incur`     | `incur`                         |          760,118 |
| `gunshi`    | `gunshi`                        |          555,215 |
| `crust`     | `crustjs`                       |           11,187 |

Two more rows give the numbers a scale: `parseargs`, the same CLI with no framework (`node:util` `parseArgs` and a hand-written `switch` and help text), and in the startup tables the runtime starting an empty script.

Left out:

- Frameworks above the line that cannot express this CLI:
  - `@rushstack/ts-command-line` (9,586,602) has no positional arguments.
  - `args` (3,357,755) gives a subcommand no flags of its own: every command shares one set of options.
  - `commist` (4,444,418) routes commands and writes no help.
  - `nest-commander` (1,044,788) needs a NestJS application.
- Flag parsers that route no subcommands: `meow`, `minimist`, `mri`, `arg`, `yargs-parser`, `type-flag`, `command-line-args`.
- Frameworks under the line: `trpc-cli` (328,146), `cmd-ts` (315,699), `@effect/cli` (215,006).

To add a library, write `src/<id>.ts` and add it to `libraries` in `bench.mjs`.

## The CLI

`bench`, version `1.2.3`, with `--help` and `--version`:

| Command        | Inputs                                                                                    | Prints                                 |
| -------------- | ----------------------------------------------------------------------------------------- | -------------------------------------- |
| `greet <name>` | `-g, --greeting <text>` (default `Hello`), `-t, --times <n>` (default `1`), `-s, --shout` | `<greeting>, <name>!`, `<n>` times     |
| `add <a> <b>`  | two numbers                                                                               | their sum                              |
| `init [dir]`   | `dir` (default `.`), `--template <name>` (default `default`), `-f, --force`               | `init <dir> template=<t> force=<bool>` |

Each fixture is written the way its library's documentation writes a CLI, and all of them call the same `src/actions.ts`. Where a fixture does more than that:

- `crust` installs `help()` and `version()`, as the `create-crust` template does; the others have both built in.
- `gunshi` turns off the header it prints before a command's output.
- `oclif` uses the "explicit" command strategy that oclif documents for bundled CLIs, with its `package.json` settings passed in memory, so that it is one file like the others. A usual oclif CLI is not bundled and finds its command files through a manifest.
- A value the library hands over as a string where the CLI needs a number is converted with `Number()`.

Before timing, each artifact of the small CLI must exit `0` and print byte-identical output for eight invocations, and answer `--help`, `greet --help` and `--version`. A fixture that fails stops the run. This checks the same successful work, not equivalent rejection of invalid input. The bundles are checked from a copy in a temporary directory outside this workspace, so none of them can lean on its `package.json` or `node_modules`.

## What is measured

### Startup time

A CLI's cost is paid once per invocation, so this is the measurement that matters most. Hyperfine starts each command with no shell: 5 rounds of 3 warm-ups and 20 timed launches (100 timed launches in total). Each round runs every command in a new random order, so background load and CPU frequency changes fall on all libraries alike. Tables give the median, the 90th percentile, the median minus the runtime floor, and the highest peak resident memory. Every table starts from empty caches, which its own warm-up runs fill, so no table depends on another or on their order.

The small CLI is timed for both `greet` and `--help`:

| Table                      | Build                                                                                         |
| -------------------------- | --------------------------------------------------------------------------------------------- |
| Node.js, one bundled file  | `Bun.build`, `target: "node"`, minified                                                       |
| the same, compile cache on | the same file run with `NODE_COMPILE_CACHE`, after warm-up                                    |
| Bun, one bundled file      | `Bun.build`, `target: "bun"`, minified                                                        |
| Bun, Crust only            | Default `crust build`, `crust.codeCache: true`, `crust build --bytecode` and the empty script |
| Node.js, not bundled       | only the fixture is compiled; the library loads from `node_modules`                           |

Every bundle is built for production (`process.env.NODE_ENV` is `"production"`), and the measured runs do not inherit `NODE_ENV`, `NODE_OPTIONS`, `BUN_OPTIONS`, `BUN_INSPECT_PRELOAD`, `BUN_RUNTIME_TRANSPILER_CACHE_PATH`, `NODE_COMPILE_CACHE` or `NODE_DISABLE_COMPILE_CACHE` from the shell that starts the benchmark.

Crust has a row for each way it is built:

- **crust** is built exactly like the others. All bundles define `__CRUST_BUILT__`, which is how Crust's docs tell a CLI bundled without `crust build` to leave out its from-source definition checks; no other library reads it. The "not bundled" table cannot define it inside `node_modules`, so there Crust runs those checks on every start. Crust does not ship that way.
- **crust, built with `crust build`** uses the runtime package defaults, not the standalone binary. Node.js keeps a V8 code cache per bundle; a table's warm-up runs write it. The compile-cache table gives every other library the equivalent on Node.js. The default Bun package has no compile cache.
- **crust, built with `crust build` (`codeCache: true`)** opts into Bun's compile cache. The Crust-only startup table compares this build with the default and bytecode builds. The larger workloads also show the default and opt-in Bun packages separately.
- **crust, built with `crust build --bytecode`** ships bytecode beside the bundle. Only the Bun version that built it reads the bytecode. Neither opt-in build is ranked against the other libraries.

Each warm table trains the cache on the command it times. In real use, Node's shared cache holds code compiled on the second launch, which may have run a different command. See the fresh-cache sequences below.

### Bundle size

The Node.js bundle above, minified and gzipped: what the library adds to a CLI that ships as one file.

### Type-checking cost

`tsc --noEmit --extendedDiagnostics` on each fixture alone, with `skipLibCheck`. Instantiations and types are exact counts; times are the median of 10 runs and differ by little at this size.

## Crust workloads

Both the full run and `compare` verify these workloads outside the workspace. They are not ranked against other libraries.

- **Bun host binary:** `create-crust` defaults to Bun and a standalone binary. Build the small CLI with `crust build --target host`. Time `greet` directly and through the Node.js launcher using the staged packages in a local npm layout. These are complete process times, including the launcher where used, without an empty-script subtraction.
- **[100 commands](./workloads/large.ts):** Time the same `deploy-project` action and root help with all bodies declared directly and with `.defer()`. Both variants run in each shuffled round and share an empty-script baseline. In the raw samples, each variant has its own `mode`; the single shared floor is recorded under `deferred`. The deferred variant also exercises `deploy-project --help`, `completion bash`, `search rotate-key`, `schema deploy-project` and `--llms`.
- **[Generated OpenAPI commands](./workloads/openapi.ts):** A file spec with 100 operations in ten groups. Run a local `status` action and preview a generated request, verifying its method and URL.
- **[Authenticated API call](./workloads/active.ts):** Run `projects show web` under a scoped Extension, once with the organization from a config file and once with `--org demo`. A Context supplies credentials for a handwritten `call()` against a file spec with 100 operations and shared references. The injected transport checks the bearer token and returns the method and URL for verification. No network or real credentials.

### Bun cache

The default and opt-in packages run the same [three-launch sequences](#in-ci) as in CI. Times include the whole process. A fresh cache does not flush the OS file cache.

### Node.js cache

Each sample starts with a fresh cache, without warm-up. Measure `greet` on the first three launches (normally header, write, read). Compare the third launch with `greet` after two `--help` launches in a separate fresh cache. In the first cache, measure the second run of `add` after seeding 500 unrelated files to expose repeated writes or directory sweeps.

The mixed sessions each sum sequential launches sharing a fresh cache: search → schema → deploy → archive → deploy for the deferred large app, and status → preview projects → preview keys → status for OpenAPI. Directory setup, seeding and cleanup stay outside the timer. The OS file cache is not flushed.

## What this does not show

- **Cross-library scaling.** The comparison with other libraries uses three commands. Only Crust runs the larger workloads.
- **Features.** The libraries do different amounts for their bytes: validation, completions, typo hints, agent output. Nothing here weighs that.
- **Other binary targets.** The binary numbers cover startup on this host, not cross-compilation, size, downloads or installation.
- **Parsing throughput.** A CLI parses one command line per process; startup time already includes it.
- **Install footprint.** A Crust CLI ships bundled, so its users download the bundle, not `node_modules`.
- **Other machines.** Results come from one Linux x64 machine. Compare rows within a table.
