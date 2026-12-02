import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  ChevronDown,
  Info,
  MapPin,
  Search,
  X,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatWeight } from '../lib/weights';
import { calculateStats, formatOrdinal, type PegStatRow } from '../lib/stats';
import {
  calculateMasterPegRanks,
  type HistoricalResultLite,
  type MasterPegRankInfo,
} from '../lib/masterPegRank';
import type { MatchResult, Peg, SeasonFilter } from '../types/database';

interface PegsPageProps {
  selectedSeason: SeasonFilter;
}

interface MatchLite {
  id: string;
  season_id: string | null;
  match_date: string | null;
}

type SortKey =
  | 'seasonRank'
  | 'seasonZoneRank'
  | 'allTimeRank'
  | 'allTimeZoneRank'
  | 'sort_order'
  | 'totalOz'
  | 'avgOz'
  | 'bestOz'
  | 'avgSectionPos'
  | 'sectionWins'
  | 'timesFished';

type TableColumnKey = Exclude<SortKey, 'sort_order'>;

interface EnrichedPegStatRow extends PegStatRow {
  seasonRank: number | null;
  seasonZoneRank: number | null;
  allTimeRank: number | null;
  allTimeZoneRank: number | null;
  masterInfo: MasterPegRankInfo | null;
}

const LOWEST_FIRST_KEYS: SortKey[] = [
  'seasonRank',
  'seasonZoneRank',
  'allTimeRank',
  'allTimeZoneRank',
  'sort_order',
  'avgSectionPos',
];
const AVERAGE_SORT_KEYS: SortKey[] = ['avgOz', 'avgSectionPos'];

const ALL_TIME_SORT_OPTIONS: { key: SortKey; pillLabel: string }[] = [
  { key: 'allTimeRank', pillLabel: 'All-Time Rank' },
  { key: 'allTimeZoneRank', pillLabel: 'All-Time Zone' },
  { key: 'totalOz', pillLabel: 'Total Wt' },
  { key: 'avgOz', pillLabel: 'Avg Wt' },
  { key: 'bestOz', pillLabel: 'Best Wt' },
  { key: 'avgSectionPos', pillLabel: 'Avg Sec' },
  { key: 'sectionWins', pillLabel: 'Sec Wins' },
  { key: 'seasonRank', pillLabel: 'Season Rank' },
  { key: 'seasonZoneRank', pillLabel: 'Season Zone' },
  { key: 'timesFished', pillLabel: 'Fished' },
  { key: 'sort_order', pillLabel: 'Peg #' },
];

const SEASON_SORT_OPTIONS: { key: SortKey; pillLabel: string }[] = [
  { key: 'seasonRank', pillLabel: 'Season Rank' },
  { key: 'seasonZoneRank', pillLabel: 'Season Zone' },
  { key: 'totalOz', pillLabel: 'Total Wt' },
  { key: 'avgOz', pillLabel: 'Avg Wt' },
  { key: 'bestOz', pillLabel: 'Best Wt' },
  { key: 'avgSectionPos', pillLabel: 'Avg Sec' },
  { key: 'sectionWins', pillLabel: 'Sec Wins' },
  { key: 'allTimeRank', pillLabel: 'All-Time Rank' },
  { key: 'allTimeZoneRank', pillLabel: 'All-Time Zone' },
  { key: 'timesFished', pillLabel: 'Fished' },
  { key: 'sort_order', pillLabel: 'Peg #' },
];

const ALL_TIME_TABLE_COLUMNS: { key: TableColumnKey; label: string }[] = [
  { key: 'allTimeRank', label: 'All-Time Rank' },
  { key: 'allTimeZoneRank', label: 'All-Time Zone' },
  { key: 'totalOz', label: 'Total Wt' },
  { key: 'avgOz', label: 'Avg Wt' },
  { key: 'bestOz', label: 'Best Wt' },
  { key: 'avgSectionPos', label: 'Avg Sec' },
  { key: 'sectionWins', label: 'Sec Wins' },
  { key: 'seasonRank', label: 'Season Rank' },
  { key: 'seasonZoneRank', label: 'Season Zone' },
  { key: 'timesFished', label: 'Fished' },
];

const SEASON_TABLE_COLUMNS: { key: TableColumnKey; label: string }[] = [
  { key: 'seasonRank', label: 'Season Rank' },
  { key: 'seasonZoneRank', label: 'Season Zone' },
  { key: 'totalOz', label: 'Total Wt' },
  { key: 'avgOz', label: 'Avg Wt' },
  { key: 'bestOz', label: 'Best Wt' },
  { key: 'avgSectionPos', label: 'Avg Sec' },
  { key: 'sectionWins', label: 'Sec Wins' },
  { key: 'allTimeRank', label: 'All-Time Rank' },
  { key: 'allTimeZoneRank', label: 'All-Time Zone' },
  { key: 'timesFished', label: 'Fished' },
];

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

