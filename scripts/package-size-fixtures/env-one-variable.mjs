import { defineEnv } from "crustjs/env";

export const env = defineEnv("env", { ACME_REGION: { type: "string" } });
