// kpm192 (register 2027-01-01-kpm192-rule-check-labels and -lockin-rule-silent-points): what two rules for the same question say on the
// points that decide who is paid, told by kind and never by the name of a prize or a person: a shared prize or place, someone
// replaced or only acting, what counts as holding an office, what happens when nothing is known by a last day, a called-off event.
//
// "pays": both rules speak and say something else. "open": one or both are silent, or say it in words this reading cannot set side by
// side, or add a condition the other does not have. Either way the two are not shown to be one bet. Nothing here says "the same":
// an empty answer means only that every point we know to matter is said alike. Pure: no store, no clock, no price.

import { pairParts, sentencesOf, type PairDiff, type PairSide } from "./bet-terms.ts";

export type PointName = "shared" | "replaced" | "office" | "lastday" | "calledoff" | "extra";
export type PointDiff = { kind: "pays" | "open"; point: PointName; words: string };
export type PointSide = { /** the words we hold of the rule */ text: string; /** only the start of it */ cut?: boolean; event?: string; outcome?: string };

const NAMES: Record<PointName, string> = {
  shared: "a shared or tied win", replaced: "someone who is replaced, or only acting", office: "what counts as getting the post",
  lastday: "what happens if nothing is known by a last day", calledoff: "an event called off or moved", extra: "a condition only one of them names",
};

