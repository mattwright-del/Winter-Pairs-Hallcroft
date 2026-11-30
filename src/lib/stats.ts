import type { Angler, MatchResult, Pair, Peg } from '../types/database';

export interface EnrichedResult extends MatchResult {
  sectionRank: number | null;
  sectionSize: number;
  isSectionWin: boolean;
  pegRank: number | null;
  subbedForName: string | null;
}

export interface PegStatRow {
  peg: Peg;
  pegRank: number | null;
  timesFished: number;
  totalOz: number;
  avgOz: number;
  exactAvgOz: number;
  bestOz: number;
  avgSectionPos: number | null;
  sectionWins: number;
  results: EnrichedResult[];
}

export interface AnglerStatRow {
  angler: Angler;
  matches: number;
  totalOz: number;
  avgOz: number;
  bestOz: number;
  totalSecPts: number;
  avgSecPts: number | null;
  avgPegRank: number | null;
  sectionWins: number;
  dnws: number;
  subbedForNames: string[];
  results: EnrichedResult[];
}

export function formatOrdinal(n: number | null): string {
  if (n === null) return '—';
  if (!Number.isInteger(n)) return `${n.toFixed(1)}=`;
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

export function resolveSubbedForName(
  result: MatchResult,
  allResults: MatchResult[],
  pairsById?: Map<string, Pair>
): string | null {
  if (!result.is_substitute) return null;
  const pair = result.pair ?? (result.pair_id ? pairsById?.get(result.pair_id) : undefined);
  if (!pair) return null;

  const a1 = pair.angler_1;
  const a2 = pair.angler_2;

  if (a1 && a2) {
    const pairMatchResults = allResults.filter(
      (r) => r.match_id === result.match_id && r.pair_id === pair.id
    );
    const a1Fished = pairMatchResults.some((r) => r.angler_id === a1.id);
    const a2Fished = pairMatchResults.some((r) => r.angler_id === a2.id);

    if (a1Fished && !a2Fished) return a2.name;
    if (a2Fished && !a1Fished) return a1.name;
    if (!a1Fished && !a2Fished) return `${a1.name} / ${a2.name}`;
  }

  return pair.pair_name;
}

export function calculateStats(
  rawResults: MatchResult[],
  pegs: Peg[]
): {
  pegStats: PegStatRow[];
  anglerStats: AnglerStatRow[];
  pegRankMap: Map<string, number>;
} {
  // 1. Group results by (match_id + section_name) to calculate section positions
  const sectionGroups = new Map<string, MatchResult[]>();
  for (const r of rawResults) {
    if (!r.section_name) continue;
    const key = `${r.match_id}__${r.section_name}`;
    const list = sectionGroups.get(key) ?? [];
    list.push(r);
    sectionGroups.set(key, list);
  }

  const sectionRankByResultId = new Map<
    string,
    { rank: number; size: number; isWin: boolean }
  >();

  for (const group of sectionGroups.values()) {
    const size = group.length;
    const weighed = group
      .filter((r) => !r.is_dnw)
      .sort((a, b) => b.total_weight_oz - a.total_weight_oz);

    const topOz = weighed.length > 0 ? weighed[0].total_weight_oz : 0;

    let i = 0;
    while (i < weighed.length) {
      let j = i;
      while (
        j + 1 < weighed.length &&
        weighed[j + 1].total_weight_oz === weighed[i].total_weight_oz
      ) {
        j++;
      }
      const avgRank = (i + 1 + (j + 1)) / 2;
      for (let k = i; k <= j; k++) {
        const res = weighed[k];
        sectionRankByResultId.set(res.id, {
          rank: avgRank,
          size,
          isWin: topOz > 0 && res.total_weight_oz === topOz,
        });
      }
      i = j + 1;
    }

    // DNWs receive bottom section points (= section size)
    for (const r of group) {
      if (r.is_dnw) {
        sectionRankByResultId.set(r.id, {
          rank: size,
          size,
          isWin: false,
        });
      }
    }
  }

  // 2. Build enriched results (pegRank attached once pegs are ranked)
  const enriched: EnrichedResult[] = rawResults.map((r) => {
    const secInfo = sectionRankByResultId.get(r.id);
    return {
      ...r,
      sectionRank: secInfo?.rank ?? null,
      sectionSize: secInfo?.size ?? 0,
      isSectionWin: secInfo?.isWin ?? false,
      pegRank: null,
      subbedForName: resolveSubbedForName(r, rawResults),
    };
  });

  // 3. Calculate Peg Stats & Weight-Based Peg Rank (history sorted most recent -> oldest)
  const byPeg = new Map<string, EnrichedResult[]>();
  for (const r of enriched) {
    if (!r.peg_id) continue;
    const list = byPeg.get(r.peg_id) ?? [];
    list.push(r);
    byPeg.set(r.peg_id, list);
  }

  const pegStats: PegStatRow[] = pegs.map((peg) => {
    const items = [...(byPeg.get(peg.id) ?? [])].sort(
      (a, b) =>
        (b.match?.match_date ?? '').localeCompare(a.match?.match_date ?? '') ||
        (b.match?.round_number ?? 0) - (a.match?.round_number ?? 0)
    );
    const totalOz = items.reduce((sum, r) => sum + (r.is_dnw ? 0 : r.total_weight_oz), 0);
    const bestOz = Math.max(0, ...items.map((r) => (r.is_dnw ? 0 : r.total_weight_oz)));
    const sectionWins = items.filter((r) => r.isSectionWin).length;
    const exactAvgOz = items.length > 0 ? totalOz / items.length : 0;

    const secRanks = items
      .map((r) => r.sectionRank)
      .filter((v): v is number => v !== null);
    const avgSectionPos =
      secRanks.length > 0
        ? secRanks.reduce((sum, v) => sum + v, 0) / secRanks.length
        : null;

    return {
      peg,
      pegRank: null,
      timesFished: items.length,
      totalOz,
      avgOz: Math.round(exactAvgOz),
      exactAvgOz,
      bestOz,
      avgSectionPos,
      sectionWins,
      results: items,
    };
  });

  // Rank all fished pegs by weight (exact avg weight desc, then total weight desc, then avg section asc)
  const fishedPegs = pegStats
    .filter((p) => p.timesFished > 0)
    .sort((a, b) => {
      if (Math.abs(b.exactAvgOz - a.exactAvgOz) > 0.0001) {
        return b.exactAvgOz - a.exactAvgOz;
      }
      if (b.totalOz !== a.totalOz) return b.totalOz - a.totalOz;
      return (a.avgSectionPos ?? 999) - (b.avgSectionPos ?? 999);
    });

  const pegRankMap = new Map<string, number>();
  let currentPegRank = 1;
  for (let i = 0; i < fishedPegs.length; i++) {
    if (i > 0) {
      const prev = fishedPegs[i - 1];
      const curr = fishedPegs[i];
      const sameAvgWt = Math.abs(curr.exactAvgOz - prev.exactAvgOz) <= 0.0001;
      const sameTotalWt = curr.totalOz === prev.totalOz;
      if (!sameAvgWt || !sameTotalWt) {
        currentPegRank = i + 1;
      }
    }
    fishedPegs[i].pegRank = currentPegRank;
    pegRankMap.set(fishedPegs[i].peg.id, currentPegRank);
  }

  // Attach weight-based pegRank back onto every enriched result
  for (const r of enriched) {
    if (r.peg_id) {
      r.pegRank = pegRankMap.get(r.peg_id) ?? null;
    }
  }

  // 4. Calculate Angler Stats
  const byAngler = new Map<string, { angler: Angler; items: EnrichedResult[] }>();
  for (const r of enriched) {
    if (!r.angler) continue;
    const entry = byAngler.get(r.angler_id) ?? { angler: r.angler, items: [] };
    entry.items.push(r);
    byAngler.set(r.angler_id, entry);
  }

  const anglerStats: AnglerStatRow[] = [];
  for (const { angler, items } of byAngler.values()) {
    const sortedItems = [...items].sort((a, b) =>
      (b.match?.match_date ?? '').localeCompare(a.match?.match_date ?? '')
    );
    const totalOz = items.reduce((sum, r) => sum + (r.is_dnw ? 0 : r.total_weight_oz), 0);
    const bestOz = Math.max(0, ...items.map((r) => (r.is_dnw ? 0 : r.total_weight_oz)));
    const sectionWins = items.filter((r) => r.isSectionWin).length;
    const dnws = items.filter((r) => r.is_dnw).length;

    const secRanks = items
      .map((r) => r.sectionRank)
      .filter((v): v is number => v !== null);
    const totalSecPts = secRanks.reduce((sum, v) => sum + v, 0);
    const avgSecPts = secRanks.length > 0 ? totalSecPts / secRanks.length : null;

    const drawnPegRanks = items
      .map((r) => r.pegRank)
      .filter((v): v is number => v !== null);
    const avgPegRank =
      drawnPegRanks.length > 0
        ? drawnPegRanks.reduce((sum, v) => sum + v, 0) / drawnPegRanks.length
        : null;

    const subbedForNames = Array.from(
      new Set(
        items
          .map((r) => r.subbedForName)
          .filter((v): v is string => Boolean(v))
      )
    );

    anglerStats.push({
      angler,
      matches: items.length,
      totalOz,
      avgOz: items.length > 0 ? Math.round(totalOz / items.length) : 0,
      bestOz,
      totalSecPts,
      avgSecPts,
      avgPegRank,
      sectionWins,
      dnws,
      subbedForNames,
      results: sortedItems,
    });
  }

  return { pegStats, anglerStats, pegRankMap };
}
