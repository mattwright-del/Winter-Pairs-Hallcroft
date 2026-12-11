import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Award,
  ChevronDown,
  Info,
  Search,
  Users,
  X,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { useAdmin } from '../context/AdminContext';
import { supabase } from '../lib/supabase';
import { formatWeight } from '../lib/weights';
import { calculateStats, formatOrdinal, type AnglerStatRow } from '../lib/stats';
import { calculateMasterPegRanks } from '../lib/masterPegRank';
import {
  evaluateAllTrueResults,
  formatRankOfTotal,
  rankAnglersFromEvaluations,
  type TrueAnglerRankInfo,
  type TrueRankInputMatch,
  type TrueRankInputResult,
} from '../lib/trueAnglerRank';
import type { MatchResult, Peg, SeasonFilter } from '../types/database';

interface AnglersPageProps {
  selectedSeason: SeasonFilter;
}

type SortKey =
  | 'seasonTrueRank'
  | 'allTimeTrueRank'
  | 'totalOz'
  | 'avgOz'
  | 'bestOz'
  | 'avgSecPts'
  | 'sectionWins'
  | 'avgPegRank'
  | 'matches';

interface EnrichedAnglerStatRow extends AnglerStatRow {
  seasonTrueRank: number | null;
  allTimeTrueRank: number | null;
  seasonTrueInfo: TrueAnglerRankInfo | null;
  allTimeTrueInfo: TrueAnglerRankInfo | null;
}

const LOWEST_FIRST_KEYS: SortKey[] = [
  'seasonTrueRank',
  'allTimeTrueRank',
  'avgSecPts',
  'avgPegRank',
];
const AVERAGE_SORT_KEYS: SortKey[] = ['avgOz', 'avgSecPts', 'avgPegRank'];

const ALL_TIME_SORT_OPTIONS: { key: SortKey; tableLabel: string; pillLabel: string }[] = [
  { key: 'allTimeTrueRank', tableLabel: 'All-Time True', pillLabel: 'All-Time True' },
  { key: 'totalOz', tableLabel: 'Total Wt', pillLabel: 'Total Wt' },
  { key: 'avgOz', tableLabel: 'Avg Wt', pillLabel: 'Avg Wt' },
  { key: 'bestOz', tableLabel: 'Best Wt', pillLabel: 'Best Wt' },
  { key: 'avgSecPts', tableLabel: 'Avg Sec', pillLabel: 'Avg Sec' },
  { key: 'sectionWins', tableLabel: 'Sec Wins', pillLabel: 'Sec Wins' },
  { key: 'avgPegRank', tableLabel: 'Avg Peg Rank', pillLabel: 'Avg Peg Rank' },
  { key: 'seasonTrueRank', tableLabel: 'Season True', pillLabel: 'Season True' },
  { key: 'matches', tableLabel: 'Rds', pillLabel: 'Rounds' },
];

const SEASON_SORT_OPTIONS: { key: SortKey; tableLabel: string; pillLabel: string }[] = [
  { key: 'seasonTrueRank', tableLabel: 'Season True', pillLabel: 'Season True' },
  { key: 'totalOz', tableLabel: 'Total Wt', pillLabel: 'Total Wt' },
  { key: 'avgOz', tableLabel: 'Avg Wt', pillLabel: 'Avg Wt' },
  { key: 'bestOz', tableLabel: 'Best Wt', pillLabel: 'Best Wt' },
  { key: 'avgSecPts', tableLabel: 'Avg Sec', pillLabel: 'Avg Sec' },
  { key: 'sectionWins', tableLabel: 'Sec Wins', pillLabel: 'Sec Wins' },
  { key: 'avgPegRank', tableLabel: 'Avg Peg Rank', pillLabel: 'Avg Peg Rank' },
  { key: 'allTimeTrueRank', tableLabel: 'All-Time True', pillLabel: 'All-Time True' },
  { key: 'matches', tableLabel: 'Rds', pillLabel: 'Rounds' },
];

function statCellClass(isActive: boolean): string {
  return `rounded-lg py-1 px-1 transition ${
    isActive ? 'bg-amber-100/90 ring-1 ring-amber-300' : ''
  }`;
}

function statLabelClass(isActive: boolean): string {
  return `text-[9.5px] uppercase tracking-tight whitespace-nowrap ${
    isActive ? 'text-amber-900 font-bold' : 'text-slate-400 font-semibold'
  }`;
}

