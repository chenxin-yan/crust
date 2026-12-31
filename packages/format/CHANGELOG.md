# @crustjs/format

## 0.1.2

### Patch Changes

- [#1092](https://github.com/chenxin-yan/crust/pull/1092) [`7b1657b`](https://github.com/chenxin-yan/crust/commit/7b1657bbd542065aba775664dcf38cce2caaed54) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Shrink the character width table that Node.js bundles carry for help, tables and text layout by about 1.2 kB (0.6 kB gzipped). Measured widths are unchanged.

## 0.1.1

### Patch Changes

- [#1063](https://github.com/chenxin-yan/crust/pull/1063) [`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tighten the bundled authoring skills. They explain when to choose each API, why it fits, and how to check the result, including unattended runs and failure cases.

## 0.1.0

### Minor Changes

- [#947](https://github.com/chenxin-yan/crust/pull/947) [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add the standalone `@crustjs/format` package for visible width, padding, ANSI-aware wrapping and truncation, and typed tables with multiline headers and cells. All seven helpers return strings or a width without writing to a terminal.

### Patch Changes

- [#951](https://github.com/chenxin-yan/crust/pull/951) [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Ship authoring skills and their references with the packages they teach. Run `npx skills sync --dry-run` to preview the skills from installed dependencies, then `npx skills sync` to link them into a project. No install hook or runtime dependency is required.
