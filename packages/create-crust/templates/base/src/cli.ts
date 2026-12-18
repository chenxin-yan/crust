#!/usr/bin/env node
import { execute } from "crustjs";

import { app } from "./app.ts";

await execute(app);
