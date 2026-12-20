// learn5 stage b: one export per register entry, read from the run's results file (learn5-results.ts, copied from the
// Actions artifact unchanged), for the test ledger. No figure is typed here.
import { learn5Results } from "./learn5-results.ts";
import { learn5Robust } from "./learn5-robust-results.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const r = learn5Results as Record<string, any> | null;
export const learn5Refit: Record<string, any> | null = r?.refit ?? null;
export const learn5Promotion: Record<string, any> | null = r?.promotion ?? null;
export const learn5Recalibration: Record<string, any> | null = r?.recalibration ?? null;
export const learn5Formula: Record<string, any> | null = r?.formula ?? null;
export const learn5RobustCheck: Record<string, any> | null = (learn5Robust as Record<string, any> | null) ?? null;
