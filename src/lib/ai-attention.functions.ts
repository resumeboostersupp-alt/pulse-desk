import { createServerFn } from "@tanstack/react-start";
import type { AiAttention } from "@/lib/ai-attention.server";

export type { AiAttention } from "@/lib/ai-attention.server";

/** Hugging Face trending models and Epoch AI's newest notable models. Null when it could not be read. */
export const loadAiAttentionView = createServerFn({ method: "GET" }).handler(async (): Promise<AiAttention | null> => {
  try {
    const { loadAiAttention } = await import("@/lib/ai-attention.server");
    return await loadAiAttention();
  } catch {
    return null;
  }
});
