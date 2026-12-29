# algo19: written before any row was counted (2026-12-29)

**The question.** Once a week, which of at most 20 fixed kinds of contract is our own chance weakest in against the price, and is it
still weak on later days?

**Free** means the contract sits in no open forward test, on either side of it: tests of the price (price bands, wide quotes, late
drift, trade tapes; the rule of algo15 and algo18) and tests of our own chance (Weather rows made from 12-15, Props and Climate from
12-23 06:00Z). The first stored row counts, but one later row inside a test's dates takes the whole contract out.

**Floors, from made-up days only** (`made-up.json`). With 30 due days (18 to name, 12 to check) a gap as large as Weather's is named
in 71% of scans and holds in 64%; a station as weak as Chicago looks is named in 18%. So 30 due days with 5 contracts each is the
least a slice needs, and fewer than 5 open slices of 20 is no scan.

**Expected.** Too few. Judged: about 1,150 Weather contracts on 30 days, 3,900 Props on 19, 30 Climate on 2. In no open test of our
own chance: about 14 Weather days and 15 Props days. In no open test at all: under 100 contracts, no slice open.

**If so,** the round stops at the register entry and these counts. No floor moves and no result is read.
