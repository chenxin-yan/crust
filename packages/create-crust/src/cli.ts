#!/usr/bin/env node

import { execute } from "crustjs";

import { app } from "./index.ts";

await execute(app);
