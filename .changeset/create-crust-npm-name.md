---
"create-crust": minor
---

**Breaking:** `create-crust` refuses a project directory whose name npm refuses for a new package, such as `MyCLI` or `http`, before it asks anything or writes a file, and suggests a name to use instead. The directory name becomes the package name, and the project's first `crust build` used to fail on it. This applies to the directory argument, the prompt, and `.`: pass a directory whose name npm accepts, such as `my-cli`, or rename the folder before running `create-crust .` in it.
