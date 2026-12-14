import { createServerFn } from "@tanstack/react-start";
import type { MoodBoard } from "@/lib/sentiment4/bets.server";

/** The Bets coverage-mood view (sentiment4 b): reads bet_mood and bets only; never asks an exchange or a news source. */
export const loadMoodBoard = createServerFn({ method: "POST" }).handler(async (): Promise<MoodBoard | { failed: string }> => {
  try {
    const { getSql } = await import("@/lib/db");
    const { moodBoard } = await import("@/lib/sentiment4/bets.server");
    return await moodBoard(await getSql());
  } catch {
    return { failed: "The coverage moods could not be read just now." };
  }
});
