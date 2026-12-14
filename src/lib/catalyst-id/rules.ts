// The text rules. Ordered: the first type to match is the reading; later matches are kept in `also`. Every rule keeps
// the phrase that fired it. English only: a release in another language matches nothing and is left untyped.
//
// TITLE FIRST. The type is read from the headline. The 300-character summary is used for size facts, and for the type
// only in two cases: a reaction story whose headline says nothing ("Why Is X Stock Falling Friday?"), and an earnings
// reaction ("fell after the company reported ..."). A law-firm notice quotes the company's bad news in its summary
// (a guidance cut, a miss): reading that as the event would count one event many times, so those stop at rule one.
import { negatedBefore } from "./text-port.ts";
import type { CatalystType, Direction, Matched } from "./types.ts";

export const RULES_VERSION = 1;

export type TextHit = { type: CatalystType; subtype: string; direction: Direction; matched: Matched[]; pump?: boolean };

type Sub = { subtype: string; re: RegExp; direction: Direction; /** Flip to `negated` when a negation cue sits just before the match. */ negated?: { subtype: string; direction: Direction } };
type Rule = { type: CatalystType; gate: RegExp; not?: RegExp; subs: Sub[]; fallback: { subtype: string; direction: Direction } | null; pump?: boolean };

const LAW_FIRMS = "Rosen Law|Faruqi|Levi & Korsinsky|Robbins LLP|Robbins Geller|ClaimsFiler|Kahn Swick|SueWallSt|Halper Sadeh|Wolf Haldenstein|Pomerantz|Bragar Eagel|Glancy Prongay|Bernstein Liebhard|Schall Law|Gross Law|Johnson Fistel|Kessler Topaz|Hagens Berman|Frank R\\. Cruz|Howard G\\. Smith|Bronstein, Gewirtz|Kirby McInerney|Scott\\+Scott|Berger Montague|Labaton|Ademi|Brodsky & Smith|Rigrodsky|Monteverde|Weiss Law|Edelson Lechtzin|Lynch Carpenter|Holzer & Holzer|Kuehn Law|DJS Law|Portnoy Law|Law Offices of";

/** A law firm asking shareholders to join, lead or ask about a case. Not an event of the company's. */
export const SOLICITATION = new RegExp(
  `\\b(?:${LAW_FIRMS})\\b|\\b(?:shareholder|investor|stockholder) (?:alert|notice|investigation|deadline)\\b|\\blead plaintiff\\b|\\binvestors? (?:have|with|who) (?:an? )?(?:opportunity|losses|lost|suffered)\\b|\\b(?:securities|shareholder) (?:fraud )?(?:class action|lawsuit|claims|investigation)\\b|\\binvestigation notice\\b|\\b(?:urges|encourages|reminds|notifies|alerts) (?:[^.!?]|\.(?=\d)){0,80}\\b(?:investors|stockholders|shareholders)\\b|\\bdid you lose money\\b|\\bfair deals? for (?:their|its) shareholders\\b|\\binvestors? to (?:inquire|seek counsel|contact|act)\\b|\\bclass action (?:lawsuit )?(?:deadline|reminder)\\b`,
  "i",
);

