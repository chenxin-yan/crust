/**
 * `true` in every bundle `crust build` produces, which defines it; not declared from source, where
 * no environment can set it. Code that runs only from source or only during `crust build` tests
 * `typeof __CRUST_BUILT__ === "undefined"` in its own `if` or ternary, so the bundler drops it.
 */
// oxlint-disable-next-line eslint/no-underscore-dangle -- the dunder name keeps the global clear of any a CLI declares.
declare const __CRUST_BUILT__: true;

/** Name of a validated runtime package bin, in its snapshot and bundle. Absent in standalone binaries. */
// oxlint-disable-next-line eslint/no-underscore-dangle -- reserved by crust build, like __CRUST_BUILT__.
declare const __CRUST_ENTRY__: string;
