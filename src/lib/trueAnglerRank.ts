import type { Peg } from '../types/database';

export interface TrueRankInputMatch {
  id: string;
  season_id: string | null;
  round_number: number | null;
  title: string | null;
  match_date: string | null;
}

export interface TrueRankInputResult {
  id: string;
  match_id: string;
  angler_id: string;
  peg_id: string | null;
  section_name: string | null;
  total_weight_oz: number;
  is_dnw: boolean;
  is_substitute?: boolean;
  angler?: {
    id: string;
    name: string;
  } | null;
}

export interface TrueResultEvaluation {
  resultId: string;
  matchId: string;
  seasonId: string | null;
  matchDate: string | null;
  roundNumber: number | null;
  matchTitle: string | null;
  anglerId: string;
  anglerName: string;
  isSubstitute: boolean;
  pegId: string | null;
  pegLabel: string;
  lake: string;
  sectionName: string;
  sectionSize: number;
  actualOz: number;
  isDnw: boolean;
  peerMeanOz: number;
  peerMedianOz: number;
  sectionConditionOz: number;
  pegFactor: number;
  pegPriorSamples: number;
  peerAvgPegFactor: number;
  expectedOz: number;
  diffOz: number;
  spreadOz: number;
  rawZ: number;
  performanceScore: number;
}

export interface TrueAnglerRankInfo {
  anglerId: string;
  anglerName: string;
  matches: number;
  rawAvgScore: number;
  rankingScore: number;
  rank: number;
  totalRanked: number;
  rawRank: number;
}

const MIN_SPREAD_FLOOR_OZ = 48; // 3lb 0oz minimum variation safeguard
const PEG_SHRINKAGE_K = 3.0; // Pulls low-sample pegs toward 1.00x section par

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function sampleSd(values: number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  const variance =
    values.reduce((sum, v) => sum + (v - m) * (v - m), 0) / (values.length - 1);
  return Math.sqrt(variance);
}

function robustMadSd(values: number[]): number {
  if (values.length < 2) return 0;
  const med = median(values);
  const absDevs = values.map((v) => Math.abs(v - med));
  return 1.4826 * median(absDevs);
}

function parseDateDays(dateStr: string | null | undefined): number {
  if (!dateStr) return 0;
  const ms = Date.parse(dateStr);
  return Number.isNaN(ms) ? 0 : ms / 86_400_000;
}

function clamp(val: number, minVal: number, maxVal: number): number {
  return Math.min(maxVal, Math.max(minVal, val));
}

// Linear up to ±1.50, then smoothly compressed toward ±2.75 so freak weights don't dominate
function softCapScore(z: number): number {
  const threshold = 1.5;
  const maxExtra = 1.25;
  const absZ = Math.abs(z);
  if (absZ <= threshold) return z;
  const excess = absZ - threshold;
  const compressed = threshold + maxExtra * Math.tanh(excess / maxExtra);
  return z < 0 ? -compressed : compressed;
}

export function formatRankOfTotal(info: TrueAnglerRankInfo | null | undefined): string {
  if (!info) return '—';
  const n = info.rank;
  const mod100 = n % 100;
  let ord = `${n}th`;
  if (mod100 < 11 || mod100 > 13) {
    if (n % 10 === 1) ord = `${n}st`;
    else if (n % 10 === 2) ord = `${n}nd`;
    else if (n % 10 === 3) ord = `${n}rd`;
  }
  return `${ord} of ${info.totalRanked}`;
}

