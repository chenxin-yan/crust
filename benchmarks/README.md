# Benchmarks

[Results](./results.md) for [command scaling](#command-scaling) and a three-command CLI implemented with Crust, 13 alternatives and no framework. [Crust workloads](#crust-workloads) separately measure larger apps, cache use and binary distribution.

## Reading the results

- **Compare frameworks** using the plain `crust` row and the same runtime, command and bundling mode. The median is the whole launch; “over floor” subtracts an empty script, not the time of the hand-written CLI. The p90 is the time by which 90% of launches finished.
- **Bundle size** is the size of the single minified JavaScript file, including the CLI and its actions (1 kB = 1,000 bytes). The scaling details and `greet` tables show it once per plain bundle. It excludes the runtime, launchers and caches.
- **Peak memory** is the highest resident set size (RSS) across timed launches, including the runtime (1 MB = 1,000,000 bytes). It is not memory added by the framework alone.
- **Compare distribution choices** using the `crust build` rows. Node.js packages use a warm V8 cache by default. Bun packages do not. The Crust-only tables show Bun’s opt-in cache and bytecode, and the first three launches show the cost of writing a cache.

The landing page reads [results.md](./results.md) at build time. **Scaling** plots the separate declarations tables for Crust with `.defer()`, Commander, yargs, CAC, oclif and Clipanion. **Startup & size** compares `greet` times and minified bundle sizes for the same six frameworks, with `parseArgs` as an unranked reference. The `--help` timings stay in the full report. The full report also includes Citty and Crust without `.defer()`. These are different workloads: don’t splice the three-command result from one into the other. [The PR report](#in-ci) separately tracks changes to Crust’s package sizes and type-checking cost.

## Run

Needs Node.js, Bun and [hyperfine](https://github.com/sharkdp/hyperfine) 2.

```sh
# At the repository root: the benchmark measures this checkout's build of Crust.
pnpm install && pnpm run build:pkgs

cd benchmarks
pnpm install
pnpm exec tsc --noEmit
bun bench.mjs    # writes results.md; the next docs build picks up the new chart data
```

Setting `BENCH_ROUNDS` or `BENCH_RUNS` prints the report instead of replacing the published measurements. For a quick check, run `BENCH_ROUNDS=1 BENCH_RUNS=3 bun bench.mjs`.

`bun bench.mjs compare <base> <head>` measures Crust alone as two built checkouts of this repository have it, and prints the measurements as JSON; `bun ../scripts/perf-report.ts <file>` renders them as the report a pull request gets. It needs neither this workspace's install nor the other libraries.

## In CI

[Performance Report](../.github/workflows/perf-report.yml) compares a PR's merge commit with its base. The summary counts measurements, not independent causes: one change can affect several bundles. When bundle size crosses a threshold, compare the minimal CLI and the built Node.js CLI with the full `crustjs` entry. For more than three changes in an area, the summary shows the largest relative change in each direction. Expand the flagged rows or the full report for the rest. Times marked “overhead” exclude the runtime floor; “wall time” includes the whole process. Round agreement describes one run, not a confirmation on another runner. Each measured PR in this repository gets one comment, updated even when nothing stands out. Forks get the report in the Actions summary only.

In a timing table, **IQR** is the width of the middle 50% of individual wall times (base / PR), not a confidence interval. **Rounds** counts the paired round medians that agree with the overall change. For example, `8/10` explains why an otherwise large change wasn't highlighted. Startup subtracts the same median runtime floor from both sides, so the spread is unchanged.

- **Bundle size:** at least 1% and 100 B. Entry points and [fixture apps](../scripts/package-size-fixtures/) are minified and gzipped. The small CLI measures the Node.js bin files. Larger workloads measure Node.js and Bun runtime packages separately: minified JavaScript in `bin/`, generated files outside `bin/`, and the sum of per-file gzip sizes for both. This excludes the npm manifest, build directory and user caches.
- **Type checking:** at least 1% for type instantiations. For check-time scaling (400 vs. 200 commands, or 200 vs. 100 scoped commands), only increases of at least 20% are highlighted. The scoped fixtures put ten commands in each group, install a policy per group, override Context defaults, and make typed `run()` calls at both ends of the tree.
- **Times:** at least 5% and 0.3 ms, with the same direction in every shuffled round. Runtime-package startup is overhead above an empty process. Binary, cache, session and build times are whole-process wall times, without floor subtraction. Only Crust runs here, not the other frameworks.
- **Peak RSS:** for Bun’s direct and deferred 100-command packages, the report shows the median of each launch’s peak resident memory in MiB, including the runtime. It uses the same launches as `deploy-project` and root help. These rows are informational: they do not count as regressions or improvements.

**Shipped CLIs** compare default Node.js and Bun packages without adding timed launches. Each checkout scaffolds its own `create-crust` starter with installation and Git disabled. The starter uses the runtime’s default package manager, not the one launching the benchmark. Both checkouts also build the same [minimal, JSON, typed error, diagnostic and next steps programs](./workloads/shipped/). Before counting bytes, the harness runs each package outside the workspace and checks stdout, stderr and exit status. Compare like configurations: the starter includes help and version, and the error and diagnostic examples include JSON. A missing feature on the base is not a zero-byte baseline.

For just these builds, from the repository root after `pnpm build:pkgs` in both checkouts:

```sh
report=$(mktemp)
bun benchmarks/bench.mjs shipped ../base . > "$report"
bun scripts/perf-report.ts "$report"
```

The **with app** fixtures count code shared with the application once. For completion, config, telemetry and skills, they add one Extension to the small executable CLI with `__CRUST_BUILT__` set. The `captureExecute`, `runInteractive` and `writeSkills` fixtures pair each helper with a minimal app. To estimate the cost of adding an Extension, subtract the `crustjs` CLI fixture from its **with app** row. The standalone rows measure imports in isolation; config and telemetry also omit the finished-build marker.

CI runs Hyperfine separately for each shuffled target so warnings identify the workload, command, checkout (or empty runtime) and round. Three warm-ups precede each batch of six timed launches, for ten rounds. No samples are discarded. Download `perf-samples-<attempt>` from the linked workflow run within 14 days, or set `BENCH_SAMPLES_OUT=./samples.json` with `compare`. The JSON records sample order, startup wall times and peak RSS, warning flags, cache and build durations, and the steps of each build pair and mixed session in execution order. Warning text stays in the log.

Except for the starter, both checkouts use the PR's [Crust workloads](#crust-workloads). A missing capability on the base leaves just that workload and runtime without a baseline. On older versions that only support command recipes, both 100-command variants use recipes on the base. The direct row then measures the cost of migrating to ordinary declarations, not a direct-to-direct comparison.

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

This is a selection, not a ranking of every eligible framework.

Sade met the adoption criteria and had the fastest plain bundled `greet` median on both runtimes in our December 29, 2026 run. We removed it before the December 30 run.

The original selection used a cutoff of 500,000 weekly npm downloads on 2026-12-10. Each alternative must support [the three commands](#the-cli), command-specific flags and generated help. Crust is the subject, not an alternative selected by popularity. Versions are pinned in [package.json](./package.json); the Crust row measures the checkout, not the npm release.

These are **package counts, not users**. Weekly downloads are [npm downloads](https://github.com/npm/registry/blob/main/docs/download-counts.md) from December 1–28, 2026 UTC divided by four, rounded to the nearest download. Dependents are the `dependents` field of the exact package in [npm registry search](https://registry.npmjs.org/-/v1/search?text=commander&size=5) on December 29. For pairs, both counts refer to the first package only. Downloads include indirect installs; dependents miss private projects and bundled tools. Selected examples link to code using the library, not necessarily the version tested.

| Fixture     | Packages                        | Downloads/week | Dependents | Example                                                                                                                    |
| ----------- | ------------------------------- | -------------: | ---------: | -------------------------------------------------------------------------------------------------------------------------- |
| `commander` | `commander`                     |    820,603,944 |    154,812 | [Next.js](https://github.com/vercel/next.js/blob/3126158680f6f2f5b5e8f12a2da3c1adb73c6db4/packages/next/src/bin/next.ts)   |
| `yargs`     | `yargs`                         |    408,939,920 |     42,628 | [Jest](https://github.com/jestjs/jest/blob/2642e549dda7777febe0b733526fecbf50b38574/packages/jest-cli/src/run.ts)          |
| `argparse`  | `argparse`                      |    398,688,165 |      3,866 | —                                                                                                                          |
| `cac`       | `cac`                           |     73,666,497 |      3,870 | [Vite](https://github.com/vitejs/vite/blob/744c1c3c6a98234674b51a081467c4c17e16337f/packages/vite/src/node/cli.ts)         |
| `citty`     | `citty`                         |     49,630,700 |      2,391 | [Nuxt CLI](https://github.com/nuxt/cli/blob/ff175b2973a4c77f02ceb6278a978a59c2aad128/packages/nuxi/src/main.ts)            |
| `brocli`    | `@drizzle-team/brocli`          |     41,882,495 |         64 | —                                                                                                                          |
| `oclif`     | `@oclif/core`                   |     17,520,464 |      3,799 | [Salesforce CLI](https://github.com/salesforcecli/cli/blob/a8a904f36522516a73b440c034cd1f1aaa61b8ba/src/cli.ts)            |
| `clipanion` | `clipanion`, `typanion`         |      6,746,133 |        536 | [Yarn](https://github.com/yarnpkg/berry/blob/195744d1cae6ff97a12374f0d8c1694f6b7ef8a5/packages/yarnpkg-cli/sources/lib.ts) |
| `stricli`   | `@stricli/core`                 |      2,007,032 |        242 | —                                                                                                                          |
| `optique`   | `@optique/core`, `@optique/run` |      1,326,921 |         93 | —                                                                                                                          |
| `cleye`     | `cleye`                         |        788,750 |        250 | —                                                                                                                          |
| `incur`     | `incur`                         |        734,302 |        161 | —                                                                                                                          |
| `gunshi`    | `gunshi`                        |        570,337 |        118 | —                                                                                                                          |
| `crust`     | `crustjs`                       |          1,577 |          2 | —                                                                                                                          |

Two references are not competing frameworks. [The no-framework CLI](./src/parseargs.ts) uses `parseArgs` from `node:util` on both Node.js and Bun. It calls the same actions but supplies its own routing, number conversions, required-argument checks and help text. For root `--help` it prints a string without calling `parseArgs`. The **runtime floor** is the same runtime starting an empty script.

Excluded in the original December 10 selection (weekly downloads at that time):

- Frameworks above the line that cannot express this CLI:
  - `@rushstack/ts-command-line` (9,586,602) has no positional arguments.
  - `args` (3,357,755) gives a subcommand no flags of its own: every command shares one set of options.
  - `commist` (4,444,418) routes commands and writes no help.
  - `nest-commander` (1,044,788) needs a NestJS application.
- Flag parsers that route no subcommands: `meow`, `minimist`, `mri`, `arg`, `yargs-parser`, `type-flag`, `command-line-args`.
- Frameworks under the line: `trpc-cli` (328,146), `cmd-ts` (315,699), `@effect/cli` (215,006).

To add a library, write `src/<id>.ts` and add it to `allLibraries()` in `bench.mjs`.

## Command scaling

Each [scaling fixture](./workloads/scaling/) registers 3, 10, 25, 50, 100, 250, 500 or 1,000 sibling commands. Each has a name argument and the same three flags as `greet`. We time the last command, for example `bench task-500 World -g Hi --times 2 --shout`. It prints the task name and the same greeting in every implementation. Before timing we check the first, middle and last commands, every name in root help and all three flags in command help.

- **Separate declarations** repeat the command definition in the source. The bundle grows with the number of definitions.
- **Registration loop** reuses one definition in a loop over the same names. It measures growth with much less extra source.

Both layouts use one minified file per runtime, without launchers, bytecode or opt-in caches. Crust's `.defer()` delays configuring each command body. Citty’s lazy variant uses a function that returns a definition. Neither splits the bundle. The tables show absolute median times, not time per command. Expand each table’s details for p90, peak process memory and minified JavaScript size. Compare command counts within one layout and runtime. These flat CLIs don't measure deep routing or the cost of importing different dependencies for each command.

## The CLI

`bench`, version `1.2.3`, with `--help` and `--version`:

| Command        | Inputs                                                                                    | Prints                                 |
| -------------- | ----------------------------------------------------------------------------------------- | -------------------------------------- |
| `greet <name>` | `-g, --greeting <text>` (default `Hello`), `-t, --times <n>` (default `1`), `-s, --shout` | `<greeting>, <name>!`, `<n>` times     |
| `add <a> <b>`  | two numbers                                                                               | their sum                              |
| `init [dir]`   | `dir` (default `.`), `--template <name>` (default `default`), `-f, --force`               | `init <dir> template=<t> force=<bool>` |

Each fixture is written the way its library's documentation writes a CLI, and all of them call the same `src/actions.ts`. Where a fixture does more than that:

- `crust` installs `help()` and `version()`, as the `create-crust` template does. `clipanion` registers its built-in help and version commands. Its pinned `4.0.0-rc.4` is a release candidate, not a stable version.
- `argparse` parses subcommands and generates help. The [fixture](./src/argparse.ts) supplies its own `switch` to call the actions, so treat it as a parser reference.
- `gunshi` turns off the header it prints before a command's output.
- `oclif` uses the "explicit" command strategy that oclif documents for bundled CLIs, with its `package.json` settings passed in memory, so that it is one file like the others. A usual oclif CLI is not bundled and finds its command files through a manifest.
- A value the library hands over as a string where the CLI needs a number is converted with `Number()`.

Before timing, each artifact of the small CLI must exit `0` and print byte-identical output for eight invocations, and answer `--help`, `greet --help` and `--version`. A fixture that fails stops the run. This checks the same successful work, not equivalent rejection of invalid input. The bundles are checked from a copy in a temporary directory outside this workspace, so none of them can lean on its `package.json` or `node_modules`.

## What is measured

### Startup time

A CLI's cost is paid once per invocation, so this is the measurement that matters most. Hyperfine starts each command with no shell: 5 rounds of 3 warm-ups and 20 timed launches (100 timed launches in total). Each round runs every command in a new random order, so background load and CPU frequency changes fall on all libraries alike. Tables give the median, the 90th percentile, the median minus the runtime floor, and the highest peak resident memory. Every table starts from empty caches, which its own warm-up runs fill, so no table depends on another or on their order.

The small CLI is timed for both `greet` and `--help`. Hyperfine discards output, so these times do not include rendering in a terminal. Small differences between medians can be noise.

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
- **crust, built with `crust build`** uses the runtime package defaults, not the standalone binary. Node.js keeps a V8 code cache per bundle; a table's warm-up runs write it. In the compile-cache table, compare the plain bundles to see the effect of `NODE_COMPILE_CACHE`. At exit, the `crust build` launcher can also cache functions compiled during execution. Node’s module cache does not capture those functions. The default Bun package has no compile cache.
- **crust, built with `crust build` (`codeCache: true`)** opts into Bun's compile cache. The Crust-only startup table compares this build with the default and bytecode builds. The larger workloads also show the default and opt-in Bun packages separately.
- **crust, built with `crust build --bytecode`** ships bytecode beside the bundle. Only the Bun version that built it reads the bytecode. Neither opt-in build is ranked against the other libraries.

Each warm table trains the cache on the command it times. In real use, Node's shared cache holds code compiled on the second launch, which may have run a different command. See the fresh-cache sequences below.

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

- **Features.** The fixtures differ in validation, completions, typo hints and agent output. The measurements don’t rate those features.
- **Other binary targets.** The binary numbers cover startup on this host, not cross-compilation, size, downloads or installation.
- **Parsing throughput.** A CLI parses one command line per process; startup time already includes it.
- **Install footprint.** A Crust CLI ships bundled, so its users download the bundle, not `node_modules`.
- **Other machines.** Results come from one Linux x64 machine. Compare rows within a table.
