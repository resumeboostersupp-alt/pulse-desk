// sent1: companies people call by one word, and the listing that word means. In a headline of the financial press a lone
// "Robert" or "chip" is rarely a company; in a post it nearly always is not: on the first 200 pairs read by hand
// (research/sent/match-first.json) most wrong ones were a company's first word used as a word. So in posts a lone word
// names a company only if it stands here. Every other company needs its full name, "$TICKER" or "(TICKER)".
// Left out on purpose, because the word means something else too often: Target, Block, Square, Snap, Gap, Shell, Chase,
// Delta, Root, Match, Carnival, Progressive, Unity.
export const KNOWN: Readonly<Record<string, string>> = Object.fromEntries((
  "Apple:AAPL Microsoft:MSFT Nvidia:NVDA Amazon:AMZN Google:GOOGL Alphabet:GOOGL Meta:META Facebook:META Tesla:TSLA Broadcom:AVGO Oracle:ORCL Netflix:NFLX " +
  "Intel:INTC AMD:AMD IBM:IBM Qualcomm:QCOM Micron:MU Cisco:CSCO Adobe:ADBE Salesforce:CRM Palantir:PLTR Snowflake:SNOW Cloudflare:NET CrowdStrike:CRWD Fortinet:FTNT Zscaler:ZS Okta:OKTA " +
  "Shopify:SHOP PayPal:PYPL Coinbase:COIN Robinhood:HOOD MicroStrategy:MSTR Spotify:SPOT Roblox:RBLX Reddit:RDDT Pinterest:PINS Airbnb:ABNB Uber:UBER Lyft:LYFT DoorDash:DASH eBay:EBAY Etsy:ETSY " +
  "Boeing:BA Lockheed:LMT Raytheon:RTX Northrop:NOC Caterpillar:CAT Deere:DE Ford:F GM:GM Rivian:RIVN Lucid:LCID Stellantis:STLA Toyota:TM Honda:HMC Ferrari:RACE Nio:NIO " +
  "Exxon:XOM ExxonMobil:XOM Chevron:CVX ConocoPhillips:COP Halliburton:HAL Schlumberger:SLB BP:BP Ecopetrol:EC Petrobras:PBR " +
  "Walmart:WMT Costco:COST Kroger:KR Nike:NKE Lululemon:LULU Starbucks:SBUX McDonald's:MCD Chipotle:CMG PepsiCo:PEP Pepsi:PEP Coca-Cola:KO Disney:DIS Comcast:CMCSA Verizon:VZ Hasbro:HAS Mattel:MAT GameStop:GME " +
  "Pfizer:PFE Moderna:MRNA Merck:MRK AbbVie:ABBV Amgen:AMGN Biogen:BIIB Regeneron:REGN Gilead:GILD UnitedHealth:UNH Medtronic:MDT Novartis:NVS AstraZeneca:AZN Sanofi:SNY GSK:GSK " +
  "JPMorgan:JPM Citigroup:C Goldman:GS BlackRock:BLK Visa:V Mastercard:MA Blackstone:BX Schwab:SCHW Barclays:BCS HSBC:HSBC UBS:UBS " +
  "Alibaba:BABA Baidu:BIDU PDD:PDD TSMC:TSM ASML:ASML Sony:SONY SAP:SAP Nokia:NOK Ericsson:ERIC Arm:ARM Dell:DELL Supermicro:SMCI SanDisk:SNDK Seagate:STX Zillow:Z Zoom:ZM Dropbox:DBX Duolingo:DUOL Peloton:PTON " +
  "Anthropic:ANT SpaceX:SPCX FedEx:FDX UPS:UPS Nasdaq:NDAQ"
).split(" ").map((x) => x.split(":") as [string, string]));
