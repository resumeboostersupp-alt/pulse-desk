// card13: four made-up evenings with weather cards, for the pictures and the readers. No city, station, price or chance is real.
// Every card comes out of the site's own card maker.
import { chooseWx, wxLater } from "../../src/lib/card13/cards.ts";
import { madeWx, W0 } from "../../src/lib/card13/made-up.ts";
import { whyNoWx } from "../../src/lib/card13/words.ts";
import { cardOf } from "../../src/lib/kpm157/card.ts";
import { madeUp } from "../../src/lib/kpm157/made-up.ts";

export const NOW = W0 + 5 * 60_000;
const at = new Date(W0).toISOString(), wx = (x = {}) => chooseWx([madeWx(x)], [], W0, new Set()).cards[0];
const hockey = () => { const r = cardOf(madeUp({ id: "MADE-H" }, W0), W0); if (!r.card) throw new Error(JSON.stringify(r)); return r.card; };
const view = (cards, past, why) => ({ at, cards, past, why, when: null, soFar: { cards: 3, games: 2, over: 1 }, wxSoFar: { cards: 4, games: 4, over: 2 } });
const none = whyNoWx({ citiesWithChance: 7, checked: 40, none: { notCheap: 5 } }, false, true);
const later = (iso, q = null) => wxLater(wx(), Date.parse(iso), q, false, null);
export const DAYS = [
  { n: 1, view: view([], [], none) },
  { n: 2, view: view([wx()], [], none) },
  { n: 3, view: view([hockey(), wx()], [], none) },
  { n: 4, view: view([], [later("2030-01-10T04:55:00Z"), later("2030-01-11T06:01:00Z")], none) },
];
