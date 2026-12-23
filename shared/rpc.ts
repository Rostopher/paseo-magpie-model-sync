import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { syncResultSchema } from "./settings";

export const syncRpc = defineRpc({
  name: "magpie-model-sync.sync",
  input: z.object({ force: z.boolean().default(true) }),
  output: syncResultSchema,
});

export const statusRpc = defineRpc({
  name: "magpie-model-sync.status",
  input: z.object({}),
  output: syncResultSchema,
});