const flat = (s: string) => s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\\"/g, '"').replace(/\s+/g, " ").trim();
const SHORT = /(?:\b(?:[A-Z]|St|Mr|Mrs|Ms|Dr|Rep|Sen|Gov|No|vs|Jr|Sr|Inc|Co|Corp|[ap]\.m|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec))$/;
/** Sentences, a semicolon ending one too: rule writers put the other case after it. */
function parts(text: string): string[] {
  const t = flat(text), out: string[] = [];
  let from = 0;
  for (const m of t.matchAll(/[.!?;]["')]?(?=\s|$)/g)) {
    const at = m.index ?? 0;
    if (t[at] === "." && SHORT.test(t.slice(from, at))) continue;
    out.push(t.slice(from, at + m[0].length).trim());
    from = at + m[0].length;
  }
  const rest = t.slice(from).trim();
  return [...out, ...(rest ? [rest] : [])].filter(Boolean);
}

// ------------------------------------------------------------------ what kind of question it is

const POST = /\b(?:president\w*|prime minister|mayor\w*|governor|senat\w+|speaker|secretary|minister|chancellor|director of|directorship|(?:fbi|cia|nsa) director|chair(?:man|woman|person)?|ceo|chief executive|(?:head )?coach|manager|running mate|ballot|candidates?|nominees?|nominations?|nominated|pope|ambassador|attorney general|justice|party leader|leader(?:ship)? of|next leader|leadership|elections?|head of (?:state|government))\b/i;
const PRIZE = /\b(?:awards?|prizes?|trophy|medals?|oscars?|grammys?|emmys?|baftas?|golden globes?|laureates?|mvp|rookie|(?:player|person|song|album|game|coach|manager|ceo|book|word|team|company) of the (?:year|month|week|season)|eurovision|song contest|festival|chart|number one|#1|top|highest|most|largest|ranked|ranks?|ranking|richest|scorer|champions?|championship|tournament|cup|league|open|race|finals?|best)\b/i;
const GAME = /\bvs?\.?\s/i;
type Kind = "game" | "post" | "prize" | "event";
function kindOf(k: PointSide, p: PointSide): Kind {
  const title = `${k.event ?? ""} ${p.event ?? ""}`, all = `${title} ${parts(k.text)[0] ?? ""} ${parts(p.text)[0] ?? ""}`;
  if (GAME.test(title)) return "game";
  // "Manager of the year" is a prize, "next manager" a post.
  const t = title.trim() ? title : all;
  if (/\bof the (?:year|month|week|season)\b|\b(?:award|prize|trophy|oscars?|best)\b/i.test(t)) return "prize";
  if (POST.test(t)) return "post";
  if (PRIZE.test(t) || /\b(?:wins?|winner|places first|finishes)\b/i.test(all)) return "prize";
  return POST.test(all) ? "post" : "event";
}

// ------------------------------------------------------------------ one rule on one point

const NO = /\b(?:not|no|never|none|nobody|neither|nor|without|cannot|insufficient|irrelevant|immaterial|ignored?|disregard\w*|exclud\w*|skipped|regardless|nothing|fall short)\b|n't\b/i;
/** What a sentence does with the bet it speaks of. "Other" wins for no named outcome, so it is a No. */
function result(s: string): "yes" | "no" | "half" | "fair" | "open" | null {
  if (/50\s*[-/–]\s*50|\b(?:split|divided) (?:evenly|equally)|\$1 divided|in proportion|pro-?rata|\b50 cents\b/i.test(s)) return "half";
  if (/\bfair (?:market )?(?:price|value)|last (?:traded|fair)/i.test(s)) return "fair";
  if (/\b(?:remains?|stays?|kept?|keeps?) (?:the )?(?:market )?open\b|\bextended\b|\bwill not cause this market to resolve\b|\bdate changes do not matter\b/i.test(s)) return "open";
  if (/(?:resolv\w*|settle\w*|then|be|:|,)\s*(?:(?:all|every|each|the)\s+(?:\w+\s+){0,3})?(?:to\s+)?["']?(?:no|other)\b(?! (?:person|one|later|candidate|film|player))|\bmeans no\b|["'](?:no|other)\b|\bresolves? no\b|\bhas no winner\b/i.test(s)) return "no";
  if (/(?:resolv\w*|settle\w*|be|:|,)\s+(?:\w+\s+){0,3}(?:to\s+)?["']?yes\b|\ba ["']yes["']/i.test(s)) return "yes";
  return null;
}

const SHARE = /\b(?:ties?|tied|share[sd]?|sharing|split|joint(?:ly)?|dead heats?|ex aequo|alongside|alone|solely|sole|solo|co-?(?:winners?|champions?|laureates?|recipients?|mvps?|ceos?|leaders?)|(?:multiple|several|both|joint) (?:\w+ )?(?:winners?|recipients?|laureates?|people|players|films?|songs?|authors?|teams?|artists?|persons?)|(?:more than one|two or (?:more|three)|two|three) (?:\w+ )?(?:winners?|recipients?|laureates?|people|players|films?|songs?|authors?|artists?|persons?|individuals?|acts?|countries|candidates|books|pictures|prizes|organi[sz]ations)|in conjunction with|level (?:on|voting)|finish level|same number|identical totals|another (?:\w+ )?(?:is|was|are) (?:also )?(?:\w+ )?(?:winner|given|announced)|second \w+ is also|goes to a group|each (?:tied|winner|laureate|recipient))\b/i;
const NOT_SHARE = /\b(?:market|dollar|gaming|token|vote) share\b|\bshare of\b|\btie-?break\w* (?:are|is) part\b|\bon tie-?breaks\b|\bnews(?:paper)? share\b/i;
type Shared = "everyone" | "nobody" | "one" | "a part" | "only with someone not listed" | "said, not read";
function sharedIn(list: readonly string[]): { says: Shared; at: string } | null {
  const got: Array<{ says: Shared; at: string }> = [];
  for (const s of list) {
    if (/\b(?:officially )?(?:declared|named|announced as|is) (?:a|one of the) (?:co-)?(?:recipients?|winners?|laureates?)\b/i.test(s) && !SHARE.test(s)) { got.push({ says: "everyone", at: s }); continue; }
    if (!SHARE.test(s) || NOT_SHARE.test(s)) continue;
    const r = result(s);
    const says: Shared =
      r === "half" ? "a part"
      : /\b(?:not|isn't|is not) (?:also )?listed\b/i.test(s) && /\b(?:alone|conjunction|together|joint\w*|with)\b/i.test(s) ? "only with someone not listed"
      : /\bonly (?:a|the) (?:sole|solo|single|outright)\b|\bevery named \w+ to no\b/i.test(s) ? "nobody"
      : /\b(?:alphabetical\w*|tie-?break\w*|countback|broken by|ties? (?:is|are|will be) broken|listed (?:first|on top)|first-place votes|single winner|whichever|(?:more|larger|fewer|greater|higher|earlier|first) (?:\w+ ){0,3}(?:wins|assists|votes|minutes|number)|released (?:earlier|first)|in fav(?:o|ou)r of|will be chosen|will pick|one listed)\b/i.test(s) && !/\b(?:no|nor|neither|without|regardless of) [^.;]{0,40}(?:tie-?break|assists|used)/i.test(s) ? "one"
      : /\b(?:each|all|every(?: one)?|both|either|any)\b.{0,90}(?:\byes\b|\bwin(?:s|ners?)?\b|\bwon\b|\bcount|\bqualif|\bpaid\b|\bhono)|\bto "?yes"? for (?:every|each|all|any)\b|\bsufficient\b|\bneed only be one\b|\bis no bar\b|\bnot disqualif|\b(?:does|do|did) not (?:prevent|stand in the way|matter|bar)\b|\bwhether alone\b|\bsolely or\b|\balone or (?:jointly|together|with)\b|\bincluding (?:ex aequo|jointly|as a co-)|\bis a win for\b|\b(?:does|do|still) counts?\b|\bjoint \w+ will each\b/i.test(s) && r !== "no" ? "everyone"
      : r === "no" ? "nobody"
      : r === "yes" ? "everyone"
      : "said, not read";
    got.push({ says, at: s });
  }
  const read = got.filter((g) => g.says !== "said, not read");
  if (!got.length) return null;
  const kinds = new Set(read.map((g) => g.says));
  // Two cases told two ways ("a tie is broken by ..., two winners go to Other"): what is kept is the one that pays the fewest, and never as a match.
  if (kinds.size !== 1) return { says: "said, not read", at: (read[0] ?? got[0]).at };
  return read[0];
}

const ACTING = /\b(?:acting|interim|caretakers?|temporar\w+|stand-?ins?|pro tempore|fills? in|filling in|deput(?:y|ies)|in the meantime|permanent|non-interim)\b/i;
type Acting = "counts" | "does not count";
function actingIn(list: readonly string[]): { says: Acting; at: string } | null {
  for (const s of list) {
    if (!ACTING.test(s)) continue;
    if (/\b(?:including|includes?) (?:an? )?(?:interim|acting|caretaker)|\binterim or not\b/i.test(s)) return { says: "counts", at: s };
    if (/\b(?:permanent|non-(?:interim|acting|caretaker))\b/i.test(s) || NO.test(s)) return { says: "does not count", at: s };
    if (/\b(?:counts?|includ\w*|qualif\w*|consider\w*)\b/i.test(s)) return { says: "counts", at: s };
  }
  return null;
}
const SWAP = /\b(?:replac\w+|substitut\w+|swapped|withdraw\w*|withdrew|steps? (?:aside|down)|resign\w*|dies|death|subsequently|stripped|vacated|forfeiture|falls? through|let go before|later (?:change|resign|removed|disqualified)|(?:changes?|changed) before|disqualif(?:ied|ications?)|sanctions|first (?:individual|person|one|candidate|nominee|registration|selected|announced)|initially)\b/i;
type Swap = "the first stays" | "the last one counts" | "said, not read";
function swapIn(list: readonly string[]): { says: Swap; at: string } | null {
  let odd: string | null = null;
  for (const s of list) {
    if (!SWAP.test(s)) continue;
    if (/\b(?:do(?:es)? not count|replaced resolves? to no|whichever .{0,40}recogni[sz]|who does sign|last (?:one|nominee|person))\b/i.test(s) && !/\b(?:any|later|a) (?:replacement|change)\b/i.test(s)) return { says: "the last one counts", at: s };
    if (/\bfirst (?:individual|person|one|candidate|nominee|registration|selected|announced)\b|\binitially\b/i.test(s) || (/\b(?:already|still|nonetheless|ignored|irrelevant|does not undo)\b/i.test(s) || NO.test(s)) && result(s) !== "no") return { says: "the first stays", at: s };
    odd ??= s;
  }
  return odd ? { says: "said, not read", at: odd } : null;
}

/** From the first step to the last. A rule is read by the last step it asks for. */
const STEPS: ReadonlyArray<readonly [string, RegExp]> = [
  ["announcing a run", /\bannounc\w+ (?:that )?(?:\w+ ){0,4}(?:run|running|candidacy|campaign)\b/i],
  ["being nominated", /\b(?:nominat(?:ed|es|ion)|nominee|recommended|lead candidate|selects? as)\b/i],
  ["being on the ballot", /\b(?:on the ballot|candidate list|list of candidates|registered (?:with|as)|on .{1,40} ticket)\b/i],
  ["winning the vote", /\b(?:wins?|won|winner of) (?:the |an? )?(?:[\w'.-]+ ){0,8}(?:elections?|runoff|race|vote|contest|primary)\b|\b(?:is|be|been|are|person|individual|candidate) elected\b|\belects?\b|\bvotes? in\b|\bvoted in\b|\bvote of (?:the )?\w+\b|\bmost (?:valid )?votes\b/i],
  ["being named to it", /\b(?:appointed|appoints?|appointment|named|names|chosen|announced (?:by|as)|announces|hired)\b(?! (?:individual|person|candidate|player|party|outcome|country)s?\b)/i],
  ["being confirmed", /\b(?:confirmed (?:by|as)|senate[- ]confirmed|confirms?|confirmation)\b/i],
  ["taking office", /\b(?:sworn in|takes? office|took office|taken office|taking office|assum(?:es?|ed|ing) (?:the )?(?:office|position|role)|inaugurat\w+|oath|begun the term|starts? (?:a|the|their) term|(?:hold|holds|holding) the (?:office|position|post)|officially holds?|taken up the (?:position|post|role))\b/i],
];
const ALONE: ReadonlySet<number> = new Set(STEPS.flatMap(([n], i) => (/^(?:announcing|being confirmed|taking)/.test(n) ? [i] : [])));
const ASIDE = /\b(?:not (?:enough|required|necessary|needed|relevant|sufficient|count)|does not|do not|don't|doesn't|will not|won't|isn't|insufficient|nothing|nor|regardless|without|no need|even if|whether or not|scheduled|is expected|if no|if nobody|if none|has not|have not|already|uncontested|re-election|reelection|source)\b/i;
function stepOf(list: readonly string[]): { step: number; at: string } | null {
  let best: { step: number; at: string } | null = null;
  for (const s of list) {
    // "If the winner dies before being inaugurated" is about a replacement, not about the post.
    if (ASIDE.test(s) || (ACTING.test(s) && NO.test(s)) || (SWAP.test(s) && /\bbefore\b/i.test(s))) continue;
    STEPS.forEach(([, re], i) => {
      if (re.test(s) && (!best || i > best.step)) best = { step: i, at: s };
    });
  }
  return best;
}

const MON = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec";
const DAY = /* @__PURE__ */ new RegExp(`\\b(before |by |until |past |after |of |than )?(?:(?:the )?end of )?(${MON})[a-z]*\\.? (?:(\\d{1,2})(?:st|nd|rd|th)?,? )?(20\\d\\d)\\b`, "i");
const MONTHS = /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/gi;
const dayIn = (s: string): number | null => {
  const m = DAY.exec(s);
  if (!m) {
    const y = /\b(before |(?:last day|end|close) of (?:the calendar year )?)(20\d\d)\b/i.exec(s);
    return y ? Date.UTC(Number(y[2]) - (/before/i.test(y[1]) ? 1 : 0), 11, 31) / 86400_000 : null;
  }
  const at = MON.split("|").indexOf(m[2].slice(0, 3).toLowerCase());
  const day = m[3] ? Date.UTC(Number(m[4]), at, Number(m[3])) : Date.UTC(Number(m[4]), /\b(?:end|ends)\b/i.test(s) ? at + 1 : at, /\b(?:end|ends)\b/i.test(s) ? 0 : 1);
  return day / 86400_000 - (/^before/i.test(m[1] ?? "") ? 1 : 0);
};
const NONE_YET = /\b(?:if|unless|should|where|in case|otherwise, including|after|past|no|nobody|nothing|expires?)\b/i;
const UNKNOWN = /\b(?:no (?:\w+ ){0,4}(?:by|before|has|is|award|announcement|appointment|decision|contest|prize|new)|not (?:been |yet )?(?:\w+ ){0,4}(?:by|before|known|announced|released|published|concluded|finished|completed|held|named|changed|taken|produced)|isn't|hasn't|has not|have not|nobody|no one|none|nothing|unfinished|past that date|not out by|still hasn't|there is no|there's no|there has been no|doesn't change|passes)\b/i;
/** What happens when nothing is known by a day, and the day. */
function lastDayIn(list: readonly string[]): { says: string; day: number; at: string } | null {
  for (const s of list) {
    const r = result(s), day = dayIn(s);
    if (r && r !== "yes" && day != null && NONE_YET.test(s) && UNKNOWN.test(s)) return { says: r, day, at: s };
  }
  return null;
}
const OFF = /\b(?:postpon\w*|cancell?ed|cancell?ation|cancels?|called off|reschedul\w*|abandon\w*|suspended|curtailed|cut short|scrapped|delayed?|delays|stops early|pushed past|walkover|no contest|not held|discontinues?)\b/i;
function offIn(list: readonly string[]): { says: string; at: string } | null {
  let odd: string | null = null;
  for (const s of list) {
    if (!OFF.test(s)) continue;
    const r = result(s);
    if (r && r !== "yes") return { says: r, at: s };
    odd ??= s;
  }
  return odd ? { says: "said, not read", at: odd } : null;
}

// ------------------------------------------------------------------ two rules side by side

const SAYS: Record<string, string> = { no: "no named outcome is paid", half: "a part is paid", fair: "a fair price is paid", open: "the bet stays open" };
const SHARED_SAYS: Record<Shared, string> = { everyone: "pays everyone who shares a win", nobody: "pays nobody when a win is shared", one: "pays only one of those who share a win", "a part": "pays each only a part when a win is shared", "only with someone not listed": "pays a shared win only when the other winner is not listed", "said, not read": "speaks of a shared win in words we could not set beside the other rule" };
const dayText = (n: number) => new Date(n * 86400_000).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

/** Sentences that only say what the bet is, who decides or when it closes: nothing in them narrows who is paid. */
const PLAIN = /\b(?:then the market resolves? to yes|resolution source|source agenc|^source:|otherwise,? (?:this market|it) (?:will )?resolves? (?:to )?"?no|^otherwise,? "?no|closes early|is scheduled|is expected|originally scheduled)\b/i;
const LIMITS = /\b(?:must|only|unless|except|includ\w*|exclud\w*|qualif\w*|counts?|counted|considered|regardless|even if|not|without|insufficient|refers to|means|will be used|requires?)\b|n't\b/i;
const WORD = (s: string) => new Set((s.toLowerCase().match(/[a-z]{4,}/g) ?? []).map((w) => w.slice(0, 5)).filter((w) => !/^(?:marke|resol|will|this|that|then|with|from|which|their|there|other|otherw|does|have|been|conte)$/.test(w)));

/**
 * Where two rules for one question differ or leave a point open. Empty only when every point that matters for that kind of question is
 * said alike by both, and neither adds a condition the other does not speak of.
 */
export function pairPoints(k: PointSide, p: PointSide): PointDiff[] {
  const out: PointDiff[] = [], kind = kindOf(k, p), kl = parts(k.text), pl = parts(p.text);
  if (!kl.length || !pl.length) return [{ kind: "open", point: "extra", words: `We hold no rule text for ${kl.length ? "Polymarket" : pl.length ? "Kalshi" : "either listing"}.` }];
  const silent = (point: PointName, a: unknown, b: unknown, needed: boolean, said = "") => {
    if (a && b || !a && !b && !needed) return;
    const who = !a && !b ? "Neither rule we hold says" : `${a ? "Polymarket's" : "Kalshi's"} rule we hold does not say`, cut = (!a && k.cut) || (!b && p.cut);
    out.push({ kind: "open", point, words: `${said ? `${said} ` : ""}${who} ${point === "lastday" || point === "office" ? NAMES[point] : `what happens with ${NAMES[point]}`}${cut ? " (we hold only its start)" : ""}.` });
  };
  const used = new Set<string>();
  const both = <T extends { at: string }>(a: T | null, b: T | null) => { if (a) used.add(a.at); if (b) used.add(b.at); };

  const [ks, ps] = [sharedIn(kl), sharedIn(pl)];
  both(ks, ps);
  if (ks && ps) {
    if (ks.says !== ps.says && ks.says !== "said, not read" && ps.says !== "said, not read") out.push({ kind: "pays", point: "shared", words: `Kalshi ${SHARED_SAYS[ks.says]}; Polymarket ${SHARED_SAYS[ps.says]}.` });
    // One of several by a rule of its own: two such rules can name two winners.
    else if (ks.says !== ps.says || ks.says === "one" || ks.says === "a part" || ks.says === "said, not read") out.push({ kind: "open", point: "shared", words: `Both speak of a shared win, but we cannot show that they settle it alike.` });
  } else silent("shared", ks, ps, kind === "prize" || kind === "game", ks ? `Kalshi ${SHARED_SAYS[ks.says]}.` : ps ? `Polymarket ${SHARED_SAYS[ps.says]}.` : "");

  const [ka, pa] = [actingIn(kl), actingIn(pl)];
  if (kind === "post") {
    both(ka, pa);
    if (ka && pa && ka.says !== pa.says) out.push({ kind: "pays", point: "replaced", words: `Someone only acting in the post ${ka.says} on Kalshi and ${pa.says} on Polymarket.` });
  }
  const [kw, pw] = [swapIn(kl), swapIn(pl)];
  both(kw, pw);
  if (kw && pw) {
    if (kw.says !== pw.says && kw.says !== "said, not read" && pw.says !== "said, not read") out.push({ kind: "pays", point: "replaced", words: `If the person is replaced, ${kw.says} on Kalshi and ${pw.says} on Polymarket.` });
    else if (kw.says !== pw.says || kw.says === "said, not read") out.push({ kind: "open", point: "replaced", words: "Both speak of someone who is replaced, but we cannot show that they settle it alike." });
  } else if (kind === "post" && !(ka && pa)) silent("replaced", kw ?? (kw || pw ? null : ka), pw ?? (kw || pw ? null : pa), true, kw?.says === "the first stays" || pw?.says === "the first stays" ? `${kw ? "Kalshi" : "Polymarket"} keeps to the first one.` : "");
  else silent("replaced", kw, pw, false);

  if (kind === "post") {
    const [kd, pd] = [stepOf(kl), stepOf(pl)];
    both(kd, pd);
    // Nominated, put on the ballot, voted in and appointed can be one event told in four ways (a primary, a parliament's vote), so a
    // difference among those is left open. Only announcing a run, being confirmed and taking office are always a step of their own.
    const near = kd && pd && kd.step !== pd.step && [kd.step, pd.step].every((n) => !ALONE.has(n));
    if (near) out.push({ kind: "open", point: "office", words: `Kalshi pays on ${STEPS[kd.step][0]}, Polymarket on ${STEPS[pd.step][0]}: we cannot tell whether that is one and the same step.` });
    else if (kd && pd && kd.step !== pd.step) out.push({ kind: "pays", point: "office", words: `Kalshi pays on ${STEPS[kd.step][0]}, Polymarket on ${STEPS[pd.step][0]}.` });
    else silent("office", kd, pd, true, kd ? `Kalshi pays on ${STEPS[kd.step][0]}.` : pd ? `Polymarket pays on ${STEPS[pd.step][0]}.` : "");
  }

  const [kl2, pl2] = [lastDayIn(kl), lastDayIn(pl)];
  both(kl2, pl2);
  if (kl2 && pl2) {
    const same = kl2.says === pl2.says, near = Math.abs(kl2.day - pl2.day) <= 1;
    if (!same || !near) out.push({ kind: same ? "open" : "pays", point: "lastday", words: same ? `With nothing known, Kalshi stops waiting on ${dayText(kl2.day)} and Polymarket on ${dayText(pl2.day)}.` : `With nothing known by the last day, ${SAYS[kl2.says]} on Kalshi and ${SAYS[pl2.says]} on Polymarket.` });
  }
  const [ko, po] = [offIn(kl), offIn(pl)];
  both(ko, po);
  const crossed = (a: { says: string } | null, b: { says: string } | null) => !!a && !!b && a.says !== b.says && a.says !== "said, not read" && b.says !== "said, not read";
  if (ko && po) {
    if (crossed(ko, po)) out.push({ kind: "pays", point: "calledoff", words: `If the event is called off or moved, ${SAYS[ko.says]} on Kalshi and ${SAYS[po.says]} on Polymarket.` });
    else if (ko.says !== po.says || ko.says === "said, not read") out.push({ kind: "open", point: "calledoff", words: "Both speak of an event called off or moved, but we cannot show that they settle it alike." });
  } else if (ko?.says === "open" && pl2 || po?.says === "open" && kl2) {
    const open = ko?.says === "open", other = (open ? pl2 : kl2)!;
    out.push({ kind: "pays", point: "calledoff", words: `If the event is put off, the bet stays open on ${open ? "Kalshi" : "Polymarket"}, while with nothing known by ${dayText(other.day)} ${SAYS[other.says]} on ${open ? "Polymarket" : "Kalshi"}.` });
  } else silent("calledoff", ko, po, kind === "game");
  // A yes-or-no question or a figure turns on its day: both must name a year, and the same one; two titles that name a month name the same.
  const years = (x: PointSide) => new Set(`${x.event ?? ""} ${x.outcome ?? ""} ${x.text}`.match(/\b20\d\d\b/g) ?? []), [ky, py] = [years(k), years(p)];
  const months = (x: PointSide) => new Set((`${x.event ?? ""} ${x.outcome ?? ""}`.match(MONTHS) ?? []).map((m) => m.slice(0, 3).toLowerCase())), [km, pm] = [months(k), months(p)];
  const meet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => [...a].some((v) => b.has(v));
  if (ky.size && py.size && !meet(ky, py) || km.size && pm.size && !meet(km, pm)) out.push({ kind: "open", point: "lastday", words: "The two name different months or years." });
  else if (kind === "event" && !kl2 && !pl2) {
    const dayFor = (x: PointSide, list: readonly string[]) => [list[0], x.outcome ?? "", x.event ?? ""].map(dayIn).find((d) => d != null) ?? null, [kd, pd] = [dayFor(k, kl), dayFor(p, pl)];
    if (kd != null && pd != null && Math.abs(kd - pd) > 1) out.push({ kind: "open", point: "lastday", words: `The day that counts reads as ${dayText(kd)} on Kalshi and ${dayText(pd)} on Polymarket.` });
    else silent("lastday", ky.size || null, py.size || null, true);
  }
  else if (!(kl2 && pl2)) silent("lastday", kl2, pl2, kind !== "game" && kind !== "event");

  // A day ends three hours later in Los Angeles: a clock only one of them names, other than New York's, moves the last day.
  const clock = (t: string) => /\b\d{1,2}(?::\d\d)? ?(?:[AP]M )?\(?(PT|PST|PDT|UTC|GMT|CET|CEST|BST|JST)\b/.exec(flat(t))?.[1].replace(/[SD](?=T$)/, "") ?? null;
  const [kz, pz] = [clock(k.text), clock(p.text)];
  if (kz !== pz) out.push({ kind: "open", point: "lastday", words: kz && pz ? `The last day ends by ${kz} on Kalshi and by ${pz} on Polymarket.` : `Only ${kz ? "Kalshi" : "Polymarket"}'s rule ends the day by ${kz ?? pz}: the last day can end at another hour.` });

  // What is left: a sentence that narrows or widens who is paid, with no sentence of the other rule that speaks of the same thing.
  const extra = (mine: readonly string[], others: string) => {
    const there = WORD(others);
    return mine.slice(1).find((s) => {
      if (used.has(s) || PLAIN.test(s) || !LIMITS.test(s)) return false;
      const w = [...WORD(s)];
      return w.length > 0 && w.filter((x) => there.has(x)).length / w.length < 0.5;
    });
  };
  const [kx, px] = [extra(kl, p.text), extra(pl, k.text)];
  for (const [who, s] of [["Kalshi", kx], ["Polymarket", px]] as const) if (s) out.push({ kind: "open", point: "extra", words: `Only ${who}'s rule says: "${s.length > 160 ? `${s.slice(0, 157).trimEnd()}…` : s}"` });
  return out;
}

// ------------------------------------------------------------------ from what is stored

/** The words held of one listing's rule: its stored start, then each kept sentence that start does not hold whole. */
export function pointSide(s: PairSide): PointSide {
  const t = s.terms, kept = t ? [t.must, t.tie, t.off, t.part, t.gap, t.early, t.who].filter((x): x is string => !!x) : [];
  const start = flat(s.rule ?? ""), broken = /(?:…|\.\.\.)$/.test(start) || (start.length >= 395 && !/[.!?"')]$/.test(start));
  const list = sentencesOf(start), last = broken ? list.pop() : undefined, stem = last?.replace(/(?:…|\.\.\.)$/, "").trim();
  const more = kept.map(flat).filter((x, i, all) => !start.includes(x) && all.indexOf(x) === i);
  // The sentence the start breaks off in is used only where no kept one holds it whole.
  const text = [...list, ...(last && !(stem && more.some((x) => x.startsWith(stem))) ? [last] : []), ...more].join(" ");
  return { text, cut: broken || t?.cut === true, event: s.event, outcome: s.outcome };
}
export const pointsOf = (k: PairSide, p: PairSide): PointDiff[] => pairPoints(pointSide(k), pointSide(p));

/** Everything the stored rules of two matched listings show: what differs (bet-terms.ts pairParts), then the points above. */
export function pairAll(k: PairSide, p: PairSide, same: (a: string, b: string) => boolean): PairDiff[] {
  const seen = pairParts(k, p, same), told = seen.some((d) => d.kind === "pays" && /^Kalshi pays on /.test(d.words));
  return [...seen, ...pointsOf(k, p).filter((d) => !(told && d.point === "office")).map((d) => ({ kind: d.kind, words: d.words }))];
}
