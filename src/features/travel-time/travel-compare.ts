import type { BusNetwork } from "./bus-network";
import type { StreetPaths } from "./street-data";
import { comparisonLabel, defaultMode, type ComparisonMode } from "./travel-mode-display";
import type { TravelNetwork } from "./travel-network";
import { compareAccessModes, type TravelEndpoint, type TravelRoute } from "./travel-route";
import { endpointKey, type SavedTrip } from "./travel-storage";
import { addedFutureLines } from "./travel-time-format";
import type { TravelYear } from "./travel-years";

export const BUSINESS_HUBS = [
  { id: "강남", label: "강남" },
  { id: "여의도", label: "여의도" },
  { id: "광화문", label: "광화문" },
  { id: "삼성", label: "삼성" },
  { id: "판교", label: "판교" },
  { id: "성수", label: "성수" },
] as const;

export const COMPARE_PRESET_SETS = [
  {
    id: "samseong-commute",
    label: "삼성 출근 (상계·인덕원·고덕)",
    destination: "삼성",
    origins: ["상계", "인덕원", "고덕"],
  },
  {
    id: "yeouido-commute",
    label: "여의도 출근 (인천대입구·광명·별내)",
    destination: "여의도",
    origins: ["인천대입구", "광명", "별내"],
  },
] as const;

export interface CandidateYearSummary {
  year: TravelYear;
  seconds: number | null;
  route: TravelRoute | null;
}

export interface CandidateComparisonRow {
  trip: SavedTrip;
  mode: ComparisonMode;
  modeLabel: string;
  years: CandidateYearSummary[];
  selectedSeconds: number | null;
  deltaSeconds: number | null;
  futureLines2040: string[];
  isFastestSelected: boolean;
  isLargestGain: boolean;
}

export function evaluateCandidates(
  candidates: SavedTrip[],
  networks: TravelNetwork[],
  selectedYear: TravelYear,
  busNetwork: BusNetwork | undefined,
  streets: StreetPaths,
): CandidateComparisonRow[] {
  const baselineNetwork = networks[0];
  const finalNetwork = networks.at(-1);

  const rows: CandidateComparisonRow[] = candidates.map(trip => {
    const mode = defaultMode(trip.origin, trip.destination);
    const stationPair = trip.origin.kind === "station" && trip.destination.kind === "station";
    const modeLabel = comparisonLabel(mode, stationPair);
    const years: CandidateYearSummary[] = networks.map(network => {
      const choices = compareAccessModes(network, trip.origin, trip.destination, busNetwork, streets);
      const route = choices.find(choice => choice.mode === mode)?.route ?? null;
      return {
        year: network.year,
        seconds: route ? route.totalSeconds : null,
        route,
      };
    });

    const baseline = years[0];
    const final = years.at(-1);
    const selected = years.find(item => item.year === selectedYear);
    const selectedSeconds = selected?.seconds ?? null;
    const deltaSeconds =
      baseline?.seconds !== null && baseline?.seconds !== undefined &&
      final?.seconds !== null && final?.seconds !== undefined
        ? final.seconds - baseline.seconds
        : null;
    const futureLines2040 =
      baseline && final && baselineNetwork && finalNetwork
        ? addedFutureLines(
            { year: finalNetwork.year, route: final.route, network: finalNetwork },
            { year: baselineNetwork.year, route: baseline.route, network: baselineNetwork },
          )
        : [];

    return {
      trip,
      mode,
      modeLabel,
      years,
      selectedSeconds,
      deltaSeconds,
      futureLines2040,
      isFastestSelected: false,
      isLargestGain: false,
    };
  });

  if (rows.length >= 2) {
    const validSelected = rows.map(row => row.selectedSeconds).filter((value): value is number => value !== null);
    if (validSelected.length >= 2) {
      const minSelected = Math.min(...validSelected);
      const maxSelected = Math.max(...validSelected);
      if (minSelected < maxSelected) {
        for (const row of rows) {
          if (row.selectedSeconds === minSelected) row.isFastestSelected = true;
        }
      }
    }

    const validDeltas = rows.map(row => row.deltaSeconds).filter((value): value is number => value !== null);
    if (validDeltas.length >= 2) {
      const minDelta = Math.min(...validDeltas);
      const maxDelta = Math.max(...validDeltas);
      if (minDelta <= -60 && minDelta < maxDelta) {
        for (const row of rows) {
          if (row.deltaSeconds === minDelta) row.isLargestGain = true;
        }
      }
    }
  }

  return rows;
}

export function sharedDestination(candidates: SavedTrip[]): { endpoint: TravelEndpoint; label: string } | null {
  if (!candidates.length) return null;
  const firstKey = endpointKey(candidates[0].destination);
  if (candidates.some(item => endpointKey(item.destination) !== firstKey)) return null;
  return { endpoint: candidates[0].destination, label: candidates[0].destinationLabel };
}