function pegStatCellClass(isActive: boolean): string {
  return `rounded-lg py-1 px-1 transition ${
    isActive ? 'bg-amber-100/90 ring-1 ring-amber-300' : ''
  }`;
}

function pegStatLabelClass(isActive: boolean): string {
  return `text-[9.5px] uppercase tracking-tight whitespace-nowrap ${
    isActive ? 'text-amber-900 font-bold' : 'text-slate-400 font-semibold'
  }`;
}

interface LakeTheme {
  rowBorder: string;
  pill: string;
  dot: string;
  modalPill: string;
}

function getLakeTheme(lake: string): LakeTheme {
  switch (lake) {
    case 'Moat (Outer)':
      return {
        rowBorder: 'border-l-4 border-l-blue-500',
        pill: 'bg-blue-50 text-blue-700 border-blue-200',
        dot: 'bg-blue-500',
        modalPill: 'bg-blue-500/20 text-blue-200 border-blue-400/30',
      };
    case 'Moat (Island)':
      return {
        rowBorder: 'border-l-4 border-l-indigo-500',
        pill: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        dot: 'bg-indigo-500',
        modalPill: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/30',
      };
    case 'Bridge (Outer)':
      return {
        rowBorder: 'border-l-4 border-l-emerald-600',
        pill: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        dot: 'bg-emerald-600',
        modalPill: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30',
      };
    case 'Croft':
      return {
        rowBorder: 'border-l-4 border-l-lime-500',
        pill: 'bg-lime-50 text-lime-800 border-lime-300',
        dot: 'bg-lime-500',
        modalPill: 'bg-lime-500/20 text-lime-200 border-lime-300/30',
      };
    default:
      return {
        rowBorder: 'border-l-4 border-l-slate-300',
        pill: 'bg-slate-100 text-slate-700 border-slate-200',
        dot: 'bg-slate-400',
        modalPill: 'bg-slate-800 text-slate-200 border-slate-700',
      };
  }
}

