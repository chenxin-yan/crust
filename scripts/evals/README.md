# Manual CLI evaluations

Give a person or an agent a task and a real Crust-built CLI. Score the answer separately from the commands used to find it. This internal tool does not start agents, need provider keys or send telemetry.

## Run one task

Use the repository toolchain on a POSIX host. The launcher measures pipes, not a TTY. **It is not a sandbox.** Use a disposable, isolated environment without secrets for untrusted agents. An agent with your filesystem access can inspect the fixture, bypass the launcher or change the log.

From the repository root, with workspace dependencies installed:

```sh
pnpm --filter @crustjs/cli build  # repeat after changing the framework or builder
pnpm evals prepare partial-results
```

1. Keep the returned `id`. Start a fresh session in `cwd` and give it only `instruction`. The participant runs `node ../launch.mts` with ordinary CLI arguments and writes `answer.json` in `cwd`. Do not supply this README, the repository or prior answers.
2. Wait for the session to end. If you saw a bypass or missed calls, run `touch ../incomplete` from `cwd` to exclude the run from comparisons.
3. From the repository root, with the same `TMPDIR`, run `pnpm evals score <id>`. Exit 0 means an exact answer and an observed run, 1 means wrong answer or incomplete capture, and 2 means a usage or run error. Scoring checks the current files, not a saved verdict.
4. After comparison, remove the private temporary run directory (the parent of `cwd`, named by `id`). It contains the disposable CLI, run metadata, journal and participant files.

## Compare runs

- `partial-results`: matching deployments span two pages. Default `text` guidance writes the continuation to stderr. `pnpm evals prepare partial-results structured` puts a `notice` with `nextCursor` in the `--json` result instead. This is a fixture-level alternative, not a framework diagnostic API.
- `no-results`: no matches or continuation. Check for unnecessary retries.
- `error-recovery`: the instruction starts with a misspelled flag. Check whether the participant recovers from the CLI error.

Use `pnpm evals compare <id> <other-id>` for two distinct observed runs of the same task. Hold the agent, tools, instructions and budget constant, vary one condition and repeat with fresh sessions. The artifact hash identifies the built CLI. The verifier checks only the exact unordered IDs, not a command sequence. A missing, invalid, duplicate or oversized answer (over 1 KiB) fails. An empty array can be correct.

The launcher records starts and finishes, including invalid commands, failed flags and crashes. If it cannot start the CLI, it records one failed attempt with exit code 127 and zero child output bytes. It forwards stdout, stderr and exit status, with a 15-second child timeout. It stores only a call ID, the snapshot-checked first word `list` or `null`, exit code or signal, byte counts and duration. It does not log argv, output, diagnostics or environment. `durationMs` totals child wall times, not agent time or token cost. A missing journal, a malformed row, a reused call ID, an unmatched start or finish, or a journal over 64 KiB makes capture incomplete. `observed` cannot prove that all calls went through the launcher.

## Scripted baseline, not an agent evaluation

[The focused checks](../test/evals.test.ts) replay these interactions, including wrong answers and failed calls. Run `pnpm -C scripts test --run test/evals.test.ts --maxWorkers=1`. The table records the successful endpoints before adding structured diagnostics (Linux x64, Node 26.15.1, Bun 1.4.5). Durations vary and are not performance budgets.

| Task            | Guidance   | Attempts | Failed | stdout bytes | stderr bytes | Correct |
| --------------- | ---------- | -------: | -----: | -----------: | -----------: | ------- |
| partial-results | text       |        2 |      0 |          175 |           46 | yes     |
| partial-results | structured |        2 |      0 |          264 |            0 | yes     |
| no-results      | text       |        1 |      0 |           13 |            0 | yes     |
| error-recovery  | text       |        2 |      1 |          112 |           58 | yes     |

To reproduce manually, pass these arguments to the launcher in fresh runs. Score after writing the answers shown:

- Both page variants: `list --project Cedar --json`, then repeat with `--cursor more`. Answer: `["d-73","d-18"]`.
- Empty control: `list --project Ash --json`. Answer: `[]`.
- Recovery: `list --projet Birch` (exit 2), then `list --project Birch --json`. Answer: `["d-29"]`.
