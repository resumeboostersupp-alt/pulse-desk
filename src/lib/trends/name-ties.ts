// earn13: what ONE sentence of a company's own report says a named listed company is to it: a customer, a supplier, a partner or a rival,
// and if something between the two got better or worse. Version tn1, register 2026-12-31-earn13-who-names-whom. Pure. Never edited after its
// seal (research/earn/round13-seals.json): a mended finder is a new version with a new entry. No page uses it before it is judged.
import type { Tie } from "./who-names.ts";
export const TIES_VERSION = "tn1";
export type Turn = "better" | "worse";
export type Said = { tie: Tie | null; turn: Turn | null };
const NOTHING: Said = { tie: null, turn: null };

/** Up to `n` characters of the same clause: a list of names may stand between the word and the name. */
const near = (n: number) => `[^.;:]{0,${n}}`;
const WE = "(?:we|our|us|the company|the partnership|the trust|the bank)(?:['’]s)?";
const LIKE = "(?:such as|including|include[sd]?|like|namely|among them|among others|are|is|was|were|e\\.g\\.,?|with|for|to|from|,|\\()";
/** Dots inside names and shortened words end no sentence. */
const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/\b(Inc|Corp|Co|Ltd|L\.P|LP|N\.A|N\.V|S\.A|U\.S|U\.K|No|Dr|Mr|Ms|Mrs|St|vs|e\.g|i\.e)\./g, (m) => m.replace(/\./g, "")).trim();

type Rule = { before?: RegExp; after?: RegExp };
const b = (s: string): Rule => ({ before: new RegExp(`${s}$`, "i") }), a = (s: string): Rule => ({ after: new RegExp(`^${s}`, "i") });
const both = (x: string, y: string): Rule => ({ before: new RegExp(`${x}$`, "i"), after: new RegExp(`^${y}`, "i") });

