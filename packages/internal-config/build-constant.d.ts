/**
 * `true` in every bundle `crust build` produces, which defines it; not declared from source, where
 * no environment can set it. Code that runs only from source or only during `crust build` tests
 * `typeof __CRUST_BUILT__ === "undefined"` in its own `if` or ternary, so the bundler drops it.
 */
// oxlint-disable-next-line eslint/no-underscore-dangle -- the dunder name keeps the global clear of any a CLI declares.
declare const __CRUST_BUILT__: true;
