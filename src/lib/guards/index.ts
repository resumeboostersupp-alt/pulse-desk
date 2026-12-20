// The guard library (pipeline4): one set of checks at ingest for every collector step that writes stored data.
//   figures.ts   unit and range rules by figure kind (price, change, percent, share count, yield, volume, chance, dates)
//   jumps.ts     a new value against the stored previous one; splits that explain a step; short interest over a count
//   security.ts  common share or preferred, warrant, unit, right, note
//   run.ts       named guards over a batch, the domain rules past bad rows needed, counts by guard
//   guards.server.ts  turned-away rows into ingest_quarantine (the door's table) with "guard <name>: <why>"
// Call sites: research/pipeline4/audit.md section 1.
export * from "./figures.ts";
export * from "./jumps.ts";
export * from "./security.ts";
export * from "./run.ts";
