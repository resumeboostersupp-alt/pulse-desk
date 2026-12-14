// Written by scripts/bb-squeeze-results-ts.mjs from the models6 Actions run 49216619720 (scripts/backtest-bb-squeeze.mjs,
// register 2026-12-14-bb-squeeze-expansion-history and 2026-12-14-bb-squeeze-direction-history). Do not edit by hand.
export const bbExpansionResults = {
 "registerId": "2026-12-14-bb-squeeze-expansion-history",
 "actionsRun": 49216619720,
 "commit": "c724d96025a605cf5bfcda2c27a0054192b6790b",
 "data": {
  "files": 3899,
  "dataHash": "14a4413709c1e34e1729d3ec618611e5d82cde85b589ca956f82b49e014be114",
  "used": 2363,
  "unreadable": 181,
  "cutoff": "2026-12-01"
 },
 "members": [
  {
   "id": "2026-12-14-bb-squeeze-expansion-history",
   "member": "h=5",
   "clears": true,
   "pHeld": 0,
   "pAdj": 0,
   "pass": true
  },
  {
   "id": "2026-12-14-bb-squeeze-expansion-history",
   "member": "h=10",
   "clears": true,
   "pHeld": 0,
   "pAdj": 0,
   "pass": true
  },
  {
   "id": "2026-12-14-bb-squeeze-expansion-history",
   "member": "h=20",
   "clears": true,
   "pHeld": 1.3322676295501878e-15,
   "pAdj": 1.7763568394002505e-15,
   "pass": true
  }
 ],
 "expansion": [
  {
   "h": 5,
   "dev": {
    "dates": 97,
    "squeeze": 34354,
    "other": 96244,
    "cells": 969,
    "meanD": 0.13869945540055606,
    "t": 9.08924286153246,
    "ratio": 1.2436151642863267,
    "unscaledSqueeze": 0.035175765181192586,
    "unscaledOther": 0.03585290898836957,
    "byYear": {
     "2023": {
      "dates": 50,
      "meanD": 0.10744977754311752
     },
     "2024": {
      "dates": 47,
      "meanD": 0.17194379354676725
     }
    }
   },
   "held": {
    "dates": 99,
    "squeeze": 28665,
    "other": 131045,
    "cells": 979,
    "meanD": 0.14547427443184305,
    "t": 12.872405271107528,
    "ratio": 1.25776808597074,
    "unscaledSqueeze": 0.04069011415280237,
    "unscaledOther": 0.043019539971154146,
    "byYear": {
     "2024": {
      "dates": 4,
      "meanD": 0.15931168454089256
     },
     "2025": {
      "dates": 50,
      "meanD": 0.1439000169527854
     },
     "2026": {
      "dates": 45,
      "meanD": 0.14599345739888056
     }
    }
   },
   "pHeld": 0
  },
  {
   "h": 10,
   "dev": {
    "dates": 49,
    "squeeze": 17486,
    "other": 48424,
    "cells": 489,
    "meanD": 0.1267110199711609,
    "t": 8.531561768545783,
    "ratio": 1.2557664816199638,
    "unscaledSqueeze": 0.050851853885795474,
    "unscaledOther": 0.051621232895061576,
    "byYear": {
     "2023": {
      "dates": 25,
      "meanD": 0.09872327741764007
     },
     "2024": {
      "dates": 24,
      "meanD": 0.15586491846441178
     }
    }
   },
   "held": {
    "dates": 49,
    "squeeze": 14613,
    "other": 64688,
    "cells": 486,
    "meanD": 0.14310395932757417,
    "t": 11.306998016624167,
    "ratio": 1.2841537809548893,
    "unscaledSqueeze": 0.05787078166098424,
    "unscaledOther": 0.05938331072054379,
    "byYear": {
     "2024": {
      "dates": 2,
      "meanD": 0.12420945933980393
     },
     "2025": {
      "dates": 25,
      "meanD": 0.15366213512427662
     },
     "2026": {
      "dates": 22,
      "meanD": 0.1328237141029368
     }
    }
   },
   "pHeld": 0
  },
  {
   "h": 20,
   "dev": {
    "dates": 25,
    "squeeze": 9209,
    "other": 24351,
    "cells": 249,
    "meanD": 0.12568537054996104,
    "t": 6.384372811747412,
    "ratio": 1.2669573460132326,
    "unscaledSqueeze": 0.07611783863744252,
    "unscaledOther": 0.07567812880547599,
    "byYear": {
     "2023": {
      "dates": 13,
      "meanD": 0.08498370109047076
     },
     "2024": {
      "dates": 12,
      "meanD": 0.1697788457977422
     }
    }
   },
   "held": {
    "dates": 24,
    "squeeze": 7050,
    "other": 31773,
    "cells": 238,
    "meanD": 0.15388065789019648,
    "t": 7.911360787379715,
    "ratio": 1.3103063808497382,
    "unscaledSqueeze": 0.08473484369348824,
    "unscaledOther": 0.08525038132372312,
    "byYear": {
     "2024": {
      "dates": 1,
      "meanD": 0.09292898682059866
     },
     "2025": {
      "dates": 12,
      "meanD": 0.19549819991300169
     },
     "2026": {
      "dates": 11,
      "meanD": 0.11402076396255421
     }
    }
   },
   "pHeld": 1.3322676295501878e-15
  }
 ],
 "sectors": {
  "dev": {
   "Basic Materials": {
    "squeezes": 3517,
    "eligible": 14598,
    "share": 0.2409
   },
   "Consumer Discretionary": {
    "squeezes": 39406,
    "eligible": 148579,
    "share": 0.2652
   },
   "Consumer Staples": {
    "squeezes": 5255,
    "eligible": 21522,
    "share": 0.2442
   },
   "Energy": {
    "squeezes": 9428,
    "eligible": 32224,
    "share": 0.2926
   },
   "Finance": {
    "squeezes": 22486,
    "eligible": 87013,
    "share": 0.2584
   },
   "Health Care": {
    "squeezes": 17046,
    "eligible": 69817,
    "share": 0.2442
   },
   "Industrials": {
    "squeezes": 25052,
    "eligible": 97684,
    "share": 0.2565
   },
   "Miscellaneous": {
    "squeezes": 1181,
    "eligible": 4443,
    "share": 0.2658
   },
   "Other": {
    "squeezes": 324,
    "eligible": 966,
    "share": 0.3354
   },
   "Real Estate": {
    "squeezes": 10092,
    "eligible": 36873,
    "share": 0.2737
   },
   "Technology": {
    "squeezes": 27116,
    "eligible": 98247,
    "share": 0.276
   },
   "Telecommunications": {
    "squeezes": 1932,
    "eligible": 7866,
    "share": 0.2456
   },
   "Utilities": {
    "squeezes": 8107,
    "eligible": 31091,
    "share": 0.2608
   }
  },
  "held": {
   "Basic Materials": {
    "squeezes": 3827,
    "eligible": 21796,
    "share": 0.1756
   },
   "Consumer Discretionary": {
    "squeezes": 31986,
    "eligible": 180668,
    "share": 0.177
   },
   "Consumer Staples": {
    "squeezes": 3562,
    "eligible": 23842,
    "share": 0.1494
   },
   "Energy": {
    "squeezes": 6215,
    "eligible": 36068,
    "share": 0.1723
   },
   "Finance": {
    "squeezes": 25818,
    "eligible": 123405,
    "share": 0.2092
   },
   "Health Care": {
    "squeezes": 16977,
    "eligible": 89856,
    "share": 0.1889
   },
   "Industrials": {
    "squeezes": 20460,
    "eligible": 122079,
    "share": 0.1676
   },
   "Miscellaneous": {
    "squeezes": 1030,
    "eligible": 5663,
    "share": 0.1819
   },
   "Other": {
    "squeezes": 439,
    "eligible": 2378,
    "share": 0.1846
   },
   "Real Estate": {
    "squeezes": 9179,
    "eligible": 46211,
    "share": 0.1986
   },
   "Technology": {
    "squeezes": 18278,
    "eligible": 116776,
    "share": 0.1565
   },
   "Telecommunications": {
    "squeezes": 1547,
    "eligible": 10647,
    "share": 0.1453
   },
   "Utilities": {
    "squeezes": 7099,
    "eligible": 38145,
    "share": 0.1861
   }
  }
 },
 "reportRun": 49217371269
};