const RIVAL: readonly Rule[] = [
  b(`\\bcompet(?:e|es|ed|ing)\\b${near(60)}\\b(?:with|against)\\b${near(260)}`),
  b(`\\b(?:competitors?|competition|competing (?:products?|companies|therap\\w+|candidates?|services?|platforms?))\\b${near(140)}\\b${LIKE}${near(260)}`),
  b(`\\b(?:companies|others|firms|providers|manufacturers|banks|players|entities)\\b[^.;:]{0,80}\\b(?:developing|develop|have developed|marketing|offering|that offer|commerciali[sz]ing|have approved)\\b${near(200)}\\b(?:such as|including|include)\\b${near(260)}`),
  b(`\\b(?:companies|others)\\b[^.;:]{0,60}\\binvolved in the development of\\b${near(160)}\\b(?:such as|including)\\b${near(260)}`),
  b(`\\b(?:inhibitors?|products?|therap(?:y|ies)|drugs?|degraders?|agonists?) \\((?:such as|including)\\b${near(120)}`),
  a(`[^;:]{0,460}\\b(?:have stated that they|are (?:also )?(?:developing|attempting to develop)|(?:is|are) (?:a |our )?(?:\\w+ ){0,2}competitors?|compete[sd]? with ${WE}|(?:offer|sell|make|market)s? (?:\\w+ ){0,3}(?:that|which) competes? with (?:ours?|us|the company))\\b`),
  a(`${near(60)}\\b(?:and|or) (?:many |several )?other (?:\\w+ ){0,2}(?:competitors|rivals)\\b`),
];
const CUSTOMER: readonly Rule[] = [
  b(`\\b(?:our|the company['’]s|its|largest|major|significant|key|principal|new|existing) (?:\\w+ ){0,3}(?:customers?|tenants?|clients?|lessees?|purchasers?)\\b${near(30)}(?:such as|including|include[sd]?|like|are|is|was|were|,|\\()${near(120)}`),
  b(`\\b(?:sales|revenues?|shipments|rents?|(?:our|trade|accounts) receivables?|cash proceeds|proceeds) (?:is |are |was |were )?(?:made |earned |received |recognized |derived |due |generated )?(?:to|from)\\b${near(60)}`),
  b(`\\b(?:we|the company|${WE}) (?:also )?(?:sells?|sold|leases?|leased|ships?|shipped|suppl(?:y|ies|ied)|provides?|provided|delivers?|delivered)\\b${near(100)}\\bto\\b${near(30)}`),
  b(`\\b(?:contracts?|orders?|agreements?) (?:\\w+ )?to (?:sell|supply|deliver|provide|ship|lease)\\b${near(80)}\\bto\\b${near(30)}`),
  b(`\\b(?:churn|non-?renewals?|(?:sales|supply|lease|purchase|leasing|rental|gathering|service) volumes?|orders?|purchases|purchase orders?|backlog)\\b${near(70)}\\b(?:by|from|with|of)\\b${near(40)}`),
  b(`\\b(?:leased to|sold to|rented to|purchased by|ordered by|delivered by|volumes delivered by|awarded to us by|awarded by)\\b${near(30)}`),
  a(`(?:(?:,| and) [\\w .&,'’-]{1,90}?)?,? (?:each |together )?(?:accounted for|represented|comprised|contributed|made up|generated)${near(60)}(?:%|percent)${near(60)}\\b(?:revenues?|sales|receivables?|rent\\w*)\\b`),
  a(`${near(60)}\\b(?:is|was|are|were|remains?|as) (?:one of )?(?:our|the company['’]s|its|a) (?:\\w+ ){0,3}(?:customers?|tenants?|clients?|lessees?)\\b`),
  a(`,? (?:our|the company['’]s) (?:\\w+ ){0,2}(?:customer|tenant|client)\\b`),
  a(`(?:['’]s)? (?:has |have )?(?:agreed to (?:purchase|buy|lease)|purchase(?:s|d)|orders?|ordered|(?:cancell?ed|reduced|raised|cut|placed|increased|delayed) (?:its|their)? ?orders?|minimum (?:purchase|volume)|will (?:purchase|buy))\\b${near(80)}\\b(?:from (?:us|the company)|our)\\b`),
  a(`${near(60)}\\b(?:amounts? paid|will depend upon its ability to satisfy its minimum obligations)`), both(`\\bamounts? paid by `, " will depend"),
  b(`\\b(?:capacity purchase|power purchase|offtake|off-take|purchase and sale) agreements? with ${near(40)}`),
  b(`\\b(?:leasing|rental) revenues?\\b${near(160)}\\bwith ${near(20)}`),
  a(`(?:['’]s)? (?:has |have )?(?:stopped|began|started|ceased) (?:buying|selling|carrying|ordering|purchasing)\\b${near(60)}\\bour\\b`),
  a(`${near(40)}\\bpurchase (?:contract|agreement|commitment) with (?:us|the company)\\b`),
];
const SUPPLIER: readonly Rule[] = [
  b(`\\b(?:rel(?:y|ies|ied|iance)|depend(?:s|ed|ent|ence)?) (?:\\w+ ){0,3}(?:up)?on\\b${near(100)}`),
  b(`\\b(?:we|the company|our|${WE})\\b${near(90)}\\b(?:purchas(?:e|es|ed)|buys?|bought|sourc(?:e|es|ed)|obtain(?:s|ed)?|procur(?:e|es|ed)|licen[sc]e(?:s|d)?|leas(?:e|es|ed)|rents?|rented)\\b${near(100)}\\bfrom\\b${near(50)}`),
  b(`\\b(?:supplied|manufactured|provided|hosted|operated|serviced|made|produced|processed|stored|delivered to us) (?:to us |for us )?(?:by|on|through)\\b${near(50)}`),
  b(`\\brun(?:s|ning)? (?:through|on)\\b${near(20)}`),
  b(`\\b(?:our|the company['’]s|sole|key|principal|third[- ]party|largest) (?:\\w+ ){0,3}(?:suppliers?|vendors?|manufacturers?|cloud providers?|platform providers?|service providers?|providers?)\\b${near(30)}(?:such as|including|include[sd]?|like|are|is|was|were|,|\\()${near(120)}`),
  b(`\\bplatform providers such as\\b${near(60)}`),
  a(`${near(60)}\\b(?:is|was|are|were|remains?|as) (?:one of )?(?:our|the company['’]s|its|a) (?:\\w+ ){0,3}(?:suppliers?|vendors?|manufacturers?|providers?)\\b`),
  a(`,? (?:our|the company['’]s) (?:\\w+ ){0,3}(?:supplier|vendor|manufacturer|provider)\\b`),
  a(`,?(?: \\w+)? (?:supplies|manufactures|provides|hosts) (?:us|the company|our|to us)\\b`),
  b(`\\b(?:available (?:only )?from|only source|sole source)\\b${near(40)}`),
  a(`(?:['’]s)? (?:has |have )?(?:delayed|stopped|began|resumed|cut|reduced) (?:its |the )?(?:deliver(?:y|ies)|shipments?|suppl(?:y|ies))\\b${near(40)}\\bto (?:us|our|the company)\\b`),
];
const PARTNER: readonly Rule[] = [
  b(`\\b(?:collaborat\\w+|joint ventures?|partner(?:ed|ing|ships?)?|alliances?|teamed|co-?(?:develop\\w*|commerciali[sz]\\w*|promot\\w*))\\b${near(110)}\\b(?:with|between|among|by and between|of)\\b${near(70)}`),
  b(`\\b(?:our|the company['’]s|its) (?:\\w+ ){0,3}(?:partners?|collaborators?|licensees?|licensors?)\\b${near(25)}(?:such as|including|like|are|is|,|\\(|\\s)${near(80)}`),
  b(`\\blicen[sc](?:e|ed|es|ing)\\b${near(90)}\\b(?:to|with|from)\\b${near(40)}`),
  b(`\\b(?:milestones?|royalt(?:y|ies)|upfront|up-front)\\b(?: \\w+){0,4} (?:from|by|to|under(?: the| our)?)\\b${near(40)}`),
  b(`\\bcommitment from ${near(20)}`),
  a(`(?:,? Inc|,? Corporation|,? plc|,? AG)?,? (?:collaboration|joint venture|licen[sc]e|alliance|partnership|co-?development|option)(?: and \\w+)? (?:agreement|with|partner)`),
  a(`${near(120)}\\bgranted (?:us|the company)\\b${near(80)}\\blicen[sc]e`),
  a(`${near(200)}\\b(?:our (?:strategic )?collaboration|co-?develop|the collaboration|joint venture)\\b`),
  b(`\\b(?:franchise|management|joint operating|operating|co-?marketing|distribution|co-?brand\\w*|commercial) agreements? with ${near(40)}`),
  both(`\\b(?:collaboration|licen[sc]e)(?: and \\w+)? revenues?\\b[^;]{0,200}`, ` agreement`),
  b(`\\binterest in\\b${near(80)}\\boperated by ${near(20)}`),
  b(`\\b(?:renewed|extended|expanded) (?:our|the|its) (?:\\w+ ){0,3}agreement with ${near(20)}`),
];
const RULES: ReadonlyArray<readonly [Tie, readonly Rule[]]> = [["rival", RIVAL], ["partner", PARTNER], ["customer", CUSTOMER], ["supplier", SUPPLIER]];