export function evaluateAllTrueResults(
  rawResults: TrueRankInputResult[],
  allMatches: TrueRankInputMatch[],
  pegs: Peg[]
): {
  evaluations: TrueResultEvaluation[];
  evaluationsByResultId: Map<string, TrueResultEvaluation>;
  empiricalCv: number;
} {
  const matchesById = new Map<string, TrueRankInputMatch>();
  for (const m of allMatches) {
    matchesById.set(m.id, m);
  }

  const pegsById = new Map<string, Peg>();
  for (const p of pegs) {
    pegsById.set(p.id, p);
  }

  // Filter out missing weights while keeping genuine zero catches (including DNWs)
  const valid = rawResults
    .filter((r) => {
      if (!r.match_id || !r.angler_id) return false;
      if (r.is_dnw) return true;
      return typeof r.total_weight_oz === 'number' && !Number.isNaN(r.total_weight_oz);
    })
    .map((r) => {
      const match = matchesById.get(r.match_id);
      const peg = r.peg_id ? pegsById.get(r.peg_id) : undefined;
      const actualOz = r.is_dnw ? 0 : Math.max(0, r.total_weight_oz);
      const sectionName = r.section_name?.trim() || `Lake (${peg?.lake ?? 'Unknown'})`;
      const sectionKey = `${r.match_id}__${sectionName}`;

      return {
        raw: r,
        match,
        peg,
        actualOz,
        sectionName,
        sectionKey,
        dayNumber: parseDateDays(match?.match_date),
      };
    });

  // Group by actual round section (match_id + section_name)
  const bySection = new Map<string, typeof valid>();
  for (const item of valid) {
    const list = bySection.get(item.sectionKey) ?? [];
    list.push(item);
    bySection.set(item.sectionKey, list);
  }

  // Pass 1: Compute leave-one-out section baseline & single-outing peg log-ratio
  interface OutingMetric {
    resultId: string;
    matchId: string;
    dayNumber: number;
    roundNumber: number;
    peerMeanOz: number;
    peerMedianOz: number;
    peerBaseOz: number;
    outingLogRatio: number;
  }

  const metricsByResultId = new Map<string, OutingMetric>();
  const outingsByPegId = new Map<string, OutingMetric[]>();
  const sectionCvs: number[] = [];

  for (const secItems of bySection.values()) {
    if (secItems.length >= 3) {
      const allWeights = secItems.map((x) => x.actualOz);
      const secMean = mean(allWeights);
      if (secMean >= 64) {
        sectionCvs.push(sampleSd(allWeights) / secMean);
      }
    }

    for (const item of secItems) {
      const peers = secItems.filter((p) => p.raw.id !== item.raw.id);
      const peerWeights =
        peers.length > 0 ? peers.map((p) => p.actualOz) : [item.actualOz];

      const peerMeanOz = mean(peerWeights);
      const peerMedianOz = median(peerWeights);
      const peerBaseOz = 0.55 * peerMedianOz + 0.45 * peerMeanOz;

      const padOz = Math.max(MIN_SPREAD_FLOOR_OZ, 0.25 * peerBaseOz);
      const ratio = clamp(
        (item.actualOz + padOz) / (peerBaseOz + padOz),
        1 / 3,
        3.0
      );
      const outingLogRatio = Math.log(ratio);

      const metric: OutingMetric = {
        resultId: item.raw.id,
        matchId: item.raw.match_id,
        dayNumber: item.dayNumber,
        roundNumber: item.match?.round_number ?? 0,
        peerMeanOz,
        peerMedianOz,
        peerBaseOz,
        outingLogRatio,
      };

      metricsByResultId.set(item.raw.id, metric);

      if (item.raw.peg_id) {
        const pegList = outingsByPegId.get(item.raw.peg_id) ?? [];
        pegList.push(metric);
        outingsByPegId.set(item.raw.peg_id, pegList);
      }
    }
  }

  const empiricalCv =
    sectionCvs.length >= 5 ? clamp(median(sectionCvs), 0.42, 0.7) : 0.52;

  // Pass 2: Compute historical peg factor for each appearance (excluding same match)
  const pegFactorByResultId = new Map<
    string,
    { pegFactor: number; priorSamples: number }
  >();

  for (const item of valid) {
    const pegId = item.raw.peg_id;
    if (!pegId) {
      pegFactorByResultId.set(item.raw.id, { pegFactor: 1.0, priorSamples: 0 });
      continue;
    }

    const otherOutings = (outingsByPegId.get(pegId) ?? []).filter(
      (o) => o.matchId !== item.raw.match_id
    );

    if (otherOutings.length === 0) {
      pegFactorByResultId.set(item.raw.id, { pegFactor: 1.0, priorSamples: 0 });
      continue;
    }

    // Order by closeness in time (preferring prior matches on ties) -> 60% / 25% / 15% tiers
    const sortedOthers = [...otherOutings].sort((a, b) => {
      const distA = Math.abs(a.dayNumber - item.dayNumber);
      const distB = Math.abs(b.dayNumber - item.dayNumber);
      if (Math.abs(distA - distB) > 0.5) return distA - distB;
      return b.dayNumber - a.dayNumber || b.roundNumber - a.roundNumber;
    });

    const olderCount = Math.max(0, sortedOthers.length - 10);
    let sumW = 0;
    let sumW2 = 0;
    let sumWeightedLog = 0;

    sortedOthers.forEach((o, idx) => {
      let w: number;
      if (idx < 5) {
        w = 0.6 / 5; // 60% across most recent 5 (0.12 each)
      } else if (idx < 10) {
        w = 0.25 / 5; // 25% across previous 5 (0.05 each)
      } else {
        w = Math.min(0.03, 0.15 / olderCount); // 15% across older history
      }
      sumW += w;
      sumW2 += w * w;
      sumWeightedLog += w * o.outingLogRatio;
    });

    const weightedMeanLog = sumW > 0 ? sumWeightedLog / sumW : 0;
    const nEff = sumW2 > 0 ? (sumW * sumW) / sumW2 : otherOutings.length;
    const shrink = nEff / (nEff + PEG_SHRINKAGE_K);
    const pegFactor = Math.exp(shrink * weightedMeanLog);

    pegFactorByResultId.set(item.raw.id, {
      pegFactor,
      priorSamples: otherOutings.length,
    });
  }

  // Pass 3: Calculate expected peg weight & standardised angler performance score
  const evaluations: TrueResultEvaluation[] = [];
  const evaluationsByResultId = new Map<string, TrueResultEvaluation>();

  for (const secItems of bySection.values()) {
    for (const item of secItems) {
      const metric = metricsByResultId.get(item.raw.id)!;
      const pegHist = pegFactorByResultId.get(item.raw.id) ?? {
        pegFactor: 1.0,
        priorSamples: 0,
      };

      const peers = secItems.filter((p) => p.raw.id !== item.raw.id);
      const peerWeights =
        peers.length > 0 ? peers.map((p) => p.actualOz) : [item.actualOz];

      const peerFactors =
        peers.length > 0
          ? peers.map(
              (p) => pegFactorByResultId.get(p.raw.id)?.pegFactor ?? 1.0
            )
          : [1.0];
      const peerAvgPegFactor = mean(peerFactors) || 1.0;

      const relativePegMultiplier = pegHist.pegFactor / peerAvgPegFactor;
      const expectedOz = Math.max(0, metric.peerBaseOz * relativePegMultiplier);
      const diffOz = item.actualOz - expectedOz;

      const localPeerSpreadOz =
        0.5 * sampleSd(peerWeights) + 0.5 * robustMadSd(peerWeights);
      const refLevelOz = Math.max(metric.peerBaseOz, expectedOz);
      const comparableSpreadOz = Math.max(
        MIN_SPREAD_FLOOR_OZ,
        empiricalCv * refLevelOz
      );

      const spreadOz = Math.max(
        MIN_SPREAD_FLOOR_OZ,
        0.5 * localPeerSpreadOz + 0.5 * comparableSpreadOz
      );

      const rawZ = diffOz / spreadOz;
      const performanceScore = softCapScore(rawZ);

      const evalRow: TrueResultEvaluation = {
        resultId: item.raw.id,
        matchId: item.raw.match_id,
        seasonId: item.match?.season_id ?? null,
        matchDate: item.match?.match_date ?? null,
        roundNumber: item.match?.round_number ?? null,
        matchTitle: item.match?.title ?? null,
        anglerId: item.raw.angler_id,
        anglerName: item.raw.angler?.name ?? 'Unknown',
        isSubstitute: Boolean(item.raw.is_substitute),
        pegId: item.raw.peg_id,
        pegLabel: item.peg
          ? `${item.peg.lake} — Peg ${item.peg.peg_number}`
          : 'Unassigned Peg',
        lake: item.peg?.lake ?? 'Unknown',
        sectionName: item.sectionName,
        sectionSize: secItems.length,
        actualOz: item.actualOz,
        isDnw: item.raw.is_dnw,
        peerMeanOz: metric.peerMeanOz,
        peerMedianOz: metric.peerMedianOz,
        sectionConditionOz: metric.peerBaseOz,
        pegFactor: pegHist.pegFactor,
        pegPriorSamples: pegHist.priorSamples,
        peerAvgPegFactor,
        expectedOz,
        diffOz,
        spreadOz,
        rawZ,
        performanceScore,
      };

      evaluations.push(evalRow);
      evaluationsByResultId.set(evalRow.resultId, evalRow);
    }
  }

  return { evaluations, evaluationsByResultId, empiricalCv };
}