export const bbDirectionResults = {
 "registerId": "2026-12-14-bb-squeeze-direction-history",
 "actionsRun": 49216619720,
 "commit": "c724d96025a605cf5bfcda2c27a0054192b6790b",
 "data": {
  "files": 3899,
  "dataHash": "14a4413709c1e34e1729d3ec618611e5d82cde85b589ca956f82b49e014be114",
  "used": 2363,
  "unreadable": 181,
  "cutoff": "2026-12-01"
 },
 "members": [
  {
   "id": "2026-12-14-bb-squeeze-direction-history",
   "member": "H=10",
   "clears": false,
   "pHeld": 0.9940961317614209,
   "pAdj": 0.9940961317614209,
   "pass": false
  }
 ],
 "direction": {
  "hold": 10,
  "dev": {
   "filtered": {
    "trades": 5435,
    "weeks": 101,
    "hit": 0.49015639374425024,
    "meanNet": -0.0008451448822016468,
    "meanExcess": -0.007866094333441032,
    "weeklyMean": -0.008966232513614369,
    "t": -3.4677130395357016,
    "worstRun": -0.9906196888511366
   },
   "unfiltered": {
    "trades": 9270,
    "weeks": 101,
    "hit": 0.4913700107874865,
    "meanNet": -0.00011789425128839675,
    "meanExcess": -0.006665396132509408,
    "weeklyMean": -0.009432318319202618,
    "t": -3.963295314613789,
    "worstRun": -0.9720570242972179
   },
   "diff": {
    "weeks": 101,
    "mean": 0.00046608580558825277,
    "t": 0.3918305171221451
   },
   "random": {
    "mean": -0.00651072253198516,
    "shareAtOrAbove": 0.95
   },
   "byYear": {
    "2022": {
     "trades": 7,
     "weeks": 1,
     "hit": 0.5714285714285714,
     "meanNet": 0.035544738954903225,
     "meanExcess": -0.0045671681435957645,
     "weeklyMean": -0.0045671681435957645,
     "t": null,
     "worstRun": -0.0045671681435957645
    },
    "2023": {
     "trades": 2825,
     "weeks": 52,
     "hit": 0.4647787610619469,
     "meanNet": -0.005548239236902788,
     "meanExcess": -0.011897025050188366,
     "weeklyMean": -0.010572935459952288,
     "t": -3.8251771205220026,
     "worstRun": -0.549792643917519
    },
    "2024": {
     "trades": 2603,
     "weeks": 48,
     "hit": 0.517479830964272,
     "meanNet": 0.004161198707952389,
     "meanExcess": -0.003500252308284621,
     "weeklyMean": -0.007317284829457004,
     "t": -1.6450532514481682,
     "worstRun": -0.4362598767900217
    }
   },
   "byRegime": {
    "spyAbove200": {
     "trades": 4961,
     "weeks": 99,
     "hit": 0.47409796412013705,
     "meanNet": -0.002837319793228714,
     "meanExcess": -0.007586081472124705,
     "weeklyMean": -0.008996716568423182,
     "t": -3.395941801762818,
     "worstRun": -0.9757051452499804
    },
    "spyBelow200": {
     "trades": 474,
     "weeks": 9,
     "hit": 0.6582278481012658,
     "meanNet": 0.02000544527308372,
     "meanExcess": -0.010796777466332,
     "weeklyMean": -0.01712239934779261,
     "t": -2.2007423344653025,
     "worstRun": -0.1541015941301335
    }
   }
  },
  "held": {
   "filtered": {
    "trades": 5080,
    "weeks": 102,
    "hit": 0.494488188976378,
    "meanNet": 0.0009223774289494868,
    "meanExcess": -0.0031677312331137453,
    "weeklyMean": -0.008312979495677874,
    "t": -2.517839834254138,
    "worstRun": -0.9041587524717728
   },
   "unfiltered": {
    "trades": 8887,
    "weeks": 102,
    "hit": 0.4858782491279397,
    "meanNet": 0.0006925948734135704,
    "meanExcess": -0.0031774014258021763,
    "weeklyMean": -0.007827294201960738,
    "t": -2.6087629095697222,
    "worstRun": -0.8914893439206657
   },
   "diff": {
    "weeks": 102,
    "mean": -0.00048568529371713934,
    "t": -0.33020834980207137
   },
   "random": {
    "mean": -0.005010670623355155,
    "shareAtOrAbove": 0.045
   },
   "byYear": {
    "2024": {
     "trades": 74,
     "weeks": 5,
     "hit": 0.28378378378378377,
     "meanNet": -0.029039860481387424,
     "meanExcess": -0.012159750956431618,
     "weeklyMean": 0.013873347914011753,
     "t": 0.48154080581478853,
     "worstRun": -0.08124774417051571
    },
    "2025": {
     "trades": 2557,
     "weeks": 53,
     "hit": 0.4974579585451701,
     "meanNet": 0.0020826856717917116,
     "meanExcess": -0.0033002010297848083,
     "weeklyMean": -0.005903504509513803,
     "t": -1.772615020134681,
     "worstRun": -0.3871996181443565
    },
    "2026": {
     "trades": 2449,
     "weeks": 46,
     "hit": 0.4977541853817885,
     "meanNet": 0.0006162514299365882,
     "meanExcess": -0.0027577129686737756,
     "weeklyMean": -0.008905921103167277,
     "t": -1.405255807249688,
     "worstRun": -0.660202478465766
    }
   },
   "byRegime": {
    "spyAbove200": {
     "trades": 4858,
     "weeks": 92,
     "hit": 0.49053108275010293,
     "meanNet": 0.00018038340136957738,
     "meanExcess": -0.002982970098622509,
     "weeklyMean": -0.0075685256841397435,
     "t": -2.174190161341119,
     "worstRun": -0.7525392068534861
    },
    "spyBelow200": {
     "trades": 222,
     "weeks": 13,
     "hit": 0.581081081081081,
     "meanNet": 0.017159345834279492,
     "meanExcess": -0.007210837500494125,
     "weeklyMean": -0.014397662152204395,
     "t": -1.8781379633233763,
     "worstRun": -0.22255283535865444
    }
   }
  },
  "pHeld": 0.9940961317614209
 },
 "reported20": {
  "hold": 20,
  "dev": {
   "filtered": {
    "trades": 5435,
    "weeks": 101,
    "hit": 0.509475620975161,
    "meanNet": 0.004301450234707795,
    "meanExcess": -0.011494018589462184,
    "weeklyMean": -0.011952255377431928,
    "t": -3.0748190959877255,
    "worstRun": -1.3062410073955668
   },
   "unfiltered": {
    "trades": 9270,
    "weeks": 101,
    "hit": 0.5,
    "meanNet": 0.0038738444218437435,
    "meanExcess": -0.00935769854893377,
    "weeklyMean": -0.01115747295711284,
    "t": -3.0876249366910935,
    "worstRun": -1.1703903377473928
   },
   "diff": {
    "weeks": 101,
    "mean": -0.0007947824203190909,
    "t": -0.41065442312261397
   },
   "random": {
    "mean": null,
    "shareAtOrAbove": null
   },
   "byYear": {
    "2022": {
     "trades": 7,
     "weeks": 1,
     "hit": 0.7142857142857143,
     "meanNet": 0.0606870661770215,
     "meanExcess": -0.0022003086919682685,
     "weeklyMean": -0.0022003086919682685,
     "t": null,
     "worstRun": -0.0022003086919682685
    },
    "2023": {
     "trades": 2825,
     "weeks": 52,
     "hit": 0.4704424778761062,
     "meanNet": -0.0026720546985806843,
     "meanExcess": -0.017048991618000903,
     "weeklyMean": -0.01429395721163684,
     "t": -3.181524088433432,
     "worstRun": -0.7432857750051156
    },
    "2024": {
     "trades": 2603,
     "weeks": 48,
     "hit": 0.5512869765655013,
     "meanNet": 0.011718066494770727,
     "meanExcess": -0.005490275663476952,
     "weeklyMean": -0.009618577279657108,
     "t": -1.489573605963098,
     "worstRun": -0.560754923698483
    }
   },
   "byRegime": {
    "spyAbove200": {
     "trades": 4961,
     "weeks": 99,
     "hit": 0.492642612376537,
     "meanNet": 0.0006334430053904183,
     "meanExcess": -0.011040966192167469,
     "weeklyMean": -0.012213157948248756,
     "t": -3.0488262693284085,
     "worstRun": -1.308165851151569
    },
    "spyBelow200": {
     "trades": 474,
     "weeks": 9,
     "hit": 0.6856540084388185,
     "meanNet": 0.042691711552521175,
     "meanExcess": -0.016235775853131247,
     "weeklyMean": -0.02854116958748289,
     "t": -2.049103167348991,
     "worstRun": -0.27752307322507797
    }
   }
  },
  "held": {
   "filtered": {
    "trades": 4972,
    "weeks": 100,
    "hit": 0.499195494770716,
    "meanNet": 0.0035328039371472944,
    "meanExcess": -0.004268873450847911,
    "weeklyMean": -0.009347841825431214,
    "t": -1.8232561893525634,
    "worstRun": -1.0665757505543139
   },
   "unfiltered": {
    "trades": 8698,
    "weeks": 100,
    "hit": 0.501954472292481,
    "meanNet": 0.001980518533063441,
    "meanExcess": -0.004875134729839724,
    "weeklyMean": -0.008176962568507463,
    "t": -1.728415015840291,
    "worstRun": -1.0507379112258
   },
   "diff": {
    "weeks": 100,
    "mean": -0.001170879256923752,
    "t": -0.44764432783408514
   },
   "random": {
    "mean": null,
    "shareAtOrAbove": null
   },
   "byYear": {
    "2024": {
     "trades": 74,
     "weeks": 5,
     "hit": 0.3108108108108108,
     "meanNet": -0.01644130437892034,
     "meanExcess": -0.0014914237140074096,
     "weeklyMean": -0.008432667469863186,
     "t": -1.4906679056938124,
     "worstRun": -0.05483605772064823
    },
    "2025": {
     "trades": 2557,
     "weeks": 53,
     "hit": 0.5146656237778647,
     "meanNet": 0.007320808235357873,
     "meanExcess": -0.004531821752789744,
     "weeklyMean": -0.005059930966206394,
     "t": -0.9034768953631105,
     "worstRun": -0.45993558341650437
    },
    "2026": {
     "trades": 2341,
     "weeks": 44,
     "hit": 0.4882528833831696,
     "meanNet": 0.000026677078909184883,
     "meanExcess": -0.004069459726995277,
     "weeklyMean": -0.012761135028046704,
     "t": -1.3258611413108516,
     "worstRun": -0.9330970375916585
    }
   },
   "byRegime": {
    "spyAbove200": {
     "trades": 4750,
     "weeks": 90,
     "hit": 0.49557894736842106,
     "meanNet": 0.001677730172281036,
     "meanExcess": -0.00420750597742118,
     "weeklyMean": -0.008471166421180294,
     "t": -1.5852997046319537,
     "worstRun": -0.9069732592160783
    },
    "spyBelow200": {
     "trades": 222,
     "weeks": 13,
     "hit": 0.5765765765765766,
     "meanNet": 0.04322469755478112,
     "meanExcess": -0.005581916238131602,
     "weeklyMean": -0.019687974470366323,
     "t": -1.5661568442264409,
     "worstRun": -0.3257107213509634
    }
   }
  },
  "pHeld": 0.9658677584537483
 },
 "earningsInsideHold": {
  "calendarDays": 1484,
  "hold": 10,
  "dev": {
   "trades": 5435,
   "withReport": 932,
   "covered": 5392,
   "share": 0.1715
  },
  "held": {
   "trades": 5080,
   "withReport": 908,
   "covered": 5043,
   "share": 0.1787
  },
  "caveat": "A trade counts as having a report inside its hold when the saved Nasdaq calendar lists the symbol on a day from entry to exit; days the calendar was not saved count as no report, so the share is a floor."
 },
 "reportRun": 49217371269
};

export const bbSqueezeRegisterHash = "e5769a0c6433e5d7349f07ff5ef25c128908b334b7091f18c19476f02bf7b066";
