import { CAPITAL_LINE_COLORS } from "./capital-line-colors";

export const SUBWAY_LINES = [1, 2, 3, 4, 5, 6, 7, 8] as const;

export type SubwayLineNumber = (typeof SUBWAY_LINES)[number];

export const SUBWAY_LINE_COLORS = {
  1: CAPITAL_LINE_COLORS["1"].brand,
  2: CAPITAL_LINE_COLORS["2"].brand,
  3: CAPITAL_LINE_COLORS["3"].brand,
  4: CAPITAL_LINE_COLORS["4"].brand,
  5: CAPITAL_LINE_COLORS["5"].brand,
  6: CAPITAL_LINE_COLORS["6"].brand,
  7: CAPITAL_LINE_COLORS["7"].brand,
  8: CAPITAL_LINE_COLORS["8"].brand,
} satisfies Record<SubwayLineNumber, string>;
