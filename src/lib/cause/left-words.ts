// cause11: the one paragraph on a stock's page that answers "could one still have bought?". Pure. The one scoring of
// 2026-12-30-cause2-what-was-left: stocks chosen by how far up they stood at that minute, never by how the day ended.
// The past, described: no advice, and nothing here feeds a BUY.
/** Times a stock stood that far up, and the mean from a minute later to the close, before and after the cost of trading. A test holds these to research/cause/round11.json. */
export const LEFT = {
  "at the open, up 5 to 10%": { times: 9516, before: -0.00055, after: -0.00975 },
  "at the open, up 10 to 20%": { times: 2414, before: -0.00258, after: -0.01623 },
  "5 minutes after it, up 5 to 10%": { times: 997, before: -0.00424, after: -0.01082 },
  "15 minutes after it, up 5 to 10%": { times: 1234, before: -0.00084, after: -0.00592 },
  "60 minutes after it, up 5 to 10%": { times: 1914, before: -0.00051, after: -0.00399 },
} as const;
const pct = (x: number): string => `${Math.abs(100 * x).toFixed(1)}%`, many = (n: number): string => n.toLocaleString("en-US");
const A = LEFT["at the open, up 5 to 10%"], B = LEFT["at the open, up 10 to 20%"], H = LEFT["60 minutes after it, up 5 to 10%"];
export const leftWords = `Was there anything left to catch? Not on average. ${many(A.times)} times a stock stood 5 to 10% up at the open: from a minute later to the close it lost ${pct(A.before)} on average, and ${pct(A.after)} once the cost of trading is counted. At 10 to 20% up (${many(B.times)} times) it lost ${pct(B.before)} and ${pct(B.after)}. An hour after the open, 5 to 10% up (${many(H.times)} times), it lost ${pct(H.before)} and ${pct(H.after)}. Stocks up 20% or more were too few to judge.`;
