// The squeeze watch's tallies are stamped with a day ("as of"); that day is New York's (dataaudit6 G3). The UTC date
// read "as of" tomorrow from 19:00 or 20:00 New York time every evening. The verdict dates (endDay 2027-12-31) are
// New York days too, so nothing already judged changes; no scored input is touched.
import { newYorkNow } from "./nyse-calendar.ts";

export const nyTallyDay = (now: Date): string => newYorkNow(now.getTime()).day;
