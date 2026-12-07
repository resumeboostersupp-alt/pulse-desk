// Shapes of src/lib/explosive-lifecycle-results.ts (register 2026-12-07-explosive-lifecycle-history).
export type LifeArm = {
  precisionAt10: number | null;
  precisionAt20: number | null;
  recallAt20: number | null;
  fprAt20: number | null;
  prAuc: number | null;
  calibration: Array<{ n: number; meanP: number | null; rate: number | null }>;
  top10NetMean: number | null;
  top10WorstDrawdown: number | null;
  months: number;
};
export type LifecycleResults = {
  registerId: string;
  status: "descriptive record";
  generatedAt: string;
  entrySha256: string;
  rows: number;
  stages: Array<{ size: "large" | "small"; stage: number; n: number; horizons: Array<{ h: number; up: number | null; down: number | null }>; medianMae30: number | null; targets: Record<string, number | null> }>;
  lead: { starts: number; ledShare: number | null; medianLead: number | null; p75Lead: number | null; stage23Share: number | null; stage23FollowedShare: number | null; anyFollowedShare: number | null };
  metrics: Array<{ target: string; rows: number; dates: number; base: number | null; v1: LifeArm; v2: LifeArm }>;
  caveats: string[];
};
