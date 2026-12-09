// Owner, 2026-12-09, asked whether the site is commercial: "Personal non commercial". So sources whose free plans are
// for personal or non-commercial use may be read under those terms. If the site ever takes payment, carries
// advertising or gains paying users, set SITE_NONCOMMERCIAL=0 on the host: every reader whose licence depends on this
// answer switches off at once. Server-side only (it reads the environment).
export const SITE_NONCOMMERCIAL = process.env.SITE_NONCOMMERCIAL !== "0";