function formatMatchDate(dateStr?: string | null): string {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const year = Number(parts[0]);
  const month = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const d = new Date(year, month, day);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function getShortSeasonLabel(dateStr?: string | null): string | null {
  if (!dateStr) return null;
  const parts = dateStr.split('-');
  if (parts.length !== 3) return null;
  const year = Number(parts[0]);
  const month = Number(parts[1]); // 1-12
  if (Number.isNaN(year) || Number.isNaN(month)) return null;
  const startYear = month >= 8 ? year : year - 1;
  const endYear = startYear + 1;
  return `${String(startYear).slice(-2)}/${String(endYear).slice(-2)}`;
}

function formatSignedWeight(diffOz: number): string {
  const rounded = Math.round(diffOz);
  if (rounded === 0) return '0lb 00oz';
  const sign = rounded > 0 ? '+' : '-';
  return `${sign}${formatWeight(Math.abs(rounded))}`;
}

function formatSignedScore(score: number): string {
  return `${score >= 0 ? '+' : ''}${score.toFixed(2)}`;
}

function isPureSubstitute(row: AnglerStatRow): boolean {
  return row.results.length > 0 && row.results.every((r) => r.is_substitute);
}

function getPartnerHistory(row: AnglerStatRow): {
  current: string | null;
  past: string[];
} {
  const regularResults = row.results.filter(
    (r) =>
      !r.is_substitute &&
      r.pair &&
      (r.pair.angler_1_id === row.angler.id || r.pair.angler_2_id === row.angler.id)
  );

  if (regularResults.length === 0) return { current: null, past: [] };

  const sorted = [...regularResults].sort((a, b) => {
    const dateA = a.match?.match_date ?? '';
    const dateB = b.match?.match_date ?? '';
    if (dateA !== dateB) return dateB.localeCompare(dateA);
    return (b.match?.round_number ?? 0) - (a.match?.round_number ?? 0);
  });

  const partners: string[] = [];
  for (const res of sorted) {
    const pair = res.pair;
    if (!pair) continue;
    const name =
      pair.angler_1_id === row.angler.id ? pair.angler_2?.name : pair.angler_1?.name;
    if (name && !partners.includes(name)) {
      partners.push(name);
    }
  }

  return {
    current: partners[0] ?? null,
    past: partners.slice(1),
  };
}

export function AnglersPage({ selectedSeason }: AnglersPageProps) {
  const { isAdmin } = useAdmin();
  const isSeasonView = selectedSeason !== 'ALL';

  const [results, setResults] = useState<MatchResult[]>([]);
  const [allHistoricalResults, setAllHistoricalResults] = useState<TrueRankInputResult[]>([]);
  const [allMatches, setAllMatches] = useState<TrueRankInputMatch[]>([]);
  const [pegs, setPegs] = useState<Peg[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [customMinRounds, setCustomMinRounds] = useState<number | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>(
    isSeasonView ? 'seasonTrueRank' : 'allTimeTrueRank'
  );
  const [sortAsc, setSortAsc] = useState(true);
  const [selectedAnglerId, setSelectedAnglerId] = useState<string | null>(null);
  const [showExplainer, setShowExplainer] = useState(false);

  // Validator Modal State (Step 5 Testing — Admin Only)
  const [showValidator, setShowValidator] = useState(false);
  const [validatorTab, setValidatorTab] = useState<'round' | 'leaderboard'>('round');
  const [validatorMatchId, setValidatorMatchId] = useState<string>('');
  const [validatorSection, setValidatorSection] = useState<string>('ALL');

  useEffect(() => {
    setSortKey(selectedSeason !== 'ALL' ? 'seasonTrueRank' : 'allTimeTrueRank');
    setSortAsc(true);
    setCustomMinRounds(null);
  }, [selectedSeason]);

  const visibleSortOptions = isSeasonView ? SEASON_SORT_OPTIONS : ALL_TIME_SORT_OPTIONS;

  // Load universal pegs, matches, and all-time results once for Peg Ranks & True Angler Ranks
  useEffect(() => {
    async function loadUniversalMasterData() {
      const [{ data: pegData }, { data: allResData }, { data: allMatchData }] =
        await Promise.all([
          supabase
            .from('pegs')
            .select('*')
            .order('lake', { ascending: true })
            .order('sort_order', { ascending: true }),
          supabase
            .from('match_results')
            .select(
              'id, match_id, angler_id, peg_id, section_name, total_weight_oz, is_dnw, is_substitute, angler:anglers(id, name)'
            ),
          supabase
            .from('matches')
            .select('id, season_id, round_number, title, match_date'),
        ]);

      setPegs((pegData ?? []) as Peg[]);
      setAllHistoricalResults((allResData ?? []) as unknown as TrueRankInputResult[]);
      setAllMatches((allMatchData ?? []) as TrueRankInputMatch[]);
    }

    void loadUniversalMasterData();
  }, []);

  // Load season-scoped (or All-Time) detailed results for angler stats
  useEffect(() => {
    async function loadSeasonResults() {
      setLoading(true);

      let matchIds: string[] | null = null;
      if (selectedSeason !== 'ALL') {
        const { data: matchData } = await supabase
          .from('matches')
          .select('id')
          .eq('season_id', selectedSeason);
        matchIds = (matchData ?? []).map((m: { id: string }) => m.id);
        if (matchIds.length === 0) {
          setResults([]);
          setLoading(false);
          return;
        }
      }

      let query = supabase
        .from('match_results')
        .select(
          '*, angler:anglers(*), peg:pegs(*), match:matches(*), pair:pairs(*, angler_1:anglers!pairs_angler_1_id_fkey(*), angler_2:anglers!pairs_angler_2_id_fkey(*))'
        );

      if (matchIds !== null) {
        query = query.in('match_id', matchIds);
      }

      const { data } = await query;
      setResults((data ?? []) as MatchResult[]);
      setLoading(false);
    }

    void loadSeasonResults();
  }, [selectedSeason]);

  // Precompute universal All-Time & All-Time Zone Peg Ranks
  const masterPegMap = useMemo(
    () => calculateMasterPegRanks(allHistoricalResults, pegs),
    [allHistoricalResults, pegs]
  );

  // Precompute True Angler Evaluations across all historical matches
  const { evaluations, evaluationsByResultId } = useMemo(
    () => evaluateAllTrueResults(allHistoricalResults, allMatches, pegs),
    [allHistoricalResults, allMatches, pegs]
  );

  // All-Time True Rank Map
  const allTimeTrueMap = useMemo(
    () => rankAnglersFromEvaluations(evaluations, null),
    [evaluations]
  );

  // Determine latest active season (for Season True Rank when viewing All-Time) + selected season map
  const { seasonTrueMap, currentSeasonLabel } = useMemo(() => {
    if (allMatches.length === 0 || evaluations.length === 0) {
      return {
        seasonTrueMap: new Map<string, TrueAnglerRankInfo>(),
        currentSeasonLabel: null as string | null,
      };
    }

    const matchesWithResults = new Set(evaluations.map((e) => e.matchId));
    const scoredMatches = allMatches.filter(
      (m) => m.season_id && matchesWithResults.has(m.id)
    );

    if (scoredMatches.length === 0) {
      return {
        seasonTrueMap: new Map<string, TrueAnglerRankInfo>(),
        currentSeasonLabel: null as string | null,
      };
    }

    const latestMatch = [...scoredMatches].sort((a, b) =>
      (b.match_date ?? '').localeCompare(a.match_date ?? '')
    )[0];

    const targetSeasonId = isSeasonView ? selectedSeason : latestMatch.season_id;
    const seasonMatchIds = new Set(
      allMatches.filter((m) => m.season_id === targetSeasonId).map((m) => m.id)
    );

    return {
      seasonTrueMap: rankAnglersFromEvaluations(evaluations, seasonMatchIds),
      currentSeasonLabel: getShortSeasonLabel(latestMatch.match_date),
    };
  }, [allMatches, evaluations, isSeasonView, selectedSeason]);

  // Scored matches sorted newest -> oldest for the Step 5 Round Validator
  const scoredMatchesDesc = useMemo(() => {
    const hasEval = new Set(evaluations.map((e) => e.matchId));
    return allMatches
      .filter((m) => hasEval.has(m.id))
      .sort(
        (a, b) =>
          (b.match_date ?? '').localeCompare(a.match_date ?? '') ||
          (b.round_number ?? 0) - (a.round_number ?? 0)
      );
  }, [allMatches, evaluations]);

  const activeValidatorMatchId =
    validatorMatchId && scoredMatchesDesc.some((m) => m.id === validatorMatchId)
      ? validatorMatchId
      : (scoredMatchesDesc[0]?.id ?? '');

  const validatorMatchEvaluations = useMemo(() => {
    if (!activeValidatorMatchId) return [];
    return evaluations
      .filter((e) => e.matchId === activeValidatorMatchId)
      .sort(
        (a, b) =>
          a.sectionName.localeCompare(b.sectionName) ||
          b.performanceScore - a.performanceScore
      );
  }, [evaluations, activeValidatorMatchId]);

  const validatorSections = useMemo(() => {
    return Array.from(new Set(validatorMatchEvaluations.map((e) => e.sectionName))).sort();
  }, [validatorMatchEvaluations]);

  const activeValidatorSection =
    validatorSection === 'ALL' || validatorSections.includes(validatorSection)
      ? validatorSection
      : 'ALL';

  // Calculate angler stats and attach All-Time Avg Peg Rank + True Ranks
  const anglerStats = useMemo<EnrichedAnglerStatRow[]>(() => {
    const { anglerStats: rawAnglerStats } = calculateStats(results, pegs);

    return rawAnglerStats.map((row) => {
      const drawnMasterRanks = row.results
        .map((r) => (r.peg_id ? masterPegMap.get(r.peg_id)?.masterRank ?? null : null))
        .filter((v): v is number => v !== null);

      const masterAvgPegRank =
        drawnMasterRanks.length > 0
          ? drawnMasterRanks.reduce((sum, v) => sum + v, 0) / drawnMasterRanks.length
          : null;

      const sTrue = seasonTrueMap.get(row.angler.id) ?? null;
      const aTrue = allTimeTrueMap.get(row.angler.id) ?? null;

      return {
        ...row,
        avgPegRank: masterAvgPegRank,
        seasonTrueRank: sTrue?.rank ?? null,
        allTimeTrueRank: aTrue?.rank ?? null,
        seasonTrueInfo: sTrue,
        allTimeTrueInfo: aTrue,
      };
    });
  }, [results, pegs, masterPegMap, seasonTrueMap, allTimeTrueMap]);

  const selectedAngler = useMemo(
    () => anglerStats.find((a) => a.angler.id === selectedAnglerId) ?? null,
    [anglerStats, selectedAnglerId]
  );

  const maxRounds = useMemo(() => {
    return anglerStats.reduce((max, row) => Math.max(max, row.matches), 1);
  }, [anglerStats]);

  const isAvgSort = AVERAGE_SORT_KEYS.includes(sortKey);

  const smartAvgMin = useMemo(() => {
    const target = selectedSeason === 'ALL' ? 3 : 2;
    if (maxRounds >= target) return target;
    if (maxRounds >= 2) return 2;
    return 1;
  }, [selectedSeason, maxRounds]);

  const activeMinRounds = useMemo(() => {
    if (customMinRounds !== null) {
      return customMinRounds > maxRounds ? 1 : customMinRounds;
    }
    return isAvgSort ? smartAvgMin : 1;
  }, [customMinRounds, maxRounds, isAvgSort, smartAvgMin]);

  const isAutoMinActive = customMinRounds === null && activeMinRounds > 1;

  const roundFilterOptions = useMemo(() => {
    const options: number[] = [];
    for (let n = 2; n <= maxRounds; n++) {
      options.push(n);
    }
    return options;
  }, [maxRounds]);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = anglerStats.filter((row) => {
      if (row.matches < activeMinRounds) return false;
      if (!q) return true;
      return (
        row.angler.name.toLowerCase().includes(q) ||
        row.subbedForNames.some((subName) => subName.toLowerCase().includes(q))
      );
    });

    return [...filtered].sort((a, b) => {
      if (sortKey === 'seasonTrueRank' || sortKey === 'allTimeTrueRank') {
        const infoA =
          sortKey === 'seasonTrueRank' ? a.seasonTrueInfo : a.allTimeTrueInfo;
        const infoB =
          sortKey === 'seasonTrueRank' ? b.seasonTrueInfo : b.allTimeTrueInfo;

        if (!infoA && !infoB) return a.angler.name.localeCompare(b.angler.name);
        if (!infoA) return 1;
        if (!infoB) return -1;

        if (infoA.rank !== infoB.rank) {
          return sortAsc ? infoA.rank - infoB.rank : infoB.rank - infoA.rank;
        }
        return (
          infoB.rankingScore - infoA.rankingScore ||
          b.totalOz - a.totalOz ||
          a.angler.name.localeCompare(b.angler.name)
        );
      }

      const valA = a[sortKey] ?? (sortAsc ? 9999 : -1);
      const valB = b[sortKey] ?? (sortAsc ? 9999 : -1);
      const diff = valA - valB;
      if (Math.abs(diff) > 0.0001) return sortAsc ? diff : -diff;
      return b.totalOz - a.totalOz || a.angler.name.localeCompare(b.angler.name);
    });
  }, [anglerStats, search, activeMinRounds, sortKey, sortAsc]);

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(LOWEST_FIRST_KEYS.includes(key));
      if (customMinRounds === 1 && !AVERAGE_SORT_KEYS.includes(key)) {
        setCustomMinRounds(null);
      }
    }
  }

  function handleMinSelectChange(nextVal: number) {
    if (nextVal <= 1) {
      setCustomMinRounds(isAvgSort ? 1 : null);
    } else {
      setCustomMinRounds(nextVal);
    }
  }

  function clearMinFilter() {
    setCustomMinRounds(isAvgSort ? 1 : null);
  }

  function renderDesktopCell(row: EnrichedAnglerStatRow, key: SortKey) {
    switch (key) {
      case 'seasonTrueRank':
        return (
          <td
            key={key}
            className={`py-2.5 px-2 text-right text-xs tabular-nums whitespace-nowrap ${
              row.seasonTrueInfo === null
                ? 'text-slate-400 font-medium'
                : sortKey === 'seasonTrueRank'
                  ? 'bg-amber-50/50 font-bold text-sky-950'
                  : 'font-bold text-sky-700'
            }`}
          >
            {formatRankOfTotal(row.seasonTrueInfo)}
          </td>
        );
      case 'allTimeTrueRank':
        return (
          <td
            key={key}
            className={`py-2.5 px-2 text-right text-xs font-bold text-indigo-700 tabular-nums whitespace-nowrap ${
              sortKey === 'allTimeTrueRank' ? 'bg-amber-50/50 text-indigo-950' : ''
            }`}
          >
            {formatRankOfTotal(row.allTimeTrueInfo)}
          </td>
        );
      case 'totalOz':
        return (
          <td
            key={key}
            className={`py-2.5 px-2 text-right font-bold text-slate-950 tabular-nums whitespace-nowrap ${
              sortKey === 'totalOz' ? 'bg-amber-50/50' : ''
            }`}
          >
            {formatWeight(row.totalOz)}
          </td>
        );
      case 'avgOz':
        return (
          <td
            key={key}
            className={`py-2.5 px-2 text-right text-xs font-medium text-slate-700 tabular-nums whitespace-nowrap ${
              sortKey === 'avgOz' ? 'bg-amber-50/50 font-bold text-slate-950' : ''
            }`}
          >
            {formatWeight(row.avgOz)}
          </td>
        );
      case 'bestOz':
        return (
          <td
            key={key}
            className={`py-2.5 px-2 text-right text-xs text-slate-600 tabular-nums whitespace-nowrap ${
              sortKey === 'bestOz' ? 'bg-amber-50/50 font-bold text-slate-950' : ''
            }`}
          >
            {formatWeight(row.bestOz)}
          </td>
        );
      case 'avgSecPts':
        return (
          <td
            key={key}
            className={`py-2.5 px-2 text-right text-xs text-slate-600 tabular-nums whitespace-nowrap ${
              sortKey === 'avgSecPts' ? 'bg-amber-50/50 font-bold text-slate-950' : ''
            }`}
          >
            {row.avgSecPts !== null ? row.avgSecPts.toFixed(2) : '—'}
          </td>
        );
      case 'sectionWins':
        return (
          <td
            key={key}
            className={`py-2.5 px-2 text-right whitespace-nowrap ${
              sortKey === 'sectionWins' ? 'bg-amber-50/50' : ''
            }`}
          >
            {row.sectionWins > 0 ? (
              <span className="inline-flex items-center text-xs font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                {row.sectionWins}
              </span>
            ) : (
              <span className="text-xs text-slate-400">0</span>
            )}
          </td>
        );
      case 'avgPegRank':
        return (
          <td
            key={key}
            className={`py-2.5 px-2 text-right text-xs font-medium text-indigo-700 tabular-nums whitespace-nowrap ${
              sortKey === 'avgPegRank' ? 'bg-amber-50/50 font-bold text-indigo-900' : ''
            }`}
          >
            {row.avgPegRank !== null ? `#${row.avgPegRank.toFixed(1)}` : '—'}
          </td>
        );
      case 'matches':
        return (
          <td
            key={key}
            className={`py-2.5 pl-2 pr-3 text-right text-xs text-slate-500 tabular-nums ${
              sortKey === 'matches' ? 'bg-amber-50/50 font-bold text-slate-950' : ''
            }`}
          >
            {row.matches}
          </td>
        );
    }
  }

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
        Loading angler stats...
      </div>
    );
  }

  const isFiltered = activeMinRounds > 1 || search.trim().length > 0;
  const selectedPartners = selectedAngler
    ? getPartnerHistory(selectedAngler)
    : { current: null, past: [] };
  const selectedIsOnlySub = selectedAngler ? isPureSubstitute(selectedAngler) : false;

  const activeLeaderboardMap = isSeasonView ? seasonTrueMap : allTimeTrueMap;
  const validatorLeaderboardRows = Array.from(activeLeaderboardMap.values()).sort(
    (a, b) => a.rank - b.rank || b.rankingScore - a.rankingScore
  );

  return (
    <div className="space-y-4">
      {/* Search + Minimum Rounds Filter Bar */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search angler..."
            className="w-full pl-10 pr-8 py-2.5 text-sm bg-white border border-slate-200 rounded-2xl shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {maxRounds > 1 && (
          <select
            aria-label="Minimum rounds fished"
            value={activeMinRounds}
            onChange={(e) => handleMinSelectChange(Number(e.target.value))}
            className={`shrink-0 px-3 py-2.5 text-xs sm:text-sm font-semibold rounded-2xl border shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-900 transition cursor-pointer ${
              activeMinRounds > 1
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <option value={1} className="bg-white text-slate-900">
              Min Rds: All
            </option>
            {roundFilterOptions.map((count) => (
              <option key={count} value={count} className="bg-white text-slate-900">
                Min: {count}+ rds
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Main Card Container */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-bold text-slate-900 text-sm sm:text-base">
                Individual Angler Stats (
                {isFiltered
                  ? `${filteredAndSorted.length} of ${anglerStats.length}`
                  : filteredAndSorted.length}
                )
              </h2>
              <p className="text-[11px] text-slate-500">
                Sort by stat below • Tap any angler for full history
                <br />
                Select the season from the drop down menu above
              </p>
            </div>

            {(isAdmin || activeMinRounds > 1) && (
              <div className="flex items-center gap-1.5 shrink-0">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setShowValidator(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-900 text-white hover:bg-slate-800 transition"
                  >
                    <Activity className="w-3.5 h-3.5 text-amber-400" />
                    <span>Validate Formula</span>
                  </button>
                )}

                {activeMinRounds > 1 && (
                  <button
                    type="button"
                    onClick={clearMinFilter}
                    title="Show all anglers including 1-round anglers"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-900 hover:bg-amber-200 transition"
                  >
                    <span>
                      {isAutoMinActive ? `Auto: ${activeMinRounds}+` : `${activeMinRounds}+ rds`}
                    </span>
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Expandable True Rank Explainer */}
          <div className="rounded-xl bg-indigo-50/80 border border-indigo-200/80 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowExplainer((prev) => !prev)}
              aria-expanded={showExplainer}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-indigo-100/60 transition"
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-950">
                <Info className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span>True Rank Explainer</span>
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 shrink-0">
                <span>{showExplainer ? 'Click to hide' : 'Click to expand'}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    showExplainer ? 'rotate-180' : ''
                  }`}
                />
              </span>
            </button>

            {showExplainer && (
              <div className="px-3 pb-2.5 pt-2 border-t border-indigo-200/60 space-y-1.5 text-[11px] leading-relaxed text-slate-600">
                <p>
                  <strong className="text-slate-800">Expected Peg Weight:</strong>{' '}
                  For every round, each peg gets a realistic expected weight based on how it performed relative to its section in surrounding matches (60% closest 5, 25% next 5, 15% older), combined with how the other pegs in that exact 5-peg section fished on the day.
                </p>
                <p>
                  <strong className="text-slate-800">Season Hindsight:</strong>{' '}
                  Early in a campaign, expectations lean on past winters. As new rounds are logged, they automatically refine peg expectations across the whole season—so a historically poor peg that holds fish all winter (or an old flyer that switches off) is judged on its true form that year.
                </p>
                <p>
                  <strong className="text-slate-800">True Rank:</strong>{' '}
                  Measures how consistently an angler beats their peg&apos;s expected weight, adjusted for section variation so +5lb on a tough section counts more than +5lb in a high-weight bagging section.{' '}
                  <strong className="text-slate-800">Season True</strong> covers the selected{!isSeasonView && currentSeasonLabel ? ` (${currentSeasonLabel})` : ''} season;{' '}
                  <strong className="text-slate-800">All-Time True</strong> covers every match on record.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Mobile Sort Pills */}
        <div className="sm:hidden px-3 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto">
          {visibleSortOptions.map(({ key, pillLabel }) => {
            const active = sortKey === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => handleSort(key)}
                className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                  active
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span>{pillLabel}</span>
                {active &&
                  (sortAsc ? (
                    <ArrowUp className="w-3 h-3 text-amber-400" />
                  ) : (
                    <ArrowDown className="w-3 h-3 text-amber-400" />
                  ))}
              </button>
            );
          })}
        </div>

        {filteredAndSorted.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm text-slate-500">No anglers match your current filters.</p>
            {isFiltered && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  clearMinFilter();
                }}
                className="text-xs font-semibold text-slate-900 underline hover:text-slate-700"
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Card List (Full-Width Name + Symmetrical 3x3 Stat Grid) */}
            <div className="sm:hidden divide-y divide-slate-100">
              {filteredAndSorted.map((row, idx) => {
                const displayRank = idx + 1;
                const onlySub = isPureSubstitute(row);

                return (
                  <button
                    key={row.angler.id}
                    type="button"
                    onClick={() => setSelectedAnglerId(row.angler.id)}
                    className="w-full text-left px-3 py-3 hover:bg-amber-50/60 active:bg-amber-50 transition space-y-2.5"
                  >
                    {/* Top Row: Rank & Full Angler Name */}
                    <div className="flex items-start gap-2.5">
                      <span
                        className={`mt-0.5 min-w-[26px] h-6 px-1.5 rounded-full text-xs font-bold inline-flex items-center justify-center shrink-0 ${
                          displayRank <= 5
                            ? 'bg-amber-400 text-slate-950'
                            : displayRank <= 15
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        #{displayRank}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-sm text-slate-900 leading-snug">
                            {row.angler.name}
                          </span>
                          {onlySub && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                              SUB
                            </span>
                          )}
                        </div>
                        {onlySub && row.subbedForNames.length > 0 && (
                          <div className="text-[11px] text-amber-700 mt-0.5">
                            Sub for {row.subbedForNames.join(', ')}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Full-Width 3x3 Stat Grid */}
                    <div className="bg-slate-50/90 rounded-xl p-1.5 border border-slate-200/80 grid grid-cols-3 gap-1 text-center">
                      {/* Row 1: Total Wt, Avg Wt, Best Wt */}
                      <div className={statCellClass(sortKey === 'totalOz')}>
                        <div className={statLabelClass(sortKey === 'totalOz')}>
                          Total Wt
                        </div>
                        <div
                          className={`text-[11px] tabular-nums whitespace-nowrap ${
                            sortKey === 'totalOz'
                              ? 'font-extrabold text-slate-950'
                              : 'font-bold text-slate-900'
                          }`}
                        >
                          {formatWeight(row.totalOz)}
                        </div>
                      </div>

                      <div className={statCellClass(sortKey === 'avgOz')}>
                        <div className={statLabelClass(sortKey === 'avgOz')}>
                          Avg Wt
                        </div>
                        <div
                          className={`text-[11px] tabular-nums whitespace-nowrap ${
                            sortKey === 'avgOz'
                              ? 'font-extrabold text-slate-950'
                              : 'font-semibold text-slate-700'
                          }`}
                        >
                          {formatWeight(row.avgOz)}
                        </div>
                      </div>

                      <div className={statCellClass(sortKey === 'bestOz')}>
                        <div className={statLabelClass(sortKey === 'bestOz')}>
                          Best Wt
                        </div>
                        <div
                          className={`text-[11px] tabular-nums whitespace-nowrap ${
                            sortKey === 'bestOz'
                              ? 'font-extrabold text-slate-950'
                              : 'font-semibold text-slate-700'
                          }`}
                        >
                          {formatWeight(row.bestOz)}
                        </div>
                      </div>

                      {/* Row 2: Season True, All-Time True, Avg Peg Rank */}
                      <div className={statCellClass(sortKey === 'seasonTrueRank')}>
                        <div className={statLabelClass(sortKey === 'seasonTrueRank')}>
                          Season True
                        </div>
                        <div
                          className={`text-[11px] tabular-nums whitespace-nowrap ${
                            row.seasonTrueInfo === null
                              ? 'font-semibold text-slate-400'
                              : sortKey === 'seasonTrueRank'
                                ? 'font-extrabold text-sky-950'
                                : 'font-bold text-sky-700'
                          }`}
                        >
                          {formatRankOfTotal(row.seasonTrueInfo)}
                        </div>
                      </div>

                      <div className={statCellClass(sortKey === 'allTimeTrueRank')}>
                        <div className={statLabelClass(sortKey === 'allTimeTrueRank')}>
                          All-Time True
                        </div>
                        <div
                          className={`text-[11px] tabular-nums whitespace-nowrap ${
                            sortKey === 'allTimeTrueRank'
                              ? 'font-extrabold text-indigo-950'
                              : 'font-bold text-indigo-700'
                          }`}
                        >
                          {formatRankOfTotal(row.allTimeTrueInfo)}
                        </div>
                      </div>

                      <div className={statCellClass(sortKey === 'avgPegRank')}>
                        <div className={statLabelClass(sortKey === 'avgPegRank')}>
                          Avg Peg Rank
                        </div>
                        <div
                          className={`text-[11px] tabular-nums whitespace-nowrap ${
                            sortKey === 'avgPegRank'
                              ? 'font-extrabold text-slate-950'
                              : 'font-semibold text-slate-700'
                          }`}
                        >
                          {row.avgPegRank !== null ? `#${row.avgPegRank.toFixed(1)}` : '—'}
                        </div>
                      </div>

                      {/* Row 3: Avg Sec, Sec Wins, Rounds */}
                      <div className={statCellClass(sortKey === 'avgSecPts')}>
                        <div className={statLabelClass(sortKey === 'avgSecPts')}>
                          Avg Sec
                        </div>
                        <div
                          className={`text-[11px] tabular-nums whitespace-nowrap ${
                            sortKey === 'avgSecPts'
                              ? 'font-extrabold text-slate-950'
                              : 'font-semibold text-slate-700'
                          }`}
                        >
                          {row.avgSecPts !== null ? row.avgSecPts.toFixed(2) : '—'}
                        </div>
                      </div>

                      <div className={statCellClass(sortKey === 'sectionWins')}>
                        <div className={statLabelClass(sortKey === 'sectionWins')}>
                          Sec Wins
                        </div>
                        <div
                          className={`text-[11px] tabular-nums whitespace-nowrap ${
                            sortKey === 'sectionWins'
                              ? row.sectionWins > 0
                                ? 'font-extrabold text-emerald-900'
                                : 'font-extrabold text-slate-800'
                              : row.sectionWins > 0
                                ? 'font-bold text-emerald-700'
                                : 'font-bold text-slate-400'
                          }`}
                        >
                          {row.sectionWins}
                        </div>
                      </div>

                      <div className={statCellClass(sortKey === 'matches')}>
                        <div className={statLabelClass(sortKey === 'matches')}>
                          Rounds
                        </div>
                        <div
                          className={`text-[11px] tabular-nums whitespace-nowrap ${
                            sortKey === 'matches'
                              ? 'font-extrabold text-slate-950'
                              : 'font-semibold text-slate-700'
                          }`}
                        >
                          {row.matches}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Desktop Full Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 pl-3 pr-2 w-8">#</th>
                    <th className="py-2.5 px-2 sticky left-0 bg-slate-50 z-10">Angler</th>
                    {visibleSortOptions.map(({ key, tableLabel }) => {
                      const active = sortKey === key;
                      return (
                        <th
                          key={key}
                          onClick={() => handleSort(key)}
                          className={`py-2.5 px-2 text-right whitespace-nowrap cursor-pointer select-none transition ${
                            active
                              ? 'bg-amber-50 text-slate-950 font-bold'
                              : 'hover:text-slate-900'
                          }`}
                        >
                          <span className="inline-flex items-center gap-0.5 justify-end">
                            {tableLabel}
                            {active ? (
                              sortAsc ? (
                                <ArrowUp className="w-3 h-3 text-amber-600" />
                              ) : (
                                <ArrowDown className="w-3 h-3 text-amber-600" />
                              )
                            ) : (
                              <ArrowUpDown className="w-3 h-3 text-slate-300" />
                            )}
                          </span>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredAndSorted.map((row, idx) => {
                    const onlySub = isPureSubstitute(row);

                    return (
                      <tr
                        key={row.angler.id}
                        onClick={() => setSelectedAnglerId(row.angler.id)}
                        className="group cursor-pointer hover:bg-amber-50/60 transition"
                      >
                        <td className="py-2.5 pl-3 pr-2 text-xs font-semibold text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-2 font-medium text-slate-900 whitespace-nowrap sticky left-0 bg-white group-hover:bg-amber-50/60 transition">
                          <div className="flex items-center gap-1.5">
                            <span>{row.angler.name}</span>
                            {onlySub && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                SUB
                              </span>
                            )}
                          </div>
                          {onlySub && row.subbedForNames.length > 0 && (
                            <div className="text-[11px] font-normal text-amber-700">
                              Sub for {row.subbedForNames.join(', ')}
                            </div>
                          )}
                        </td>
                        {visibleSortOptions.map(({ key }) => renderDesktopCell(row, key))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Tap-to-Open Angler Profile Modal */}
      {selectedAngler && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedAnglerId(null)}
        >
          <div
            className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg h-[85vh] sm:h-auto sm:max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-4 bg-slate-900 text-white shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-1.5 text-xs text-amber-400 font-semibold">
                    <Users className="w-3.5 h-3.5" />
                    <span>
                      {selectedIsOnlySub ? 'Substitute / Guest' : 'League Angler'}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold mt-0.5">{selectedAngler.angler.name}</h3>
                  {selectedPartners.current ? (
                    <div className="mt-0.5 space-y-0.5">
                      <p className="text-xs text-slate-300">
                        Partner: <strong className="text-white">{selectedPartners.current}</strong>
                      </p>
                      {selectedPartners.past.length > 0 && (
                        <p className="text-[11px] text-slate-400">
                          Past: {selectedPartners.past.join(', ')}
                        </p>
                      )}
                    </div>
                  ) : selectedIsOnlySub && selectedAngler.subbedForNames.length > 0 ? (
                    <p className="text-xs text-amber-300 mt-0.5">
                      Subbed for {selectedAngler.subbedForNames.join(', ')}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedAnglerId(null)}
                  className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Single-Line True Rank Pills */}
              {(selectedAngler.seasonTrueInfo || selectedAngler.allTimeTrueInfo) && (
                <div className="mt-2.5 flex items-center gap-1.5 flex-nowrap">
                  {selectedAngler.seasonTrueInfo && (
                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-sky-400 text-slate-950 whitespace-nowrap shrink-0">
                      {isSeasonView
                        ? `Season True: ${formatRankOfTotal(selectedAngler.seasonTrueInfo)}`
                        : currentSeasonLabel
                          ? `${currentSeasonLabel} True: ${formatRankOfTotal(selectedAngler.seasonTrueInfo)}`
                          : `Season True: ${formatRankOfTotal(selectedAngler.seasonTrueInfo)}`}
                    </span>
                  )}
                  {selectedAngler.allTimeTrueInfo && (
                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 whitespace-nowrap shrink-0">
                      All-Time True: {formatRankOfTotal(selectedAngler.allTimeTrueInfo)}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Summary Stat Cards */}
            <div className="grid grid-cols-4 gap-2 p-3.5 bg-slate-50 border-b border-slate-200 text-center shrink-0">
              <div className="bg-white rounded-xl border border-slate-200 p-2">
                <div className="text-[10px] font-semibold uppercase text-slate-400">Total Wt</div>
                <div className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums">
                  {formatWeight(selectedAngler.totalOz)}
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-2">
                <div className="text-[10px] font-semibold uppercase text-slate-400">Avg Sec</div>
                <div className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums">
                  {selectedAngler.avgSecPts !== null ? selectedAngler.avgSecPts.toFixed(2) : '—'}
                  <span className="text-[10px] font-normal text-slate-400 ml-0.5">
                    (
                    {Number.isInteger(selectedAngler.totalSecPts)
                      ? selectedAngler.totalSecPts
                      : selectedAngler.totalSecPts.toFixed(1)}
                    )
                  </span>
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 px-1.5 py-2">
                <div className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-tight text-slate-400 whitespace-nowrap">
                  Avg Peg Rank
                </div>
                <div className="text-xs sm:text-sm font-bold text-indigo-700 tabular-nums">
                  {selectedAngler.avgPegRank !== null
                    ? `#${selectedAngler.avgPegRank.toFixed(1)}`
                    : '—'}
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-2">
                <div className="text-[10px] font-semibold uppercase text-slate-400">Sec Wins</div>
                <div className="text-xs sm:text-sm font-bold text-emerald-700">
                  {selectedAngler.sectionWins}
                </div>
              </div>
            </div>

            {/* Match History — Mini-Card per Round */}
            <div className="flex-1 p-3 bg-slate-100/70 overflow-y-auto space-y-2.5">
              {selectedAngler.results.map((res) => {
                const masterInfo = res.peg_id ? masterPegMap.get(res.peg_id) : undefined;
                const trueEval = evaluationsByResultId.get(res.id);
                const roundLabel = res.match?.title ?? `Round ${res.match?.round_number ?? '?'}`;
                const shortSeason = getShortSeasonLabel(res.match?.match_date);

                return (
                  <div
                    key={res.id}
                    className="bg-white rounded-xl border border-slate-200/90 shadow-sm overflow-hidden"
                  >
                    {/* Card Header Strip: Round + Season Pill & Full Date */}
                    <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-md bg-slate-900 text-white whitespace-nowrap">
                          {shortSeason ? `${roundLabel} - ${shortSeason}` : roundLabel}
                        </span>
                        {res.is_substitute && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 truncate">
                            {res.subbedForName ? `SUB for ${res.subbedForName}` : 'SUB'}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-semibold text-slate-600 whitespace-nowrap shrink-0">
                        {formatMatchDate(res.match?.match_date)}
                      </span>
                    </div>

                    {/* Card Body: Uniform Peg Bubble + Weight/Section Column */}
                    <div className="p-3 flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1 flex flex-col items-start gap-1.5 px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200/90">
                        <span className="text-xs font-semibold text-slate-800 whitespace-nowrap">
                          {res.peg
                            ? `${res.peg.lake} — Peg ${res.peg.peg_number}`
                            : 'No peg recorded'}
                        </span>
                        {masterInfo && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-indigo-100/80 text-indigo-800 whitespace-nowrap">
                              All-Time #{masterInfo.masterRank}
                            </span>
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 whitespace-nowrap">
                              All-Time Zone #{masterInfo.zoneRank}
                            </span>
                          </div>
                        )}
                        {trueEval && (
                          <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                            <span className="text-slate-500 font-medium whitespace-nowrap">
                              Exp:{' '}
                              <strong className="text-slate-800">
                                {formatWeight(Math.round(trueEval.expectedOz))}
                              </strong>
                            </span>
                            <span
                              className={`font-bold px-1.5 py-0.5 rounded whitespace-nowrap tabular-nums ${
                                trueEval.performanceScore >= 0
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              True {formatSignedScore(trueEval.performanceScore)}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="w-[92px] shrink-0 text-right flex flex-col items-end">
                        <span className="text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatWeight(res.total_weight_oz, res.is_dnw)}
                        </span>
                        {res.sectionRank !== null && (
                          <div className="text-[11px] text-slate-500 mt-0.5 whitespace-nowrap">
                            {formatOrdinal(res.sectionRank)} of {res.sectionSize} in sec
                          </div>
                        )}
                        {res.isSectionWin && (
                          <span className="mt-1 inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 whitespace-nowrap">
                            <Award className="w-3 h-3" />
                            SEC
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Step 5: True Rank Formula Validator Modal (Admin Mode Only) */}
      {isAdmin && showValidator && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowValidator(false)}
        >
          <div
            className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-4 sm:px-5 py-3.5 bg-slate-900 text-white shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base sm:text-lg font-bold">
                    True Rank Formula Validator
                  </h3>
                  <p className="text-[11px] text-slate-300">
                    Audit expected peg weights, section conditions &amp; scores on real rounds
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowValidator(false)}
                  className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setValidatorTab('round')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    validatorTab === 'round'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  Round-by-Round Audit
                </button>
                <button
                  type="button"
                  onClick={() => setValidatorTab('leaderboard')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    validatorTab === 'leaderboard'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  Smoothed vs Raw Avg ({isSeasonView ? 'Season' : 'All-Time'})
                </button>
              </div>
            </div>

            {validatorTab === 'round' ? (
              <>
                {/* Match + Section Picker */}
                <div className="p-3 bg-slate-50 border-b border-slate-200 space-y-2 shrink-0">
                  <select
                    value={activeValidatorMatchId}
                    onChange={(e) => {
                      setValidatorMatchId(e.target.value);
                      setValidatorSection('ALL');
                    }}
                    className="w-full px-3 py-2 text-xs sm:text-sm font-semibold bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900"
                  >
                    {scoredMatchesDesc.map((m) => {
                      const sLbl = getShortSeasonLabel(m.match_date);
                      const rLbl = m.title ?? `Round ${m.round_number ?? '?'}`;
                      return (
                        <option key={m.id} value={m.id}>
                          {sLbl ? `${sLbl} — ` : ''}
                          {rLbl} ({formatMatchDate(m.match_date)})
                        </option>
                      );
                    })}
                  </select>

                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    <button
                      type="button"
                      onClick={() => setValidatorSection('ALL')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap border transition ${
                        activeValidatorSection === 'ALL'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      All Sections ({validatorSections.length})
                    </button>
                    {validatorSections.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setValidatorSection(sec)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap border transition ${
                          activeValidatorSection === sec
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        {sec}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Section-Grouped Breakdown */}
                <div className="flex-1 p-3 bg-slate-100/70 overflow-y-auto space-y-3">
                  {validatorSections
                    .filter(
                      (sec) =>
                        activeValidatorSection === 'ALL' || sec === activeValidatorSection
                    )
                    .map((sec) => {
                      const secRows = validatorMatchEvaluations.filter(
                        (e) => e.sectionName === sec
                      );
                      const secAvgOz =
                        secRows.reduce((s, r) => s + r.actualOz, 0) /
                        Math.max(1, secRows.length);

                      return (
                        <div
                          key={sec}
                          className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden"
                        >
                          <div className="px-3 py-2 bg-slate-900 text-white flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold">{sec}</span>
                            <span className="text-slate-300 tabular-nums">
                              Sec Avg:{' '}
                              <strong className="text-white">
                                {formatWeight(Math.round(secAvgOz))}
                              </strong>{' '}
                              • {secRows.length} pegs
                            </span>
                          </div>

                          <div className="divide-y divide-slate-100">
                            {secRows.map((ev) => (
                              <div key={ev.resultId} className="p-2.5 space-y-1.5 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <span className="font-bold text-slate-900">
                                      {ev.anglerName}
                                    </span>
                                    <span className="text-slate-500 ml-1.5">
                                      {ev.pegLabel}
                                    </span>
                                  </div>
                                  <span
                                    className={`font-extrabold px-2 py-0.5 rounded-md tabular-nums shrink-0 ${
                                      ev.performanceScore >= 0
                                        ? 'bg-emerald-100 text-emerald-900'
                                        : 'bg-rose-100 text-rose-900'
                                    }`}
                                  >
                                    {formatSignedScore(ev.performanceScore)}
                                  </span>
                                </div>

                                <div className="grid grid-cols-4 gap-1.5 bg-slate-50 rounded-lg p-1.5 border border-slate-200/70 text-center text-[10.5px] tabular-nums">
                                  <div>
                                    <div className="text-[9px] uppercase text-slate-400 font-semibold">
                                      Peg Factor
                                    </div>
                                    <div className="font-semibold text-indigo-700">
                                      {ev.pegFactor.toFixed(2)}× ({ev.pegPriorSamples})
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-[9px] uppercase text-slate-400 font-semibold">
                                      Expected
                                    </div>
                                    <div className="font-semibold text-slate-700">
                                      {formatWeight(Math.round(ev.expectedOz))}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-[9px] uppercase text-slate-400 font-semibold">
                                      Actual
                                    </div>
                                    <div className="font-bold text-slate-950">
                                      {formatWeight(ev.actualOz, ev.isDnw)}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-[9px] uppercase text-slate-400 font-semibold">
                                      vs Exp
                                    </div>
                                    <div
                                      className={`font-bold ${
                                        ev.diffOz >= 0 ? 'text-emerald-700' : 'text-rose-700'
                                      }`}
                                    >
                                      {formatSignedWeight(ev.diffOz)}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </>
            ) : (
              /* Leaderboard Comparison: Smoothed vs Raw Average */
              <div className="flex-1 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500 sticky top-0">
                      <th className="py-2 pl-3 pr-2">True Rank</th>
                      <th className="py-2 px-2">Angler</th>
                      <th className="py-2 px-2 text-right">Rds</th>
                      <th className="py-2 px-2 text-right">Smoothed</th>
                      <th className="py-2 pl-2 pr-3 text-right">Raw Avg (Rank)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {validatorLeaderboardRows.map((r) => (
                      <tr key={r.anglerId} className="hover:bg-slate-50">
                        <td className="py-2 pl-3 pr-2 font-bold text-slate-900 whitespace-nowrap">
                          {formatRankOfTotal(r)}
                        </td>
                        <td className="py-2 px-2 font-semibold text-slate-800">
                          {r.anglerName}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums text-slate-500">
                          {r.matches}
                        </td>
                        <td className="py-2 px-2 text-right font-bold tabular-nums text-indigo-700">
                          {formatSignedScore(r.rankingScore)}
                        </td>
                        <td className="py-2 pl-2 pr-3 text-right tabular-nums text-slate-600 whitespace-nowrap">
                          {formatSignedScore(r.rawAvgScore)} (#{r.rawRank})
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