/** Lenders, sellers of shares, mergers, courts, people, prices and lists of others: none of the four. */
const LENDER = /\b(?:credit (?:agreement|facility|and guarant\w+)|administrative agent|collateral agent|lenders?|(?:term|revolver|equipment) loans?|revolving|revolver|sales agents?|distribution agent|underwriters?|letters? of credit|notes due|indenture|trustee|loan and security|swap|hedg\w+|repurchase agreement|warehouse (?:line|facility))\b/i;
const DEAL = /\b(?:merger|merge|asset purchase|stock purchase|spin-?off|divest\w*|tender offer|acquisition of|acquired (?:by|from)|acquire all|business combination|purchase price)\b/i;
const COURT = /\b(?:court|plaintiffs?|defendants?|lawsuit|complaint|litigation|infring\w+|CFPB|jury|settle(?:d|ment) with)\b/i;
const PERSON = /\b(?:Mr|Ms|Mrs|Dr) [A-Z]|\b(?:served (?:as|on|in)|serves (?:as|on)|director of|board of directors of|vice president|chief \w+ officer (?:of|at)|prior to joining|career|worked (?:at|for))\b/;
const PAPERS = /\b(?:credit ratings?|rated by|index|per share|closing price|beneficial(?:ly)? own\w*|shares of common stock (?:held|owned)|fair value|investments? in|securities of|convertible notes)\b/i;
/** "The USPS' largest customers": somebody else's. */
const THEIRS = /\b(?!Company['’]|Partnership['’]|Trust['’])[A-Z][\w&]+(?:['’]s|[sS]?['’]) (?:\w+ ){0,3}(?:customers?|suppliers?|partners?|competitors?|tenants?|clients?)\b/;
const COULD = /\b(?:[Ii]f|could|might|may|would|should|[Ii]n the event|[Pp]otential(?:ly)?|[Uu]nless|[Ww]hether|[Nn]o assurance|depend(?:s|ent)? (?:up)?on|ability to|expect(?:s|ed)? to|[Aa]ny (?:loss|termination|reduction))\b/;

const hit = (r: Rule, before: string, after: string) => (!r.before || r.before.test(before)) && (!r.after || r.after.test(after));

const LESS = /\b(?:(?:agreement|contract|collaboration|partnership) (?:was |has )?ended|stopped|ended its|terminat(?:ed|ion)|non-?renewals?|not (?:to )?(?:renew|proceed)\w*|churn|cancel(?:l?ed|l?ations?)|ended (?:our|its|the)|loss of|lost|bankruptcy|in dispute|breach(?:ed)?|ceased?|discontinued|w(?:ound|inding|ind) down|expired|delay(?:ed|s)?|lower (?:\w+ ){0,4}(?:volumes?|sales|revenues?|orders?|purchases|demand|rent))\b/i;
const FELL = /\b(?:sales|revenues?|volumes?|orders|purchases|rent)\b[^.;]{0,50}\b(?:decreas(?:e|ed)|declin(?:e|ed)|fell|dropped|reduced)\b|\b(?:decreas(?:e|ed)|declin(?:e|ed)|reduction) (?:of [^.;]{0,30})?(?:in|by) (?:\w+ ){0,4}(?:sales|revenues?|volumes?|orders|purchases|rent)\b/i;
const MORE = /\b(?:entered into|signed|expand(?:s|ed)|extend(?:s|ed)|renewed|awarded|launched|new (?:\w+ ){0,2}(?:agreement|contract|customer|order|joint venture|collaboration|partnership|lease)|higher (?:\w+ ){0,4}(?:volumes?|sales|revenues?|orders?|purchases|demand|rent))\b/i;
const ROSE = /\b(?:sales|revenues?|volumes?|orders|purchases|rent)\b[^.;]{0,50}\b(?:increas(?:e|ed)|grew|rose)\b|\bincreas(?:e|ed) (?:of [^.;]{0,30})?(?:in|by) (?:\w+ ){0,4}(?:sales|revenues?|volumes?|orders|purchases|rent)\b/i;

/** Each place where the name stands is tried, first to last; anything unclear is nothing. */
export function tieWith(sentence: string, name: string): Said {
  for (let at = sentence.indexOf(name); at >= 0 && name; at = sentence.indexOf(name, at + name.length)) { const got = tieAt(sentence, name, at); if (got.tie) return got; }
  return NOTHING;
}
function tieAt(sentence: string, name: string, at: number): Said {
  const before = `${tidy(sentence.slice(0, at))} `, after = ` ${tidy(sentence.slice(at + name.length))}`.replace(/^ (?=[,;.)’'])/, "").replace(/^,? (?:Inc|Corp|Corporation|Co|Company|Ltd|Limited|plc|AG|LLC|LP|NA)\b/, ""), whole = `${before}${name}${after}`;
  if (PERSON.test(whole) || COURT.test(whole) || PAPERS.test(whole)) return NOTHING;
  const found = RULES.filter(([, rules]) => rules.some((r) => hit(r, before, after))).map(([t]) => t);
  if (!found.length) return NOTHING;
  // A bank as lender and a merger stay out, unless the sentence speaks of developing or selling together.
  if (LENDER.test(whole) || (DEAL.test(whole) && !found.includes("partner"))) return NOTHING;
  if (THEIRS.test(before.slice(-160)) && !found.includes("rival")) return NOTHING;
  const tie = found.includes("rival") ? (found.length === 1 || !/\b(?:agreement|our customers?|our suppliers?|revenues? from)\b/i.test(whole) ? "rival" : null) : found.includes("partner") ? "partner" : found.length === 1 ? found[0]! : null;
  if (!tie) return NOTHING;
  // What got better or worse is read beside the name only: a long sentence tells of other things too.
  const by = `${before.slice(-180)}${name}${after.slice(0, 180)}`;
  if (tie === "rival" || COULD.test(by)) return { tie, turn: null };
  const worse = LESS.test(by) || FELL.test(by), better = MORE.test(by) || ROSE.test(by);
  return { tie, turn: worse === better ? null : worse ? "worse" : "better" };
}