export function rankAnglersFromEvaluations(
  allEvaluations: TrueResultEvaluation[],
  allowedMatchIds?: Set<string> | null
): Map<string, TrueAnglerRankInfo> {
  const scoped = allowedMatchIds
    ? allEvaluations.filter((e) => allowedMatchIds.has(e.matchId))
    : allEvaluations;

  const byAngler = new Map<
    string,
    { anglerName: string; scores: number[] }
  >();

  for (const ev of scoped) {
    const entry = byAngler.get(ev.anglerId) ?? {
      anglerName: ev.anglerName,
      scores: [],
    };
    entry.scores.push(ev.performanceScore);
    byAngler.set(ev.anglerId, entry);
  }

  let maxMatches = 0;
  for (const entry of byAngler.values()) {
    if (entry.scores.length > maxMatches) {
      maxMatches = entry.scores.length;
    }
  }

  // Light low-round smoothing toward 0 so 1-match stand-ins don't jump straight to #1
  const smoothK = maxMatches <= 1 ? 0 : maxMatches <= 6 ? 1.0 : 2.0;

  const rows: TrueAnglerRankInfo[] = [];
  for (const [anglerId, entry] of byAngler.entries()) {
    const matches = entry.scores.length;
    const sum = entry.scores.reduce((acc, s) => acc + s, 0);
    const rawAvgScore = matches > 0 ? sum / matches : 0;
    const rankingScore = matches > 0 ? sum / (matches + smoothK) : 0;

    rows.push({
      anglerId,
      anglerName: entry.anglerName,
      matches,
      rawAvgScore,
      rankingScore,
      rank: 0,
      totalRanked: 0,
      rawRank: 0,
    });
  }

  const totalRanked = rows.length;

  // Assign pure raw-average rank (for validation comparison)
  const byRaw = [...rows].sort(
    (a, b) =>
      b.rawAvgScore - a.rawAvgScore ||
      b.matches - a.matches ||
      a.anglerName.localeCompare(b.anglerName)
  );
  let currRawRank = 1;
  for (let i = 0; i < byRaw.length; i++) {
    if (
      i > 0 &&
      Math.abs(byRaw[i].rawAvgScore - byRaw[i - 1].rawAvgScore) > 0.0001
    ) {
      currRawRank = i + 1;
    }
    byRaw[i].rawRank = currRawRank;
  }

  // Assign official True Rank
  rows.sort(
    (a, b) =>
      b.rankingScore - a.rankingScore ||
      b.rawAvgScore - a.rawAvgScore ||
      b.matches - a.matches ||
      a.anglerName.localeCompare(b.anglerName)
  );

  let currRank = 1;
  for (let i = 0; i < rows.length; i++) {
    if (
      i > 0 &&
      Math.abs(rows[i].rankingScore - rows[i - 1].rankingScore) > 0.0001
    ) {
      currRank = i + 1;
    }
    rows[i].rank = currRank;
    rows[i].totalRanked = totalRanked;
  }

  const resultMap = new Map<string, TrueAnglerRankInfo>();
  for (const r of rows) {
    resultMap.set(r.anglerId, r);
  }
  return resultMap;
}
