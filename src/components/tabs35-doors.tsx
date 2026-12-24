// tabs35: thin doors to parts the desk draws on one tab or one view each (the free-sweep cards, Politics' groups, the
// Weather pick's tables), so their code is fetched when a view draws them, not in every page's first load. Each door
// has the part's own props (taken from its module's types, which add no code) and a same-place placeholder.
import { lazy, Suspense, type ComponentType } from "react";
import { Skeleton } from "@/components/ui/states";

// tabs42: `hold` is the placeholder's height when the part arrives much taller than 128 px (Politics' Big money card
// came in at 1,367 px on a phone over a 128 px placeholder: politics/money@phone moved 0.144, live check 51589205865).
function door<P extends object>(load: () => Promise<ComponentType<P>>, label: string, rows = 4, hold = "min-h-32"): ComponentType<P> {
  const Part = lazy(() => load().then((part) => ({ default: part })));
  function Door(props: P) {
    return (
      <Suspense fallback={<Skeleton rows={rows} label={`Loading ${label}`} className={hold} />}>
        <Part {...props} />
      </Suspense>
    );
  }
  return Door;
}

const sweep = () => import("@/components/free-sweep");
const sweep2 = () => import("@/components/free-sweep-2");
const SWEEP = "the free sweep";

export const CheapSweepCard = door(() => sweep().then((m) => m.CheapSweepCard), SWEEP);
export const CryptoSweepCard = door(() => sweep().then((m) => m.CryptoSweepCard), SWEEP);
export const EconomySweepCard = door(() => sweep().then((m) => m.EconomySweepCard), SWEEP);
export const FuturesSweepCard = door(() => sweep().then((m) => m.FuturesSweepCard), SWEEP);
export const FxSweepCard = door(() => sweep().then((m) => m.FxSweepCard), SWEEP);
export const NflSweepCard = door(() => sweep().then((m) => m.NflSweepCard), SWEEP);
export const OptionsSweepCard = door(() => sweep().then((m) => m.OptionsSweepCard), SWEEP);
// The card's own trade tape holds 72rem (phone) and 34rem while it reads; its title and intro are about 13rem more.
export const PoliticsSweepCard = door(() => sweep().then((m) => m.PoliticsSweepCard), SWEEP, 4, "min-h-[85rem] sm:min-h-[40rem]");
export const WeatherSweepCard = door(() => sweep().then((m) => m.WeatherSweepCard), SWEEP);

export const CryptoSweep2Card = door(() => sweep2().then((m) => m.CryptoSweep2Card), SWEEP);
export const EconomySweep2Card = door(() => sweep2().then((m) => m.EconomySweep2Card), SWEEP);
export const FuturesSweep2Card = door(() => sweep2().then((m) => m.FuturesSweep2Card), SWEEP);
export const FxSweep2Card = door(() => sweep2().then((m) => m.FxSweep2Card), SWEEP);
export const LiveSweep2Card = door(() => sweep2().then((m) => m.LiveSweep2Card), SWEEP);
export const MacroSweep2Card = door(() => sweep2().then((m) => m.MacroSweep2Card), SWEEP);
export const NflSweep2Card = door(() => sweep2().then((m) => m.NflSweep2Card), SWEEP);
export const OptionsSweep2Card = door(() => sweep2().then((m) => m.OptionsSweep2Card), SWEEP);
export const PoliticsSweep2Card = door(() => sweep2().then((m) => m.PoliticsSweep2Card), SWEEP);
export const StocksSweep2Card = door(() => sweep2().then((m) => m.StocksSweep2Card), SWEEP);
export const TodaySweep2Card = door(() => sweep2().then((m) => m.TodaySweep2Card), SWEEP);
export const TrialsSweep2Card = door(() => sweep2().then((m) => m.TrialsSweep2Card), SWEEP);
export const WeatherSweep2Card = door(() => sweep2().then((m) => m.WeatherSweep2Card), SWEEP);

export const PoliticsGroups = door(() => import("@/components/politics-groups").then((m) => m.PoliticsGroups), "the question groups", 6);
export const WeatherPickTables = door(() => import("@/components/weather-pick-tables").then((m) => m.WeatherPickTables), "the pick tables", 6);
