// algo8: fixed settings of the run-times reader, apart from params.ts so its parser print moves only when it does.
//
// IMPORTS: none, so the node test runs this file.

/**
 * Which forecast run a Weather row rests on: the run times Open-Meteo publishes for the board's three models, read from
 * the host the board already reads. Off until the dry read is clean and mode=algo8-runs-on is called.
 */
export const runAge = {
  version: "wx-runs-v1",
  host: "api.open-meteo.com",
  /** The board's model -> the model whose run times are read. Over the US "gfs" may also hold HRRR hours, not recorded. */
  models: [["gfs", "ncep_gfs013"], ["ecmwf", "ecmwf_ifs025"], ["icon", "dwd_icon"]],
  key: "feed:algo8-runs",
  modeKey: "algo8-runs-mode",
  triedKey: "algo8-runs-tried",
  everyHours: 2,
  /** Runs kept a model: ten days at four a day. */
  keep: 40,
  /** Open-Meteo: a run is on every server ten minutes after its availability time. */
  settleMin: 10,
} as const;
