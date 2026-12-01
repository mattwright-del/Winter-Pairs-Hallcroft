import type { Peg } from '../types/database';
import { formatOrdinal } from './stats';

export interface HistoricalResultLite {
  match_id: string;
  peg_id: string | null;
  total_weight_oz: number;
  is_dnw: boolean;
}

export type ZoneGroup = 'ZONE_1' | 'ZONE_2';

export interface MasterPegRankInfo {
  pegId: string;
  zoneGroup: ZoneGroup;
  matchesFished: number;
  avgOverallPercentile: number;
  adjustedMasterScore: number;
  masterRank: number;
  totalRankedPegs: number;
  avgZonePercentile: number;
  adjustedZoneScore: number;
  zoneRank: number;
  totalZonePegs: number;
}

export function resolveZoneGroup(peg: Peg): ZoneGroup {
  const lake = peg.lake.toLowerCase();
  const zone = peg.zone.toLowerCase();
  if (lake.includes('moat') || zone.includes('zone 1') || zone === '1') {
    return 'ZONE_1';
  }
  return 'ZONE_2';
}

function computePercentilesForGroup(
  entries: { pegId: string; weightOz: number }[]
): Map<string, number> {
  const result = new Map<string, number>();
  const totalPegs = entries.length;
  if (totalPegs === 0) return result;

  if (totalPegs === 1) {
    result.set(entries[0].pegId, 50);
    return result;
  }

  for (const item of entries) {
    let numberBelow = 0;
    let numberTied = 0;
    for (const other of entries) {
      if (other.weightOz < item.weightOz) {
        numberBelow++;
      } else if (other.weightOz === item.weightOz) {
        numberTied++;
      }
    }
    const pct = (100 * (numberBelow + 0.5 * (numberTied - 1))) / (totalPegs - 1);
    result.set(item.pegId, pct);
  }

  return result;
}