export function PegsPage({ selectedSeason }: PegsPageProps) {
  const isSeasonView = selectedSeason !== 'ALL';

  const [pegs, setPegs] = useState<Peg[]>([]);
  const [allHistoricalResults, setAllHistoricalResults] = useState<HistoricalResultLite[]>([]);
  const [allMatches, setAllMatches] = useState<MatchLite[]>([]);
  const [results, setResults] = useState<MatchResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [lakeFilter, setLakeFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [customMinFished, setCustomMinFished] = useState<number | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>(isSeasonView ? 'seasonRank' : 'allTimeRank');
  const [sortAsc, setSortAsc] = useState(true);
  const [selectedPegId, setSelectedPegId] = useState<string | null>(null);
  const [showExplainer, setShowExplainer] = useState(false);

  useEffect(() => {
    setSortKey(selectedSeason !== 'ALL' ? 'seasonRank' : 'allTimeRank');
    setSortAsc(true);
    setCustomMinFished(null);
  }, [selectedSeason]);

  const visibleSortOptions = isSeasonView ? SEASON_SORT_OPTIONS : ALL_TIME_SORT_OPTIONS;
  const visibleTableColumns = isSeasonView ? SEASON_TABLE_COLUMNS : ALL_TIME_TABLE_COLUMNS;

  // Load universal pegs, matches, and lightweight all-time results once
  useEffect(() => {
    async function loadUniversalMasterData() {
      const [{ data: pegData }, { data: allResData }, { data: allMatchData }] = await Promise.all([
        supabase
          .from('pegs')
          .select('*')
          .order('lake', { ascending: true })
          .order('sort_order', { ascending: true }),
        supabase
          .from('match_results')
          .select('match_id, peg_id, total_weight_oz, is_dnw'),
        supabase
          .from('matches')
          .select('id, season_id, match_date'),
      ]);

      setPegs((pegData ?? []) as Peg[]);
      setAllHistoricalResults((allResData ?? []) as HistoricalResultLite[]);
      setAllMatches((allMatchData ?? []) as MatchLite[]);
    }

    void loadUniversalMasterData();
  }, []);

  // Load season-scoped (or All-Time) detailed results for peg stats
  useEffect(() => {
    async function loadPegData() {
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
        .select('*, angler:anglers(*), match:matches(*)');

      if (matchIds !== null) {
        query = query.in('match_id', matchIds);
      }

      const { data: resData } = await query;
      setResults((resData ?? []) as MatchResult[]);
      setLoading(false);
    }

    void loadPegData();
  }, [selectedSeason]);

  const masterPegMap = useMemo(
    () => calculateMasterPegRanks(allHistoricalResults, pegs),
    [allHistoricalResults, pegs]
  );

  // Determine the latest active season with recorded results (used for Season Rank & Zone on All-Time view)
  const { currentSeasonPegMap, currentSeasonLabel } = useMemo(() => {
    if (allMatches.length === 0 || allHistoricalResults.length === 0) {
      return {
        currentSeasonPegMap: new Map<string, MasterPegRankInfo>(),
        currentSeasonLabel: null as string | null,
      };
    }

    const matchesWithResults = new Set(allHistoricalResults.map((r) => r.match_id));
    const scoredMatches = allMatches.filter(
      (m) => m.season_id && matchesWithResults.has(m.id)
    );
    const pool = scoredMatches.length > 0 ? scoredMatches : allMatches.filter((m) => m.season_id);

    if (pool.length === 0) {
      return {
        currentSeasonPegMap: new Map<string, MasterPegRankInfo>(),
        currentSeasonLabel: null as string | null,
      };
    }

    const latestMatch = [...pool].sort((a, b) =>
      (b.match_date ?? '').localeCompare(a.match_date ?? '')
    )[0];

    const latestSeasonId = latestMatch.season_id;
    const currentMatchIds = new Set(
      allMatches.filter((m) => m.season_id === latestSeasonId).map((m) => m.id)
    );
    const currentSeasonResults = allHistoricalResults.filter((r) =>
      currentMatchIds.has(r.match_id)
    );

    return {
      currentSeasonPegMap: calculateMasterPegRanks(currentSeasonResults, pegs),
      currentSeasonLabel: getShortSeasonLabel(latestMatch.match_date),
    };
  }, [allMatches, allHistoricalResults, pegs]);

  // Use selected season's ranks on Season view, or current season's ranks on All-Time view
  const seasonPegMap = useMemo(
    () => (isSeasonView ? calculateMasterPegRanks(results, pegs) : currentSeasonPegMap),
    [isSeasonView, results, pegs, currentSeasonPegMap]
  );

  const enrichedPegStats = useMemo<EnrichedPegStatRow[]>(() => {
    const { pegStats } = calculateStats(results, pegs);
    return pegStats.map((row) => {
      const mInfo = masterPegMap.get(row.peg.id) ?? null;
      const sInfo = seasonPegMap.get(row.peg.id) ?? null;
      return {
        ...row,
        seasonRank: sInfo?.masterRank ?? null,
        seasonZoneRank: sInfo?.zoneRank ?? null,
        allTimeRank: mInfo?.masterRank ?? null,
        allTimeZoneRank: mInfo?.zoneRank ?? null,
        masterInfo: mInfo,
      };
    });
  }, [results, pegs, masterPegMap, seasonPegMap]);

  const selectedPeg = useMemo(
    () => enrichedPegStats.find((row) => row.peg.id === selectedPegId) ?? null,
    [enrichedPegStats, selectedPegId]
  );

  const visiblePegStats = useMemo(() => {
    return results.length > 0
      ? enrichedPegStats.filter((row) => row.timesFished > 0)
      : enrichedPegStats;
  }, [enrichedPegStats, results.length]);

  const lakes = useMemo(() => {
    return Array.from(new Set(visiblePegStats.map((row) => row.peg.lake)));
  }, [visiblePegStats]);

  const activeLakeFilter =
    lakeFilter === 'ALL' || lakes.includes(lakeFilter) ? lakeFilter : 'ALL';

  const lakeScopedPegs = useMemo(() => {
    return activeLakeFilter === 'ALL'
      ? visiblePegStats
      : visiblePegStats.filter((row) => row.peg.lake === activeLakeFilter);
  }, [visiblePegStats, activeLakeFilter]);

  const globalMaxFished = useMemo(() => {
    return visiblePegStats.reduce((max, row) => Math.max(max, row.timesFished), 1);
  }, [visiblePegStats]);

  const lakeMaxFished = useMemo(() => {
    return lakeScopedPegs.reduce((max, row) => Math.max(max, row.timesFished), 1);
  }, [lakeScopedPegs]);

  const isAvgSort = AVERAGE_SORT_KEYS.includes(sortKey);

  const smartAvgMin = useMemo(() => {
    const target = selectedSeason === 'ALL' ? 3 : 2;
    if (lakeMaxFished >= target) return target;
    if (lakeMaxFished >= 2) return 2;
    return 1;
  }, [selectedSeason, lakeMaxFished]);

  const activeMinFished = useMemo(() => {
    if (customMinFished !== null) {
      return customMinFished > globalMaxFished ? 1 : customMinFished;
    }
    return isAvgSort ? smartAvgMin : 1;
  }, [customMinFished, globalMaxFished, isAvgSort, smartAvgMin]);

  const isAutoMinActive = customMinFished === null && activeMinFished > 1;

  const fishedFilterOptions = useMemo(() => {
    const options: number[] = [];
    for (let n = 2; n <= globalMaxFished; n++) {
      options.push(n);
    }
    return options;
  }, [globalMaxFished]);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();

    const filtered = lakeScopedPegs.filter((row) => {
      if (row.timesFished < activeMinFished) return false;
      if (!q) return true;
      const label = `${row.peg.lake} peg ${row.peg.peg_number}`.toLowerCase();
      return row.peg.peg_number.toLowerCase().includes(q) || label.includes(q);
    });

    return [...filtered].sort((a, b) => {
      if (sortKey === 'sort_order') {
        const diff = a.peg.lake.localeCompare(b.peg.lake) || a.peg.sort_order - b.peg.sort_order;
        return sortAsc ? diff : -diff;
      }

      if (
        sortKey === 'seasonRank' ||
        sortKey === 'seasonZoneRank' ||
        sortKey === 'allTimeRank' ||
        sortKey === 'allTimeZoneRank'
      ) {
        const rankA = a[sortKey];
        const rankB = b[sortKey];
        if (rankA === null && rankB === null) {
          return (
            (a.allTimeRank ?? 9999) - (b.allTimeRank ?? 9999) ||
            a.peg.sort_order - b.peg.sort_order
          );
        }
        if (rankA === null) return 1;
        if (rankB === null) return -1;
        if (rankA !== rankB) return sortAsc ? rankA - rankB : rankB - rankA;

        // Break zone ties (e.g. Moat #1 vs Croft/Bridge #1) using the matching overall rank
        if (
          sortKey === 'seasonZoneRank' &&
          (a.seasonRank ?? 9999) !== (b.seasonRank ?? 9999)
        ) {
          return sortAsc
            ? (a.seasonRank ?? 9999) - (b.seasonRank ?? 9999)
            : (b.seasonRank ?? 9999) - (a.seasonRank ?? 9999);
        }
        if ((a.allTimeRank ?? 9999) !== (b.allTimeRank ?? 9999)) {
          return sortAsc
            ? (a.allTimeRank ?? 9999) - (b.allTimeRank ?? 9999)
            : (b.allTimeRank ?? 9999) - (a.allTimeRank ?? 9999);
        }
        return b.totalOz - a.totalOz || a.peg.sort_order - b.peg.sort_order;
      }

      const valA =
        sortKey === 'avgOz'
          ? a.exactAvgOz
          : (a[sortKey] ?? (sortAsc ? 9999 : -1));
      const valB =
        sortKey === 'avgOz'
          ? b.exactAvgOz
          : (b[sortKey] ?? (sortAsc ? 9999 : -1));

      const diff = valA - valB;
      if (Math.abs(diff) > 0.0001) return sortAsc ? diff : -diff;
      if (b.totalOz !== a.totalOz) return b.totalOz - a.totalOz;
      if (Math.abs(b.exactAvgOz - a.exactAvgOz) > 0.0001) return b.exactAvgOz - a.exactAvgOz;
      return (a.avgSectionPos ?? 999) - (b.avgSectionPos ?? 999) || a.peg.sort_order - b.peg.sort_order;
    });
  }, [lakeScopedPegs, activeMinFished, search, sortKey, sortAsc]);

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(LOWEST_FIRST_KEYS.includes(key));
      if (customMinFished === 1 && !AVERAGE_SORT_KEYS.includes(key)) {
        setCustomMinFished(null);
      }
    }
  }

  function handleMinSelectChange(nextVal: number) {
    if (nextVal <= 1) {
      setCustomMinFished(isAvgSort ? 1 : null);
    } else {
      setCustomMinFished(nextVal);
    }
  }

  function clearMinFilter() {
    setCustomMinFished(isAvgSort ? 1 : null);
  }

  function renderDesktopCell(row: EnrichedPegStatRow, key: TableColumnKey) {
    switch (key) {
      case 'seasonRank':
        return (
          <td
            key={key}
            className={`py-2.5 px-2 text-right text-xs tabular-nums whitespace-nowrap ${
              row.seasonRank === null
                ? 'text-slate-400 font-medium'
                : sortKey === 'seasonRank'
                  ? 'bg-amber-50/50 font-bold text-sky-950'
                  : 'font-bold text-sky-700'
            }`}
          >
            {row.seasonRank !== null ? `#${row.seasonRank}` : '—'}
          </td>
        );
      case 'seasonZoneRank':
        return (
          <td
            key={key}
            className={`py-2.5 px-2 text-right text-xs tabular-nums whitespace-nowrap ${
              row.seasonZoneRank === null
                ? 'text-slate-400 font-medium'
                : sortKey === 'seasonZoneRank'
                  ? 'bg-amber-50/50 font-bold text-sky-950'
                  : 'font-semibold text-sky-700'
            }`}
          >
            {row.seasonZoneRank !== null ? `#${row.seasonZoneRank}` : '—'}
          </td>
        );
      case 'allTimeRank':
        return (
          <td
            key={key}
            className={`py-2.5 px-2 text-right text-xs font-bold text-indigo-700 tabular-nums whitespace-nowrap ${
              sortKey === 'allTimeRank' ? 'bg-amber-50/50 text-indigo-950' : ''
            }`}
          >
            {row.allTimeRank !== null ? `#${row.allTimeRank}` : '—'}
          </td>
        );
      case 'allTimeZoneRank':
        return (
          <td
            key={key}
            className={`py-2.5 px-2 text-right text-xs font-semibold text-indigo-700 tabular-nums whitespace-nowrap ${
              sortKey === 'allTimeZoneRank' ? 'bg-amber-50/50 font-bold text-indigo-950' : ''
            }`}
          >
            {row.allTimeZoneRank !== null ? `#${row.allTimeZoneRank}` : '—'}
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
            {row.timesFished > 0 ? formatWeight(row.totalOz) : '—'}
          </td>
        );
      case 'avgOz':
        return (
          <td
            key={key}
            className={`py-2.5 px-2 text-right font-semibold text-slate-800 tabular-nums whitespace-nowrap ${
              sortKey === 'avgOz' ? 'bg-amber-50/50 font-bold text-slate-950' : ''
            }`}
          >
            {row.timesFished > 0 ? formatWeight(row.avgOz) : '—'}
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
            {row.timesFished > 0 ? formatWeight(row.bestOz) : '—'}
          </td>
        );
      case 'avgSectionPos':
        return (
          <td
            key={key}
            className={`py-2.5 px-2 text-right text-xs font-medium text-slate-700 tabular-nums whitespace-nowrap ${
              sortKey === 'avgSectionPos' ? 'bg-amber-50/50 font-bold text-slate-950' : ''
            }`}
          >
            {row.avgSectionPos !== null ? row.avgSectionPos.toFixed(2) : '—'}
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
      case 'timesFished':
        return (
          <td
            key={key}
            className={`py-2.5 pl-2 pr-3 text-right text-xs text-slate-500 tabular-nums ${
              sortKey === 'timesFished' ? 'bg-amber-50/50 font-bold text-slate-950' : ''
            }`}
          >
            {row.timesFished}
          </td>
        );
    }
  }

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
        Loading peg form guide...
      </div>
    );
  }

  const isStatSort = sortKey !== 'sort_order';
  const isFiltered = activeMinFished > 1 || search.trim().length > 0;
  const selectedModalTheme = selectedPeg ? getLakeTheme(selectedPeg.peg.lake) : null;

  return (
    <div className="space-y-3.5">
      {/* Search + Minimum Fished Filter Bar */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search peg #..."
            className="w-full pl-10 pr-8 py-2.5 text-sm bg-white border border-slate-200 rounded-2xl shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear peg search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {globalMaxFished > 1 && (
          <select
            aria-label="Minimum times fished"
            value={activeMinFished}
            onChange={(e) => handleMinSelectChange(Number(e.target.value))}
            className={`shrink-0 px-3 py-2.5 text-xs sm:text-sm font-semibold rounded-2xl border shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-900 transition cursor-pointer ${
              activeMinFished > 1
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <option value={1} className="bg-white text-slate-900">
              Min Fished: All
            </option>
            {fishedFilterOptions.map((count) => (
              <option key={count} value={count} className="bg-white text-slate-900">
                Min: {count}+ fished
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Lake Filter Pills (also serves as Zone Colour Legend) */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setLakeFilter('ALL')}
          className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap border transition ${
            activeLakeFilter === 'ALL'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          All Lakes ({visiblePegStats.length})
        </button>
        {lakes.map((lake) => {
          const theme = getLakeTheme(lake);
          const isSelected = activeLakeFilter === lake;
          return (
            <button
              key={lake}
              type="button"
              onClick={() => setLakeFilter(lake)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap border transition ${
                isSelected
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${theme.dot} ${
                  isSelected ? 'ring-2 ring-white/60' : ''
                }`}
              />
              <span>{lake}</span>
            </button>
          );
        })}
      </div>

      {/* Main Card Container */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-bold text-slate-900 text-sm sm:text-base">
                Hallcroft Peg Rankings (
                {isFiltered
                  ? `${filteredAndSorted.length} of ${lakeScopedPegs.length}`
                  : filteredAndSorted.length}
                )
              </h2>
              <p className="text-[11px] text-slate-500">
                Sort by stat below • Tap any peg for full history
                <br />
                Change the season in the drop down above
              </p>
            </div>

            {activeMinFished > 1 && (
              <button
                type="button"
                onClick={clearMinFilter}
                title="Show all pegs including 1-time pegs"
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-900 hover:bg-amber-200 transition"
              >
                <span>
                  {isAutoMinActive ? `Auto: ${activeMinFished}+` : `${activeMinFished}+ fished`}
                </span>
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Expandable Peg Ranking Explainer */}
          <div className="rounded-xl bg-indigo-50/80 border border-indigo-200/80 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowExplainer((prev) => !prev)}
              aria-expanded={showExplainer}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-indigo-100/60 transition"
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-950">
                <Info className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span>Peg Ranking Explainer</span>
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
                  <strong className="text-slate-800">All-Time &amp; Season Ranks:</strong>{' '}
                  Each match scores every peg 0–100 against the other pegs fished that same day (so tough winter days count equally), then smooths low-fished pegs so one-off big weights don&apos;t jump straight to the top.{' '}
                  <strong className="text-slate-800">All-Time Rank</strong> uses every match on record, while{' '}
                  <strong className="text-slate-800">Season Rank</strong> uses only the selected season (or the current{currentSeasonLabel ? ` ${currentSeasonLabel}` : ''} season when viewing All-Time).
                </p>
                <p>
                  <strong className="text-slate-800">All-Time Zone &amp; Season Zone:</strong>{' '}
                  How the peg ranks within its zone (Moat / Bridge + Croft) based on the same ranking system above.
                </p>
                <p>
                  Missing All-Time rank numbers when viewing a single season are pegs that weren&apos;t used in that season (switch to All-Time to see every peg).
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
            <p className="text-sm text-slate-500">No pegs match your current filters.</p>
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
            {/* Mobile Card List (Full-Width Header + 3x3 Stat Box) */}
            <div className="sm:hidden divide-y divide-slate-100">
              {filteredAndSorted.map((row, idx) => {
                const displayRank = idx + 1;
                const theme = getLakeTheme(row.peg.lake);
                const isFishedActive = sortKey === 'timesFished';
                const isPegNumActive = sortKey === 'sort_order';

                return (
                  <button
                    key={row.peg.id}
                    type="button"
                    onClick={() => setSelectedPegId(row.peg.id)}
                    className={`w-full text-left px-3 py-3 hover:bg-amber-50/60 active:bg-amber-50 transition space-y-2.5 ${theme.rowBorder}`}
                  >
                    {/* Top Row: List Position, Peg Number, Lake Pill & Rounds Fished */}
                    <div className="flex items-center gap-2 flex-wrap">
                      {row.timesFished > 0 ? (
                        <span
                          className={`inline-flex items-center justify-center min-w-[28px] h-6 px-1.5 rounded-full text-xs font-bold shrink-0 ${
                            !isStatSort
                              ? 'bg-slate-100 text-slate-600'
                              : displayRank <= 5
                                ? 'bg-amber-400 text-slate-950'
                                : displayRank <= 15
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          #{displayRank}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-300 shrink-0">—</span>
                      )}

                      <span
                        className={`font-bold text-sm leading-snug transition ${
                          isPegNumActive
                            ? 'px-1.5 py-0.5 rounded-md bg-amber-100 ring-1 ring-amber-300 text-slate-950'
                            : 'text-slate-900'
                        }`}
                      >
                        Peg {row.peg.peg_number}
                      </span>

                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-semibold ${theme.pill}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${theme.dot}`} />
                        {row.peg.lake}
                      </span>

                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded-md border text-[10px] tabular-nums transition ${
                          isFishedActive
                            ? 'bg-amber-100 border-amber-300 ring-1 ring-amber-300 text-amber-950 font-bold'
                            : 'bg-slate-100 border-slate-200 text-slate-600 font-semibold'
                        }`}
                      >
                        {row.timesFished} fished
                      </span>
                    </div>

                    {/* Permanent Full-Width 3x3 Stat Grid */}
                    <div className="bg-slate-50/90 rounded-xl p-1.5 border border-slate-200/80 grid grid-cols-3 gap-1 text-center">
                      {/* Row 1: Total Wt, Avg Wt, Best Wt */}
                      <div className={pegStatCellClass(sortKey === 'totalOz')}>
                        <div className={pegStatLabelClass(sortKey === 'totalOz')}>
                          Total Wt
                        </div>
                        <div
                          className={`text-[11px] tabular-nums whitespace-nowrap ${
                            sortKey === 'totalOz'
                              ? 'font-extrabold text-slate-950'
                              : 'font-bold text-slate-900'
                          }`}
                        >
                          {row.timesFished > 0 ? formatWeight(row.totalOz) : '—'}
                        </div>
                      </div>

                      <div className={pegStatCellClass(sortKey === 'avgOz')}>
                        <div className={pegStatLabelClass(sortKey === 'avgOz')}>
                          Avg Wt
                        </div>
                        <div
                          className={`text-[11px] tabular-nums whitespace-nowrap ${
                            sortKey === 'avgOz'
                              ? 'font-extrabold text-slate-950'
                              : 'font-semibold text-slate-700'
                          }`}
                        >
                          {row.timesFished > 0 ? formatWeight(row.avgOz) : '—'}
                        </div>
                      </div>

                      <div className={pegStatCellClass(sortKey === 'bestOz')}>
                        <div className={pegStatLabelClass(sortKey === 'bestOz')}>
                          Best Wt
                        </div>
                        <div
                          className={`text-[11px] tabular-nums whitespace-nowrap ${
                            sortKey === 'bestOz'
                              ? 'font-extrabold text-slate-950'
                              : 'font-semibold text-slate-700'
                          }`}
                        >
                          {row.timesFished > 0 ? formatWeight(row.bestOz) : '—'}
                        </div>
                      </div>

                      {/* Row 2: Season Rank, All-Time Rank, Avg Sec */}
                      <div className={pegStatCellClass(sortKey === 'seasonRank')}>
                        <div className={pegStatLabelClass(sortKey === 'seasonRank')}>
                          Season Rank
                        </div>
                        <div
                          className={`text-[11px] tabular-nums whitespace-nowrap ${
                            row.seasonRank === null
                              ? 'font-semibold text-slate-400'
                              : sortKey === 'seasonRank'
                                ? 'font-extrabold text-sky-950'
                                : 'font-bold text-sky-700'
                          }`}
                        >
                          {row.seasonRank !== null ? `#${row.seasonRank}` : '—'}
                        </div>
                      </div>

                      <div className={pegStatCellClass(sortKey === 'allTimeRank')}>
                        <div className={pegStatLabelClass(sortKey === 'allTimeRank')}>
                          All-Time Rank
                        </div>
                        <div
                          className={`text-[11px] tabular-nums whitespace-nowrap ${
                            sortKey === 'allTimeRank'
                              ? 'font-extrabold text-indigo-950'
                              : 'font-bold text-indigo-700'
                          }`}
                        >
                          {row.allTimeRank !== null ? `#${row.allTimeRank}` : '—'}
                        </div>
                      </div>

                      <div className={pegStatCellClass(sortKey === 'avgSectionPos')}>
                        <div className={pegStatLabelClass(sortKey === 'avgSectionPos')}>
                          Avg Sec
                        </div>
                        <div
                          className={`text-[11px] tabular-nums whitespace-nowrap ${
                            sortKey === 'avgSectionPos'
                              ? 'font-extrabold text-slate-950'
                              : 'font-semibold text-slate-700'
                          }`}
                        >
                          {row.avgSectionPos !== null ? row.avgSectionPos.toFixed(2) : '—'}
                        </div>
                      </div>

                      {/* Row 3: Season Zone, All-Time Zone, Sec Wins */}
                      <div className={pegStatCellClass(sortKey === 'seasonZoneRank')}>
                        <div className={pegStatLabelClass(sortKey === 'seasonZoneRank')}>
                          Season Zone
                        </div>
                        <div
                          className={`text-[11px] tabular-nums whitespace-nowrap ${
                            row.seasonZoneRank === null
                              ? 'font-semibold text-slate-400'
                              : sortKey === 'seasonZoneRank'
                                ? 'font-extrabold text-sky-950'
                                : 'font-bold text-sky-700'
                          }`}
                        >
                          {row.seasonZoneRank !== null ? `#${row.seasonZoneRank}` : '—'}
                        </div>
                      </div>

                      <div className={pegStatCellClass(sortKey === 'allTimeZoneRank')}>
                        <div className={pegStatLabelClass(sortKey === 'allTimeZoneRank')}>
                          All-Time Zone
                        </div>
                        <div
                          className={`text-[11px] tabular-nums whitespace-nowrap ${
                            sortKey === 'allTimeZoneRank'
                              ? 'font-extrabold text-indigo-950'
                              : 'font-bold text-indigo-700'
                          }`}
                        >
                          {row.allTimeZoneRank !== null ? `#${row.allTimeZoneRank}` : '—'}
                        </div>
                      </div>

                      <div className={pegStatCellClass(sortKey === 'sectionWins')}>
                        <div className={pegStatLabelClass(sortKey === 'sectionWins')}>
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
                    <th className="py-2.5 pl-3 pr-2 w-10 whitespace-nowrap">#</th>
                    <th
                      onClick={() => handleSort('sort_order')}
                      className={`py-2.5 px-2 sticky left-0 z-10 cursor-pointer select-none whitespace-nowrap transition ${
                        sortKey === 'sort_order'
                          ? 'bg-amber-50 text-slate-950 font-bold'
                          : 'bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      <span className="inline-flex items-center gap-0.5">
                        Peg
                        {sortKey === 'sort_order' ? (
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
                    {visibleTableColumns.map(({ key, label }) => {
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
                            {label}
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
                    const displayRank = idx + 1;
                    const theme = getLakeTheme(row.peg.lake);
                    return (
                      <tr
                        key={row.peg.id}
                        onClick={() => setSelectedPegId(row.peg.id)}
                        className="group cursor-pointer hover:bg-amber-50/60 transition"
                      >
                        <td className={`py-2.5 pl-2.5 pr-2 whitespace-nowrap ${theme.rowBorder}`}>
                          {row.timesFished > 0 ? (
                            <span
                              className={`inline-flex items-center justify-center min-w-[26px] h-6 px-1.5 rounded-full text-xs font-bold ${
                                !isStatSort
                                  ? 'bg-slate-100 text-slate-600'
                                  : displayRank <= 5
                                    ? 'bg-amber-400 text-slate-950'
                                    : displayRank <= 15
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              #{displayRank}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-300">—</span>
                          )}
                        </td>
                        <td
                          className={`py-2.5 px-2 whitespace-nowrap sticky left-0 group-hover:bg-amber-50/60 transition ${
                            sortKey === 'sort_order' ? 'bg-amber-50/50' : 'bg-white'
                          }`}
                        >
                          <div className="font-bold text-slate-900">
                            Peg {row.peg.peg_number}
                          </div>
                          <span
                            className={`inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded-md border text-[10px] font-semibold ${theme.pill}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${theme.dot}`} />
                            {row.peg.lake}
                          </span>
                        </td>
                        {visibleTableColumns.map(({ key }) => renderDesktopCell(row, key))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Tap-to-Open Peg History Modal */}
      {selectedPeg && selectedModalTheme && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedPegId(null)}
        >
          <div
            className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg h-[85vh] sm:h-auto sm:max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-4 bg-slate-900 text-white shrink-0">
              {/* Top Line: Peg Number + Lake Name & Close Button */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <h3 className="text-lg font-bold whitespace-nowrap">
                    Peg {selectedPeg.peg.peg_number}
                  </h3>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-semibold whitespace-nowrap ${selectedModalTheme.modalPill}`}
                  >
                    <MapPin className="w-3 h-3 shrink-0" />
                    <span>{selectedPeg.peg.lake}</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPegId(null)}
                  className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Dedicated Single-Line Dual Rank Pills */}
              {(selectedPeg.seasonRank !== null || selectedPeg.allTimeRank !== null) && (
                <div className="mt-2 flex items-center gap-1.5 flex-nowrap">
                  {selectedPeg.seasonRank !== null && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-sky-400 text-slate-950 whitespace-nowrap shrink-0">
                      <span>
                        {isSeasonView
                          ? `Season #${selectedPeg.seasonRank}`
                          : currentSeasonLabel
                            ? `${currentSeasonLabel} #${selectedPeg.seasonRank}`
                            : `Season #${selectedPeg.seasonRank}`}
                      </span>
                      {selectedPeg.seasonZoneRank !== null && (
                        <>
                          <span className="text-sky-900/50">•</span>
                          <span className="font-semibold">
                            Zone #{selectedPeg.seasonZoneRank}
                          </span>
                        </>
                      )}
                    </span>
                  )}

                  {selectedPeg.allTimeRank !== null && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 whitespace-nowrap shrink-0">
                      <span>All-Time #{selectedPeg.allTimeRank}</span>
                      {selectedPeg.allTimeZoneRank !== null && (
                        <>
                          <span className="text-amber-900/50">•</span>
                          <span className="font-semibold">
                            Zone #{selectedPeg.allTimeZoneRank}
                          </span>
                        </>
                      )}
                    </span>
                  )}
                </div>
              )}

              {/* Clean Two-Line Stat Summary */}
              <div className="mt-2.5 text-xs text-slate-300 space-y-0.5">
                <div>
                  Total: <strong className="text-white">{formatWeight(selectedPeg.totalOz)}</strong>{' '}
                  • Avg: <strong className="text-white">{formatWeight(selectedPeg.avgOz)}</strong>{' '}
                  • Best: <strong className="text-white">{formatWeight(selectedPeg.bestOz)}</strong>
                </div>
                <div>
                  Avg Sec:{' '}
                  <strong className="text-white">
                    {selectedPeg.avgSectionPos !== null
                      ? selectedPeg.avgSectionPos.toFixed(2)
                      : '—'}
                  </strong>{' '}
                  • Sec Wins:{' '}
                  <strong className="text-white">{selectedPeg.sectionWins}</strong>
                </div>
              </div>
            </div>

            <div className="flex-1 p-4 overflow-y-auto divide-y divide-slate-100">
              {selectedPeg.results.length === 0 ? (
                <div className="py-6 text-center text-sm text-slate-400">
                  No weights recorded on this peg yet.
                </div>
              ) : (
                selectedPeg.results.map((res) => (
                  <div key={res.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-slate-900 truncate">
                        {res.angler?.name ?? 'Unknown'}
                      </div>
                      <div className="text-xs text-slate-500">
                        {res.match?.title ?? `Round ${res.match?.round_number ?? '?'}`} (
                        {res.match?.match_date})
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="flex items-center justify-end gap-1.5">
                        {res.isSectionWin && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                            <Award className="w-3 h-3" />
                            SEC
                          </span>
                        )}
                        <span className="text-sm font-bold text-slate-900 tabular-nums">
                          {formatWeight(res.total_weight_oz, res.is_dnw)}
                        </span>
                      </div>
                      {res.sectionRank !== null && (
                        <div className="text-[11px] text-slate-500">
                          {formatOrdinal(res.sectionRank)} of {res.sectionSize} in sec
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
