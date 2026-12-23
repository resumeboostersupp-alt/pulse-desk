/**
 * tabs35: how many lines a column name takes above its figure on a phone card (ui/wide-table.tsx sets it as
 * data-label-lines; styles.css gives the cell that much room). A card column is about 22 characters of the small
 * label type wide (two columns of a 375 px card); at most 3 lines, the rest cut with an ellipsis. Before this every
 * name was one line cut short ("Against the figure it h…" on Track record's scorecard in the live check's key shot).
 */
export const LABEL_LINE_CHARS = 22;
export const LABEL_MAX_LINES = 3;
export const labelLines = (label: string): number => Math.min(LABEL_MAX_LINES, Math.max(1, Math.ceil(label.trim().length / LABEL_LINE_CHARS)));