export function calculateMasterPegRanks(
  allHistoricalResults: HistoricalResultLite[],
  pegs: Peg[]
): Map<string, MasterPegRankInfo> {
  const pegById = new Map<string, Peg>();
  for (const p of pegs) {
    pegById.set(p.id, p);
  }

  // 1. Group occupied pegs by round (match_id), ignoring rows with missing peg_id
  const byMatch = new Map<
    string,
    { pegId: string; weightOz: number; zoneGroup: ZoneGroup }[]
  >();

  for (const r of allHistoricalResults) {
    if (!r.peg_id) continue;
    const peg = pegById.get(r.peg_id);
    if (!peg) continue;

    const weightOz = r.is_dnw ? 0 : r.total_weight_oz;
    const zoneGroup = resolveZoneGroup(peg);
    const list = byMatch.get(r.match_id) ?? [];
    list.push({ pegId: r.peg_id, weightOz, zoneGroup });
    byMatch.set(r.match_id, list);
  }

  // 2. Accumulate round-by-round overall & zone percentiles per physical peg
  const overallScoresByPeg = new Map<string, number[]>();
  const zoneScoresByPeg = new Map<string, number[]>();

  for (const matchEntries of byMatch.values()) {
    if (matchEntries.length === 0) continue;

    const overallPctMap = computePercentilesForGroup(matchEntries);
    const zone1Entries = matchEntries.filter((e) => e.zoneGroup === 'ZONE_1');
    const zone2Entries = matchEntries.filter((e) => e.zoneGroup === 'ZONE_2');
    const zone1PctMap = computePercentilesForGroup(zone1Entries);
    const zone2PctMap = computePercentilesForGroup(zone2Entries);

    for (const entry of matchEntries) {
      const overallPct = overallPctMap.get(entry.pegId) ?? 50;
      const oList = overallScoresByPeg.get(entry.pegId) ?? [];
      oList.push(overallPct);
      overallScoresByPeg.set(entry.pegId, oList);

      const zonePct =
        entry.zoneGroup === 'ZONE_1'
          ? (zone1PctMap.get(entry.pegId) ?? 50)
          : (zone2PctMap.get(entry.pegId) ?? 50);
      const zList = zoneScoresByPeg.get(entry.pegId) ?? [];
      zList.push(zonePct);
      zoneScoresByPeg.set(entry.pegId, zList);
    }
  }

  // 3. Apply 5-match Bayesian shrinkage toward 50 for every historically fished peg
  const workingRows: MasterPegRankInfo[] = [];

  for (const peg of pegs) {
    const oScores = overallScoresByPeg.get(peg.id);
    const zScores = zoneScoresByPeg.get(peg.id);
    if (!oScores || oScores.length === 0 || !zScores) continue;

    const n = oScores.length;
    const avgOverall = oScores.reduce((sum, v) => sum + v, 0) / n;
    const avgZone = zScores.reduce((sum, v) => sum + v, 0) / n;

    const adjustedMasterScore = (avgOverall * n + 50 * 5) / (n + 5);
    const adjustedZoneScore = (avgZone * n + 50 * 5) / (n + 5);

    workingRows.push({
      pegId: peg.id,
      zoneGroup: resolveZoneGroup(peg),
      matchesFished: n,
      avgOverallPercentile: avgOverall,
      adjustedMasterScore,
      masterRank: 0,
      totalRankedPegs: 0,
      avgZonePercentile: avgZone,
      adjustedZoneScore,
      zoneRank: 0,
      totalZonePegs: 0,
    });
  }

  // 4. Assign competition ordinal rankings (1, 2, 2, 4) across the entire league
  const sortedOverall = [...workingRows].sort((a, b) => {
    if (Math.abs(b.adjustedMasterScore - a.adjustedMasterScore) > 1e-6) {
      return b.adjustedMasterScore - a.adjustedMasterScore;
    }
    if (Math.abs(b.avgOverallPercentile - a.avgOverallPercentile) > 1e-6) {
      return b.avgOverallPercentile - a.avgOverallPercentile;
    }
    return b.matchesFished - a.matchesFished;
  });

  const totalRanked = sortedOverall.length;
  let currentOverallRank = 1;
  for (let i = 0; i < sortedOverall.length; i++) {
    if (i > 0) {
      const prev = sortedOverall[i - 1];
      const curr = sortedOverall[i];
      const tied = Math.abs(curr.adjustedMasterScore - prev.adjustedMasterScore) <= 1e-6;
      if (!tied) {
        currentOverallRank = i + 1;
      }
    }
    sortedOverall[i].masterRank = currentOverallRank;
    sortedOverall[i].totalRankedPegs = totalRanked;
  }

  // 5. Assign competition ordinal rankings independently within Zone 1 and Zone 2
  for (const zoneGroup of ['ZONE_1', 'ZONE_2'] as ZoneGroup[]) {
    const zoneSubset = workingRows
      .filter((r) => r.zoneGroup === zoneGroup)
      .sort((a, b) => {
        if (Math.abs(b.adjustedZoneScore - a.adjustedZoneScore) > 1e-6) {
          return b.adjustedZoneScore - a.adjustedZoneScore;
        }
        if (Math.abs(b.avgZonePercentile - a.avgZonePercentile) > 1e-6) {
          return b.avgZonePercentile - a.avgZonePercentile;
        }
        return b.matchesFished - a.matchesFished;
      });

    const totalInZone = zoneSubset.length;
    let currentZoneRank = 1;
    for (let i = 0; i < zoneSubset.length; i++) {
      if (i > 0) {
        const prev = zoneSubset[i - 1];
        const curr = zoneSubset[i];
        const tied = Math.abs(curr.adjustedZoneScore - prev.adjustedZoneScore) <= 1e-6;
        if (!tied) {
          currentZoneRank = i + 1;
        }
      }
      zoneSubset[i].zoneRank = currentZoneRank;
      zoneSubset[i].totalZonePegs = totalInZone;
    }
  }

  const out = new Map<string, MasterPegRankInfo>();
  for (const row of workingRows) {
    out.set(row.pegId, row);
  }
  return out;
}

export function formatMasterRankCompact(rank: number, total: number): string {
  return `${formatOrdinal(rank)}/${total}`;
}
