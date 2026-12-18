import type { StandardTyped } from "@crustjs/utils/schema";

import { declareResult } from "../parsing/schema.ts";

/** No JSON Schema: MCP must not require a string from `completion --output-dir`, which writes files. */
export const textOutput: StandardTyped<string | undefined> = /* @__PURE__ */ declareResult();
