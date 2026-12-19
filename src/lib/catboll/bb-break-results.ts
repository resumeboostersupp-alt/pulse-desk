// Copied from the artifact of the catboll Actions run 50512704260 (scripts/backtest-catboll-bb-break.mjs, register
// 2026-12-19-catboll-squeeze-volume-break-history, commit e6c7e7f7). Run once; do not edit by hand or re-run with other
// settings (the entry's kill clause).
export const bbBreakResults = {
 "registerId": "2026-12-19-catboll-squeeze-volume-break-history",
 "actionsRun": 50512704260,
 "registerHash": "b8f3de07a22536b833828963e4b98d928d5861f40699fb3db4e299b8fd644678",
 "data": {
  "files": 3899,
  "dataHash": "14a4413709c1e34e1729d3ec618611e5d82cde85b589ca956f82b49e014be114",
  "used": 2363,
  "unreadable": 181,
  "cutoff": "2026-12-01"
 },
 "commit": "e6c7e7f74d7b7c9f3a437c90230c724612df0e59",
 "ranAt": "2026-12-19T16:45:00.860Z",
 "verdict": "NO EDGE",
 "judged": {
  "hold": 10,
  "dev": {
   "filtered": {
    "trades": 2100,
    "weeks": 100,
    "hit": 0.4942857142857143,
    "meanNet": 0.0014855406292304473,
    "meanExcess": -0.006833114006594806,
    "weeklyMean": -0.009611265384587446,
    "t": -2.4486014525626447,
    "worstRun": -1.0634321966347706
   },
   "unfiltered": {
    "trades": 5435,
    "weeks": 101,
    "hit": 0.49015639374425024,
    "meanNet": -0.0008451448822016468,
    "meanExcess": -0.007866094333441032,
    "weeklyMean": -0.008966232513614369,
    "t": -3.4677130395357016,
    "worstRun": -0.9906196888511366
   },
   "diff": {
    "weeks": 100,
    "mean": -0.0006010422272728944,
    "t": -0.24914872558954895
   },
   "random": {
    "mean": -0.0077875330885913314,
    "shareAtOrAbove": 0.275
   },
   "byYear": {
    "2023": {
     "trades": 1043,
     "weeks": 52,
     "hit": 0.43528283796740175,
     "meanNet": -0.008103282718620208,
     "meanExcess": -0.01226124762571093,
     "weeklyMean": -0.013731035546030347,
     "t": -2.5984563203779794,
     "worstRun": -0.7140138483935781
    },
    "2024": {
     "trades": 1057,
     "weeks": 48,
     "hit": 0.5525070955534531,
     "meanNet": 0.010947359694328099,
     "meanExcess": -0.0014768761970034062,
     "weeklyMean": -0.0051481810430243045,
     "t": -0.9709437730864622,
     "worstRun": -0.3494183482411926
    }
   },
   "byRegime": {
    "spyAbove200": {
     "trades": 1975,
     "weeks": 99,
     "hit": 0.4810126582278481,
     "meanNet": -0.00013953307870325464,
     "meanExcess": -0.006655300730933225,
     "weeklyMean": -0.010145983333249302,
     "t": -2.5317278842644484,
     "worstRun": -1.106758008167707
    },
    "spyBelow200": {
     "trades": 125,
     "weeks": 8,
     "hit": 0.704,
     "meanNet": 0.027161705214582766,
     "meanExcess": -0.009642563762047765,
     "weeklyMean": -0.016057130135697425,
     "t": -1.9880826723724447,
     "worstRun": -0.1296478003006572
    }
   }
  },
  "held": {
   "filtered": {
    "trades": 1919,
    "weeks": 101,
    "hit": 0.47159979155810317,
    "meanNet": 0.0014521892626030446,
    "meanExcess": -0.001858389900886401,
    "weeklyMean": -0.004653192784691476,
    "t": -1.047425465408386,
    "worstRun": -0.5819670236198214
   },
   "unfiltered": {
    "trades": 5080,
    "weeks": 102,
    "hit": 0.494488188976378,
    "meanNet": 0.0009223774289494868,
    "meanExcess": -0.0031677312331137453,
    "weeklyMean": -0.008312979495677874,
    "t": -2.517839834254138,
    "worstRun": -0.9041587524717728
   },
   "diff": {
    "weeks": 101,
    "mean": 0.0036071163851264135,
    "t": 1.0228973731544218
   },
   "random": {
    "mean": -0.004876947444740553,
    "shareAtOrAbove": 0.055
   },
   "byYear": {
    "2024": {
     "trades": 33,
     "weeks": 4,
     "hit": 0.3333333333333333,
     "meanNet": -0.024361519047944678,
     "meanExcess": -0.014168736284367113,
     "weeklyMean": 0.021713837690079667,
     "t": 0.6735464263976709,
     "worstRun": -0.05614721168218054
    },
    "2025": {
     "trades": 1006,
     "weeks": 53,
     "hit": 0.4860834990059642,
     "meanNet": 0.00455922927380537,
     "meanExcess": -0.0009275031933226437,
     "weeklyMean": 0.00022883028770885318,
     "t": 0.04165389106342935,
     "worstRun": -0.2358514178841975
    },
    "2026": {
     "trades": 880,
     "weeks": 46,
     "hit": 0.4602272727272727,
     "meanNet": -0.00113170832492135,
     "meanExcess": -0.0024609246703799067,
     "weeklyMean": -0.007940323747555048,
     "t": -1.0696753302003423,
     "worstRun": -0.5819670236198213
    }
   },
   "byRegime": {
    "spyAbove200": {
     "trades": 1857,
     "weeks": 91,
     "hit": 0.46957458266020463,
     "meanNet": 0.0006322590330169228,
     "meanExcess": -0.0021039228157647893,
     "weeklyMean": -0.006582736100246469,
     "t": -1.5454281077235896,
     "worstRun": -0.6134869045730538
    },
    "spyBelow200": {
     "trades": 62,
     "weeks": 12,
     "hit": 0.532258064516129,
     "meanNet": 0.02601042210681944,
     "meanExcess": 0.005495716920551667,
     "weeklyMean": 0.008712638924812806,
     "t": 0.4962708733033356,
     "worstRun": -0.11023700262516206
    }
   }
  },
  "pHeld": 0.8525482807023527,
  "counts": {
   "breakups": 24279,
   "trend": 13699,
   "noVolume": 1,
   "judged": 4019
  }
 },
 "reported20": {
  "hold": 20,
  "dev": {
   "filtered": {
    "trades": 2100,
    "weeks": 100,
    "hit": 0.5271428571428571,
    "meanNet": 0.008032060320706214,
    "meanExcess": -0.010110078947150995,
    "weeklyMean": -0.011846315069079502,
    "t": -2.0273258290234253,
    "worstRun": -1.2781455813138585
   },
   "unfiltered": {
    "trades": 5435,
    "weeks": 101,
    "hit": 0.509475620975161,
    "meanNet": 0.004301450234707795,
    "meanExcess": -0.011494018589462184,
    "weeklyMean": -0.011952255377431928,
    "t": -3.0748190959877255,
    "worstRun": -1.3062410073955668
   },
   "diff": {
    "weeks": 100,
    "mean": 0.000203459775207065,
    "t": 0.055124793016238786
   },
   "random": {
    "mean": null,
    "shareAtOrAbove": null
   },
   "byYear": {
    "2023": {
     "trades": 1043,
     "weeks": 52,
     "hit": 0.45254074784276127,
     "meanNet": -0.005229002011283102,
     "meanExcess": -0.017153002799661542,
     "weeklyMean": -0.015096330600677686,
     "t": -1.742753899550174,
     "worstRun": -0.7850091912352397
    },
    "2024": {
     "trades": 1057,
     "weeks": 48,
     "hit": 0.6007568590350048,
     "meanNet": 0.021117479443000336,
     "meanExcess": -0.0031604388542763513,
     "weeklyMean": -0.008325464909848139,
     "t": -1.2012003642562488,
     "worstRun": -0.49313639007861865
    }
   },
   "byRegime": {
    "spyAbove200": {
     "trades": 1975,
     "weeks": 99,
     "hit": 0.5169620253164557,
     "meanNet": 0.005723349051524699,
     "meanExcess": -0.00954675900265504,
     "weeklyMean": -0.012546422398267048,
     "t": -2.1107168039216138,
     "worstRun": -1.335609891834346
    },
    "spyBelow200": {
     "trades": 125,
     "weeks": 8,
     "hit": 0.688,
     "meanNet": 0.04450969837377441,
     "meanExcess": -0.019010534070187133,
     "weeklyMean": -0.028874983595649467,
     "t": -2.16416893700728,
     "worstRun": -0.2695036588277754
    }
   }
  },
  "held": {
   "filtered": {
    "trades": 1858,
    "weeks": 99,
    "hit": 0.4940796555435953,
    "meanNet": 0.007250548075640227,
    "meanExcess": 0.0010679810008343187,
    "weeklyMean": -0.004897233894877775,
    "t": -0.6478633838333937,
    "worstRun": -1.2197844945433325
   },
   "unfiltered": {
    "trades": 4972,
    "weeks": 100,
    "hit": 0.499195494770716,
    "meanNet": 0.0035328039371472944,
    "meanExcess": -0.004268873450847911,
    "weeklyMean": -0.009347841825431214,
    "t": -1.8232561893525634,
    "worstRun": -1.0665757505543139
   },
   "diff": {
    "weeks": 99,
    "mean": 0.004561396714799956,
    "t": 0.7253818504151002
   },
   "random": {
    "mean": null,
    "shareAtOrAbove": null
   },
   "byYear": {
    "2024": {
     "trades": 33,
     "weeks": 4,
     "hit": 0.3333333333333333,
     "meanNet": -0.009083498744835756,
     "meanExcess": 0.004134088121901043,
     "weeklyMean": 0.010951992834029142,
     "t": 1.519253165091715,
     "worstRun": -0.021503893750369832
    },
    "2025": {
     "trades": 1006,
     "weeks": 53,
     "hit": 0.5208747514910537,
     "meanNet": 0.014352582191881196,
     "meanExcess": 0.0026878017557448444,
     "weeklyMean": 0.007526913385369547,
     "t": 0.8091645849017622,
     "worstRun": -0.28609243004370183
    },
    "2026": {
     "trades": 819,
     "weeks": 44,
     "hit": 0.46764346764346765,
     "meanNet": -0.0008149253991616121,
     "meanExcess": -0.0010452317152037734,
     "weeklyMean": -0.018680224227225987,
     "t": -1.5797769216738946,
     "worstRun": -1.2197844945433323
    }
   },
   "byRegime": {
    "spyAbove200": {
     "trades": 1796,
     "weeks": 89,
     "hit": 0.4888641425389755,
     "meanNet": 0.005661623897552164,
     "meanExcess": 0.001124209415683045,
     "weeklyMean": -0.009699990127825775,
     "t": -1.3934603806373027,
     "worstRun": -1.2109355659183372
    },
    "spyBelow200": {
     "trades": 62,
     "weeks": 12,
     "hit": 0.6451612903225806,
     "meanNet": 0.05327809362154593,
     "meanExcess": -0.0005608292099450032,
     "weeklyMean": 0.027597844894528194,
     "t": 0.8758560674918608,
     "worstRun": -0.15706751409818936
    }
   }
  },
  "pHeld": 0.7414634093654343,
  "counts": {
   "breakups": 23941,
   "trend": 13550,
   "noVolume": 1,
   "judged": 3958
  }
 }
} as const;
