import { createServerFn } from "@tanstack/react-start";
import type { CardsView } from "@/lib/kpm157/store.server";

/** The cards of "What to bet on" from the last kept picture; null while the switch is off or when they cannot be read. */
export const loadBetCards = createServerFn({ method: "GET" }).handler(async (): Promise<CardsView | null> => {
  try {
    const [{ getSql }, { cardsView }] = await Promise.all([import("@/lib/db"), import("@/lib/kpm157/store.server")]);
    return await cardsView(await getSql());
  } catch {
    return null;
  }
});
