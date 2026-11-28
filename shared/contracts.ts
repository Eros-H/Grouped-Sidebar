import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const readProjectIconsRpc = defineRpc({
  name: "project-icons.read",
  input: z.object({
    projectIds: z.array(z.string().min(1)).max(200),
  }),
  output: z.object({
    icons: z.record(z.string(), z.string()),
  }),
});