/** Headlines that carry no announcement: the event is read from the summary's first sentences instead. */
export const REACTION_TITLE = /^(?:why (?:is|are|did)\b|what'?s going on with\b|why\b[^?]{0,60}\bstock\b)/i;

const EARNINGS_REACTION = /\bafter (?:the )?(?:company|[a-z -]{3,50}(?:maker|retailer|company|firm|group|chain|operator|provider|giant)) (?:reported|posted|announced|delivered) (?:its )?(?:better|worse|weaker|stronger|mixed|disappointing|(?:first|second|third|fourth|fiscal)[- ])/i;

const RULES: Rule[] = [
  {
    type: "fda",
    gate: /\bFDA\b|\bFood and Drug Administration\b|\bPDUFA\b|\bcomplete response letter\b|\b510\(k\)|\badvisory committee\b|\badcomm\b/,
    not: /\b(?:asks|petitions?|urges|calls on|statement on|responds to|warns?) (?:the )?FDA\b|\bFDA[- ](?:approved|cleared|registered)\b(?! for)/i,
    subs: [
      { subtype: "crl", re: /\bcomplete response letter\b|\bCRL\b|\bFDA (?:rejects|declines|refuses)\b|\brefus(?:al|e)[- ]to[- ]file\b/i, direction: "negative" },
      { subtype: "adcomm_against", re: /\b(?:advisory committee|adcomm|panel)\b(?:[^.!?]|\.(?=\d)){0,60}\bvot(?:es|ed) against\b|\bvot(?:es|ed) against\b(?:[^.!?]|\.(?=\d)){0,60}\b(?:advisory committee|adcomm|panel)\b/i, direction: "negative" },
      { subtype: "adcomm_for", re: /\b(?:advisory committee|adcomm|panel)\b(?:[^.!?]|\.(?=\d)){0,60}\b(?:vot(?:es|ed) (?:in favou?r|\d+[- ](?:to[- ])?\d+ (?:in favou?r|for))|recommends? approval|backs)\b/i, direction: "positive", negated: { subtype: "adcomm_against", direction: "negative" } },
      { subtype: "approval", re: /\bFDA\b(?:[^.!?]|\.(?=\d)){0,40}\bapprov(?:es|ed|al)\b|\bapprov(?:al|ed)\b(?:[^.!?]|\.(?=\d)){0,60}\b(?:FDA|Food and Drug Administration)\b|\b(?:Food and Drug Administration|FDA) approval\b|\breceives? (?:[^.!?]|\.(?=\d)){0,60}\b(?:FDA|Food and Drug Administration) approval\b/i, direction: "positive", negated: { subtype: "crl", direction: "negative" } },
      { subtype: "clearance", re: /\b510\(k\)\s?clearance\b|\bFDA\b(?:[^.!?]|\.(?=\d)){0,40}\b(?:clears|cleared|clearance)\b|\bde novo (?:grant|authori[sz]ation)\b/i, direction: "positive" },
      { subtype: "designation", re: /\b(?:breakthrough (?:therapy|device)|fast track|orphan drug|priority review|RMAT|rare pediatric disease) designation\b|\bpriority review voucher\b/i, direction: "positive" },
      { subtype: "submission", re: /\b(?:submits?|submitted|submission|files?|filed|accepts?|accepted|acceptance)\b(?:[^.!?]|\.(?=\d)){0,50}\b(?:IND|NDA|BLA|sNDA|sBLA|PMA|new drug application|biologics license application)\b|\b(?:IND|NDA|BLA|sNDA|sBLA|PMA)\b(?:[^.!?]|\.(?=\d)){0,30}\b(?:submission|filing|acceptance|accepted|submitted)\b|\bPDUFA\b/i, direction: "unknown" },
      { subtype: "adcomm", re: /\badvisory committee\b|\badcomm\b/i, direction: "unknown" },
    ],
    fallback: null,
  },
  {
    type: "abroad",
    gate: /\b(?:CHMP|EMA|European Medicines Agency|European Commission|MHRA|Health Canada|PMDA|NMPA|TGA|CE mark|patent)\b/i,
    subs: [
      { subtype: "eu_opinion", re: /\b(?:positive )?(?:CHMP|EMA)\b(?:[^.!?]|\.(?=\d)){0,30}\b(?:opinion|recommend\w+)\b|\b(?:positive|negative) (?:EU )?CHMP opinion\b/i, direction: "positive" },
      { subtype: "foreign_approval", re: /\b(?:European Commission|MHRA|Health Canada|PMDA|NMPA|TGA)\b(?:[^.!?]|\.(?=\d)){0,40}\b(?:approv\w+|authori[sz]\w+)\b|\b(?:approv\w+|authori[sz]\w+)\b(?:[^.!?]|\.(?=\d)){0,40}\b(?:European Commission|MHRA|Health Canada|PMDA|NMPA|TGA|in (?:Europe|Japan|China|Canada|the EU))\b|\bCE mark\b/i, direction: "positive" },
      { subtype: "patent", re: /\bpatent\b(?:[^.!?]|\.(?=\d)){0,30}\b(?:granted|issued|allowance|allowed)\b|\b(?:granted|issued|awarded|receives?|secures?)\b(?:[^.!?]|\.(?=\d)){0,40}\bpatent\b|\bnotice of allowance\b/i, direction: "positive" },
    ],
    fallback: null,
  },
  {
    type: "trial",
    gate: /\bphase\s?(?:1|2|3|i{1,3}|1b|2a|2b|1\/2|2\/3)\b|\btopline\b|\btop-line\b|\bprimary endpoint\b|\bpivotal (?:trial|study)\b|\bclinical hold\b|\b(?:overall|complete|objective) response rate\b|\bprogression[- ]free survival\b|\boverall survival\b/i,
    not: /\bmarket (?:worth|to hit|size)\b/i,
    subs: [
      { subtype: "missed", re: /\b(?:did not|does not|failed to|fails to|didn['’]t) (?:meet|achieve|reach)\b|\bmiss(?:es|ed) (?:its |the )?(?:primary|main|co-primary)\b|\bnot statistically significant\b|\bfailed? (?:phase|trial|study)\b/i, direction: "negative" },
      { subtype: "stopped", re: /\bclinical hold\b|\b(?:discontinu\w+|terminat\w+|halts?|halted|paus\w+|suspend\w+)\b(?:[^.!?]|\.(?=\d)){0,40}\b(?:trial|study|program|development|enrol+ment|dosing)\b/i, direction: "negative" },
      { subtype: "met", re: /\b(?:met|meets|achieved|achieves|hit|hits) (?:its |the |both |all )?(?:primary|main|co-primary|key)\b|\bstatistically significant\b|\breduced the risk\b|\bsuperior(?:ity)?\b|\bpositive (?:topline|top-line|phase|pivotal|results)\b/i, direction: "positive", negated: { subtype: "missed", direction: "negative" } },
      { subtype: "data", re: /\b(?:\d{2,3}(?:\.\d)?% (?:overall|complete|objective) response|response rate|progression[- ]free survival|overall survival|deep, durable responses?)\b/i, direction: "positive" },
      { subtype: "data", re: /\b(?:data|results|findings|readout|topline|top-line)\b/i, direction: "unknown" },
    ],
    fallback: null,
  },
  {
    type: "compliance",
    gate: /\bregain(?:s|ed)? (?:nasdaq |nyse |listing )?compliance\b|\bcompliance (?:regained|restored)\b|\buplist(?:s|ed|ing)?\b|\bapproved (?:for|to) list(?:ing)? on (?:the )?(?:nasdaq|nyse)\b|\bback in compliance\b/i,
    subs: [{ subtype: "uplisting", re: /\buplist\w*\b|\bapproved (?:for|to) list/i, direction: "positive" }],
    fallback: { subtype: "regained", direction: "positive" },
  },
  {
    type: "distress",
    gate: /\bgoing concern\b|\bsubstantial doubt\b|\bchapter (?:11|7)\b|\bbankruptcy\b|\bcreditor protection\b|\breceivership\b|\bdelist(?:ing|ed|s)?\b|\b(?:nasdaq|nyse)(?:[^.!?]|\.(?=\d)){0,30}\b(?:deficiency|non-?compliance|notification|notice)\b|\bminimum bid price\b|\bnon-?reliance\b|\brestate(?:s|ment)\b/i,
    not: /\bemerges? from (?:chapter 11|bankruptcy)\b/i,
    subs: [
      { subtype: "bankruptcy", re: /\bchapter (?:11|7)\b|\bbankruptcy\b|\bcreditor protection\b|\breceivership\b/i, direction: "negative" },
      { subtype: "going_concern", re: /\bgoing concern\b|\bsubstantial doubt\b/i, direction: "negative" },
      { subtype: "delisting", re: /\bdelist(?:ing|ed|s)?\b/i, direction: "negative" },
      { subtype: "restatement", re: /\bnon-?reliance\b|\brestate(?:s|ment)\b/i, direction: "negative" },
    ],
    fallback: { subtype: "listing_notice", direction: "negative" },
  },
  {
    type: "reverse_split",
    gate: /\breverse (?:stock |share )?split\b|\bshare consolidation\b|\b(?:1|one)-for-(?:\d+|[a-z]+) (?:reverse|split|consolidation)\b/i,
    subs: [{ subtype: "proposed", re: /\b(?:propos\w+|authori[sz]e|to vote|meeting|potential|seeks?|approv\w+)\b/i, direction: "negative" }],
    fallback: { subtype: "effective", direction: "negative" },
  },
  {
    type: "offering",
    gate: /\bpublic offering\b|\bregistered direct\b|\bprivate placement\b|\bat[- ]the[- ]market\b|\bATM (?:program|offering|facility)\b|\bequity distribution agreement\b|\b(?:pricing|prices) of\b(?:[^.!?]|\.(?=\d)){0,60}\boffering\b|\bunderwriters['’]?(?:[^.!?]|\.(?=\d)){0,30}\boption to purchase additional\b|\bover-?allotment\b|\bconvertible (?:senior )?notes?\b(?:[^.!?]|\.(?=\d)){0,30}\boffering\b|\bwarrants? (?:exercise|inducement)\b|\b(?:sell|offer) up to [\d.,]+ ?(?:million|billion)?(?:[^.!?]|\.(?=\d)){0,30}\bshares\b|\bproposed offering\b|\bshelf registration\b|\bdilutes\b|\b(?:PIPE|equity) financing\b/i,
    not: /\bnotes? offering\b(?![^.]*\bconvertible\b)|\bexchange offer\b/i,
    subs: [
      { subtype: "withdrawn", re: /\b(?:withdraws?|withdrawn|terminates?|cancels?|calls? off)\b(?:[^.!?]|\.(?=\d)){0,40}\boffering\b/i, direction: "positive" },
      { subtype: "private_placement", re: /\bprivate placement\b|\bPIPE\b/i, direction: "negative" },
      { subtype: "registered_direct", re: /\bregistered direct\b/i, direction: "negative" },
      { subtype: "overallotment", re: /\bunderwriters['’]?(?:[^.!?]|\.(?=\d)){0,30}\boption to purchase additional\b|\bover-?allotment\b/i, direction: "negative" },
      { subtype: "atm", re: /\bat[- ]the[- ]market\b|\bATM (?:program|offering|facility)\b|\bequity distribution agreement\b/i, direction: "negative" },
      { subtype: "convertible", re: /\bconvertible\b/i, direction: "negative" },
      { subtype: "warrants", re: /\bwarrants? (?:exercise|inducement)\b/i, direction: "negative" },
      { subtype: "shelf", re: /\bshelf registration\b/i, direction: "negative" },
      { subtype: "public", re: /\bpublic offering\b|\bpric(?:ing|es) of\b/i, direction: "negative" },
    ],
    fallback: { subtype: "planned", direction: "negative" },
  },
  {
    type: "mna",
    gate: /\b(?:to acquire|acquires|agrees? to (?:acquire|buy|be acquired|merge)|to be acquired|acquisition of|completes? (?:the |its )?acquisition|closes (?:the |its )?acquisition|merger (?:agreement|deal)|definitive (?:merger )?agreement|to merge with|merges with|tender offer|take[- ]private|going private|buyout|spin[- ]?off|unsolicited (?:offer|proposal|bid)|takeover (?:bid|offer|approach)|business combination|intention to merge|exploring (?:a )?(?:sale|strategic alternatives))\b/i,
    not: /\btender offer to (?:purchase|repurchase) (?:its|up to)\b/i,
    subs: [
      { subtype: "terminated", re: /\b(?:terminat\w+|calls? off|called off|abandons?|scraps?|walks? away from)\b(?:[^.!?]|\.(?=\d)){0,50}\b(?:merger|acquisition|deal|agreement|offer|bid)\b|\b(?:merger|acquisition|deal)\b(?:[^.!?]|\.(?=\d)){0,20}\b(?:terminated|called off|collapses?)\b/i, direction: "negative" },
      { subtype: "rumour", re: /\b(?:reportedly|in talks|said to be|weighs|weighing|considering|exploring (?:a )?(?:sale|strategic alternatives)|takeover approach|rumou?r)\b/i, direction: "unknown" },
      { subtype: "spinoff", re: /\bspin[- ]?off\b/i, direction: "unknown" },
      { subtype: "target", re: /\bto be acquired\b|\bagrees? to be acquired\b|\b(?:receives?|rejects?) (?:[^.!?]|\.(?=\d)){0,40}\b(?:offer|proposal|bid)\b|\btake[- ]private\b|\bgoing private\b|\bbuyout\b|\btender offer for\b|\bto be taken private\b/i, direction: "positive" },
      { subtype: "completed", re: /\b(?:completes?|completed|closes|closed)\b(?:[^.!?]|\.(?=\d)){0,20}\bacquisition\b/i, direction: "unknown" },
      { subtype: "acquirer", re: /\b(?:to acquire|acquires|agrees? to (?:acquire|buy)|acquisition of)\b/i, direction: "unknown" },
    ],
    fallback: { subtype: "merger", direction: "unknown" },
  },
  {
    type: "index",
    gate: /\b(?:S&P (?:500|MidCap 400|SmallCap 600|\d+)|Russell (?:1000|2000|3000)|Nasdaq[- ]100|Dow Jones Industrial|MSCI|FTSE)\b/i,
    subs: [
      { subtype: "drop", re: /\b(?:removed|dropped|deleted|to be removed|to leave)\b(?:[^.!?]|\.(?=\d)){0,20}\bfrom\b/i, direction: "negative" },
      { subtype: "add", re: /\b(?:set to join|to join|joins|joining|added to|to be added to|will be added to|will replace|to replace)\b/i, direction: "positive" },
    ],
    fallback: null,
  },
  {
    type: "activist",
    gate: /\b13D\b|\bactivist\b|\bproxy (?:fight|contest|card|battle)\b|\b(?:unit|share|stock)holders to vote\b|\bnominat(?:es|ed|ion of)\b(?:[^.!?]|\.(?=\d)){0,40}\bdirectors?\b|\bopen letter to\b(?:[^.!?]|\.(?=\d)){0,30}\bboard\b|\b(?:discloses|takes|builds|reveals)\b(?:[^.!?]|\.(?=\d)){0,25}\bstake\b/i,
    subs: [
      { subtype: "proxy_fight", re: /\bproxy\b|\bto vote\b|\bnominat/i, direction: "unknown" },
      { subtype: "thirteen_d", re: /\b13D\b/i, direction: "unknown" },
    ],
    fallback: { subtype: "stake", direction: "unknown" },
  },
  {
    type: "short_report",
    gate: /\bshort[- ]seller\b|\bshort report\b|\b(?:Hindenburg|Muddy Waters|Citron Research|Spruce Point|Grizzly Research|Culper|Fuzzy Panda|Wolfpack Research|Kerrisdale|Gotham City Research|Scorpion Capital|Viceroy Research|Iceberg Research|Bleecker Street|Blue Orca|J Capital|Morpheus Research)\b/i,
    subs: [],
    fallback: { subtype: "", direction: "negative" },
  },
  {
    type: "rating",
    gate: /\b(?:upgrade[sd]?|downgrade[sd]?)\b|\b(?:rais\w+|lift\w+|cut\w*|slash\w+|lower\w+|boost\w+|trim\w+|hik\w+)\b(?:[^.!?]|\.(?=\d)){0,40}\b(?:price target|stock targets?|targets?\b(?= (?:on|for)))|\bprice target (?:cut|raise|hike|increase)\b|\b(?:initiates?|initiated|starts?|resumes?) coverage\b/i,
    subs: [
      { subtype: "downgrade", re: /\bdowngrade[sd]?\b/i, direction: "negative" },
      { subtype: "upgrade", re: /\bupgrade[sd]?\b/i, direction: "positive" },
      { subtype: "target_cut", re: /\b(?:cut\w*|slash\w+|lower\w+|trim\w+)\b/i, direction: "negative" },
      { subtype: "target_raise", re: /\b(?:rais\w+|lift\w+|boost\w+|hik\w+)\b/i, direction: "positive" },
      { subtype: "initiation", re: /\bcoverage\b/i, direction: "unknown" },
    ],
    fallback: null,
  },
  {
    type: "earnings",
    gate: /\b(?:after|following|on|despite) (?:its |solid |strong |weak )?(?:Q[1-4]|(?:first|second|third|fourth)[- ]quarter|quarterly|fiscal) (?:earnings|results)\b|\bQ[1-4] (?:earnings|results|revenue|sales|profit|EPS)\b(?:[^.!?]|\.(?=\d)){0,30}\b(?:beat|miss|top|fall|rise|surge|jump|drop)\w*\b|\b(?:earnings|revenue|profit|EPS|sales)\b(?:[^.!?]|\.(?=\d)){0,15}\b(?:beat|beats|miss|misses|missed|tops?|topped|surpass\w*)\b|\b(?:reports?|reported|announces?|posts?|posted)\b(?:[^.!?]|\.(?=\d)){0,40}\b(?:first|second|third|fourth|Q[1-4]|quarterly|full[- ]year|fiscal(?: year)?(?: 20\d\d)?)[- ]?(?:quarter)?(?:[^.!?]|\.(?=\d)){0,25}\b(?:results|earnings)\b|\b(?:beats?|beat|tops?|topped|miss(?:es|ed)?)\b(?:[^.!?]|\.(?=\d)){0,40}\b(?:estimates|expectations|targets|consensus|forecasts)\b/i,
    not: /\bto (?:report|announce|release|host)\b(?:[^.!?]|\.(?=\d)){0,60}\b(?:results|earnings)\b|\b(?:conference call|webcast)\b|\bearnings (?:date|call|preview)\b/i,
    subs: [
      { subtype: "miss", re: /\bmiss(?:es|ed)?\b|\bfalls? short\b|\bbelow (?:estimates|expectations|consensus)\b|\bworse[- ]than[- ]expected\b|\bdisappoint\w*\b/i, direction: "negative" },
      { subtype: "beat", re: /\bbeats?\b|\btops?\b|\btopped\b|\bsurpass\w*\b|\bexceed\w*\b|\bbetter[- ]than[- ]expected\b/i, direction: "positive", negated: { subtype: "miss", direction: "negative" } },
      { subtype: "echo", re: /\b(?:after|following|despite)\b/i, direction: "unknown" },
    ],
    fallback: { subtype: "report", direction: "unknown" },
  },
  {
    type: "guidance",
    gate: /\b(?:rais\w+|lift\w+|boost\w+|increas\w+|hik\w+|ups|cut\w*|lower\w+|reduc\w+|slash\w+|trim\w+|withdraw\w*|suspend\w*|reaffirm\w*|reiterat\w*|updat\w+|issues?|provides?)\b(?:[^.!?]|\.(?=\d)){0,40}\b(?:guidance|outlook|forecast)\b|\bpreliminary (?:unaudited )?(?:\w+[- ]quarter |full[- ]year |fiscal )?(?:results|revenue|sales)\b|\bpre-?announc\w+\b|\bprofit warning\b/i,
    not: /\b(?:market|weather|price|bitcoin|economic|sales tax) (?:forecast|outlook)\b|\bforecast period\b|\bCAGR\b/i,
    subs: [
      { subtype: "cut", re: /\b(?:cut\w*|lower\w+|reduc\w+|slash\w+|trim\w+|withdraw\w*|suspend\w*)\b(?:[^.!?]|\.(?=\d)){0,40}\b(?:guidance|outlook|forecast)\b|\bprofit warning\b/i, direction: "negative" },
      { subtype: "raised", re: /\b(?:rais\w+|lift\w+|boost\w+|increas\w+|hik\w+|ups)\b(?:[^.!?]|\.(?=\d)){0,40}\b(?:guidance|outlook|forecast)\b/i, direction: "positive" },
      { subtype: "reaffirmed", re: /\b(?:reaffirm\w*|reiterat\w*)\b/i, direction: "unknown" },
      { subtype: "preannounce", re: /\bpreliminary\b|\bpre-?announc/i, direction: "unknown" },
    ],
    fallback: null,
  },
  {
    type: "payout",
    gate: /\b(?:announces?|announced|authori[sz]\w+|approv\w+|launch\w+|expands?|increases?|new|agreement to|plans? to|completes?)\b(?:[^.!?]|\.(?=\d)){0,50}\b(?:buyback|share repurchase|stock repurchase|repurchase)\b|\b(?:buyback|repurchase) (?:program|plans?|authori[sz]ation)\b|\bto repurchase\b|\bspecial (?:cash )?dividend\b|\b(?:declares?|declared|announces?|approves?|approved|increases?|raises?|hikes?|boosts?|cuts?|suspends?|eliminates?|slashes)\b(?:[^.!?]|\.(?=\d)){0,60}\bdividend\b|\bdividend report\b|\btender offer to (?:purchase|repurchase)\b/i,
    subs: [
      { subtype: "special_dividend", re: /\bspecial (?:cash )?dividend\b/i, direction: "positive" },
      { subtype: "buyback", re: /\bbuyback\b|\brepurchase\b/i, direction: "positive" },
      { subtype: "dividend_cut", re: /\b(?:cuts?|suspends?|eliminates?|slashes)\b(?:[^.!?]|\.(?=\d)){0,40}\bdividend\b/i, direction: "negative" },
      { subtype: "dividend_increase", re: /\b(?:increases?|raises?|hikes?|boosts?)\b(?:[^.!?]|\.(?=\d)){0,40}\bdividend\b/i, direction: "positive" },
    ],
    fallback: { subtype: "regular_dividend", direction: "unknown" },
  },
  {
    type: "contract",
    gate: /\bawarded\b(?:[^.!?]|\.(?=\d)){0,50}(?:\$\s?\d|\b(?:contract|grant|task order|order)\b)|\b(?:wins?|won|winning|secures?|secured|lands?|landed|signs?|signed|receives?|received|books?)\b(?:[^.!?]|\.(?=\d)){0,60}\b(?:contract|task order|purchase order|delivery order|(?:media|broadcast|streaming|exclusive) rights|rights for|orders? (?:worth|valued|from|for|totall?ing))\b|\bgovernment (?:backing|funding|contract)\b|\$\s?\d[\d.,]*\s?(?:million|billion|M|B)\b(?:[^.!?]|\.(?=\d)){0,20}\b(?:contract|order)\b|\bcontract (?:award|win|extension|renewal)\b/i,
    not: /\bcontract (?:manufactur|management|research|packag)\w*\b|\b(?:futures|options|smart|daily) contracts?\b|\bsigns? (?:a )?(?:lease|contract extension with (?:quarterback|pitcher|coach))\b/i,
    subs: [
      { subtype: "grant", re: /\bgrant\b|\b(?:National Science Foundation|NIH|BARDA|Department of Energy|DOE)\b|\bgovernment (?:backing|funding)\b/i, direction: "positive" },
    ],
    fallback: { subtype: "win", direction: "positive" },
  },
  {
    type: "partnership",
    gate: /\b(?:partners? with|partnering with|partnership with|teams? up with|join(?:s|ed)? forces|collaborat(?:es|ion|ing) with|strategic (?:partnership|alliance|collaboration|agreement)|joint venture|licens(?:e|ing) agreement|exclusive (?:license|licensing|distribution)|MoU|memorandum of understanding|enters? (?:into )?(?:an? )?(?:definitive |strategic |supply |distribution )?(?:agreement|collaboration) (?:to|with|for))\b/i,
    not: /\banniversary\b|\bmarks? (?:one|two|\d+) years?\b|\bcelebrat\w+\b|\bjoint venture\b(?:[^.!?]|\.(?=\d)){0,40}\bloan\b/i,
    subs: [
      { subtype: "licence", re: /\blicens(?:e|ing)\b/i, direction: "positive" },
      { subtype: "mou", re: /\bMoU\b|\bmemorandum of understanding\b/i, direction: "positive" },
      { subtype: "agreement", re: /\benters? (?:into )?(?:an? )?(?:definitive |strategic |supply |distribution )?agreement\b/i, direction: "positive" },
    ],
    fallback: { subtype: "partner", direction: "positive" },
  },
  {
    type: "mgmt",
    gate: /\b(?:names|named|appoints?|appointed|hires|promotes|elects?|elected|adds)\b(?:[^.!?]|\.(?=\d)){0,80}\b(?:chief executive|CEO|chief financial|CFO|chief operating|COO|chair(?:man|woman|person)?|to (?:its |the )?board|board of directors)\b|\b(?:CEO|CFO|COO|chair(?:man|woman|person)?|chief executive|chief financial|chief operating)\b(?:[^.!?]|\.(?=\d)){0,50}\b(?:resigns?|resigned|retires?|retirement|steps? down|stepping down|to depart|departs?|departure|terminated|ousted|succession|to succeed)\b|\b(?:retirement|resignation|departure) of\b(?:[^.!?]|\.(?=\d)){0,30}\b(?:chair|CEO|CFO|COO|chief)\w*\b|\bexecutive leadership changes\b|\bleadership transition\b/i,
    not: /\badvisory (?:board|council)\b|\bboard of (?:trustees|advisors|governors)\b/i,
    subs: [
      { subtype: "ceo", re: /\bCEO\b|\bchief executive\b/i, direction: "unknown" },
      { subtype: "cfo", re: /\bCFO\b|\bchief financial\b/i, direction: "unknown" },
      { subtype: "coo", re: /\bCOO\b|\bchief operating\b/i, direction: "unknown" },
      { subtype: "chair", re: /\bchair(?:man|woman|person)?\b(?! of the (?:audit|compensation))/i, direction: "unknown" },
      { subtype: "board", re: /\bboard\b/i, direction: "unknown" },
    ],
    fallback: { subtype: "exec", direction: "unknown" },
  },
  {
    type: "legal",
    gate: /\b(?:files?|filed) (?:a )?(?:lawsuit|suit|complaint)\b|\bsued by\b|\bsues\b|\b(?:lawsuit|class action)\b(?:[^.!?]|\.(?=\d)){0,40}\bfiled against\b|\b(?:SEC|DOJ|FTC|Justice Department|attorney general)\b(?:[^.!?]|\.(?=\d)){0,30}\b(?:charges|sues|investigat\w+|probes?|subpoenas?|fines?)\b|\bsubpoena\b|\bwells notice\b|\b(?:voluntary |product |safety )recall\b|\brecalls?\b(?:[^.!?]|\.(?=\d)){0,40}\b(?:products?|units|vehicles|lots?|devices)\b|\bsettle(?:s|ment)\b(?:[^.!?]|\.(?=\d)){0,30}\b(?:with|reached|of \$)\b|\bjury verdict\b|\bindict(?:ed|ment)\b|\bconsent decree\b|\bfined \$/i,
    subs: [
      { subtype: "recall", re: /\brecalls?\b/i, direction: "negative" },
      { subtype: "settlement", re: /\bsettle(?:s|ment)\b/i, direction: "unknown" },
      { subtype: "action", re: /\b(?:favou?rable|in favou?r of|dismiss(?:ed|al)|wins?|prevails?)\b/i, direction: "positive" },
    ],
    fallback: { subtype: "action", direction: "negative" },
  },
  {
    type: "pump",
    pump: true,
    gate: /\b(?:bitcoin|ethereum|solana|crypto(?:currency)?|digital asset|xrp|dogecoin|btc|eth) (?:treasury|reserve) (?:strategy|company|plan|program)\b|\b(?:adopts?|launches|establishes|announces)\b(?:[^.!?]|\.(?=\d)){0,40}\b(?:bitcoin|crypto(?:currency)?|ethereum|solana|digital asset) (?:treasury|reserve)\b|\bpurchases? [\d,.]+ (?:bitcoin|btc|eth|ether)\b|\bpivot(?:s|ing)? to (?:AI|artificial intelligence)\b|\b(?:rebrands?|renames?|changes? (?:its )?name)\b(?:[^.!?]|\.(?=\d)){0,40}\bAI\b|\blaunches AI (?:subsidiary|division|unit)\b/i,
    subs: [{ subtype: "ai_pivot", re: /\bAI\b|\bartificial intelligence\b/, direction: "unknown" }],
    fallback: { subtype: "crypto_treasury", direction: "unknown" },
  },
  {
    type: "insider",
    gate: /\binsider (?:buying|purchases?|buys?)\b|\b(?:CEO|CFO|director|chair(?:man)?|insiders?|executives?)\b(?:[^.!?]|\.(?=\d)){0,20}\b(?:buys?|bought|purchases?|purchased)\b(?:[^.!?]|\.(?=\d)){0,30}\bshares\b/i,
    subs: [],
    fallback: { subtype: "form4", direction: "positive" },
  },
];

const first = (re: RegExp, text: string): { text: string; index: number } | null => {
  const m = re.exec(text);
  return m ? { text: m[0].trim(), index: m.index } : null;
};

function applyRule(rule: Rule, text: string): TextHit | null {
  const gate = first(rule.gate, text);
  if (!gate) return null;
  if (rule.not && rule.not.test(text)) return null;
  const matched: Matched[] = [{ rule: `${rule.type}`, text: gate.text }];
  for (const sub of rule.subs) {
    const hit = first(sub.re, text);
    if (!hit) continue;
    const flip = sub.negated && negatedBefore(text, hit.index);
    const chosen = flip ? sub.negated! : sub;
    if (hit.text.toLowerCase() !== gate.text.toLowerCase()) matched.push({ rule: `${rule.type}/${chosen.subtype}${flip ? " (negated)" : ""}`, text: hit.text });
    return { type: rule.type, subtype: chosen.subtype, direction: chosen.direction, matched, pump: rule.pump };
  }
  // A rule with no fallback needs one of its sub-patterns: the bare mention ("the S&P 500", "a patent") is not an event.
  if (!rule.fallback) return null;
  return { type: rule.type, subtype: rule.fallback.subtype, direction: rule.fallback.direction, matched, pump: rule.pump };
}

/** Every rule that matches `text`, in rule order. */
export function hitsIn(text: string): TextHit[] {
  const out: TextHit[] = [];
  for (const rule of RULES) {
    const hit = applyRule(rule, text);
    if (hit) out.push(hit);
  }
  return out;
}

/** One line, with the dots taken out of common abbreviations so "U.S." and "Inc." do not end a sentence. */
const plain = (text: string): string =>
  String(text ?? "").replace(/\s+/g, " ").replace(/\b(U\.S\.A?\.?|U\.K\.|Inc\.|Corp\.|Co\.|Ltd\.|L\.P\.|N\.V\.|S\.A\.|PLC\.|Dr\.|Mr\.|Ms\.|Mrs\.|vs\.|No\.|Jr\.|Sr\.|St\.)/g, (m) => m.replace(/\./g, "")).trim();

export type TextRead = { hits: TextHit[]; echo: boolean; solicitation: Matched | null };

/** Read a headline and its summary. See the file header for when the summary may decide the type. */
export function readText(title: string, snippet: string): TextRead {
  const t = plain(title);
  const s = plain(snippet);
  const sol = first(SOLICITATION, t);
  if (sol) return { hits: [], echo: false, solicitation: { rule: "solicitation", text: sol.text } };
  if (REACTION_TITLE.test(t)) {
    // The first two sentences of the summary carry the reason a reaction story gives.
    const lead = s.replace(/([.!?])\s+/g, "$1\u0000").split("\u0000").slice(0, 2).join(" ");
    return { hits: hitsIn(lead), echo: true, solicitation: null };
  }
  const hits = hitsIn(t);
  if (!hits.some((h) => h.type === "earnings")) {
    const react = first(EARNINGS_REACTION, s);
    if (react && !hits.length) return { hits: [{ type: "earnings", subtype: "echo", direction: "unknown", matched: [{ rule: "earnings/echo (summary)", text: react.text }] }], echo: true, solicitation: null };
  }
  return { hits, echo: false, solicitation: null };
}
