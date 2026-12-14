// What an RSI shows when the closes did not move at all over its window (no gains and no losses): 0/0, undefined by
// the formula. Owner default 2026-12-14 (dataaudit2 M10, dataaudit3 stage B): 50, neither overbought nor oversold,
// everywhere a display shows an RSI (the chart's Wilder RSI already did). The f1 feature (features/define.ts) keeps its
// registered definition. Reversible: change this one number.
export const RSI_FLAT = 50;
