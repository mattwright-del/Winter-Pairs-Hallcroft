import { useEffect, useMemo, useState } from 'react';
import {
  Award,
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

type SortKey =
  | 'masterRank'
  | 'zoneRank'
  | 'sort_order'
  | 'totalOz'
  | 'avgOz'
  | 'bestOz'
  | 'avgSectionPos'
  | 'sectionWins'
  | 'timesFished';

interface EnrichedPegStatRow extends PegStatRow {
  masterRank: number | null;
  zoneRank: number | null;
  masterInfo: MasterPegRankInfo | null;
}

const LOWEST_FIRST_KEYS: SortKey[] = [
  'masterRank',
  'zoneRank',
  'sort_order',
  'avgSectionPos',
];
const AVERAGE_SORT_KEYS: SortKey[] = ['avgOz', 'avgSectionPos'];

const SORT_OPTIONS: { key: SortKey; tableLabel: string; pillLabel: string }[] = [
  { key: 'totalOz', tableLabel: 'Total Wt', pillLabel: 'Total Wt' },
  { key: 'avgOz', tableLabel: 'Avg Wt', pillLabel: 'Avg Wt' },
  { key: 'bestOz', tableLabel: 'Best Wt', pillLabel: 'Best Wt' },
  { key: 'avgSectionPos', tableLabel: 'Avg Sec', pillLabel: 'Avg Sec' },
  { key: 'sectionWins', tableLabel: 'Sec Wins', pillLabel: 'Sec Wins' },
  { key: 'masterRank', tableLabel: 'Overall Rank', pillLabel: 'Overall Rank' },
  { key: 'zoneRank', tableLabel: 'Zone Rank', pillLabel: 'Zone Rank' },
  { key: 'timesFished', tableLabel: 'Fished', pillLabel: 'Fished' },
  { key: 'sort_order', tableLabel: 'Peg', pillLabel: 'Peg #' },
];

const TABLE_COLUMNS: { key: SortKey; label: string }[] = [
  { key: 'totalOz', label: 'Total Wt' },
  { key: 'avgOz', label: 'Avg Wt' },
  { key: 'bestOz', label: 'Best Wt' },
  { key: 'avgSectionPos', label: 'Avg Sec' },
  { key: 'sectionWins', label: 'Sec Wins' },
  { key: 'masterRank', label: 'Overall Rank' },
  { key: 'zoneRank', label: 'Zone Rank' },
  { key: 'timesFished', label: 'Fished' },
];

function pegStatCellClass(isActive: boolean): string {
  return `rounded-lg py-1 px-0.5 transition ${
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
  const [pegs, setPegs] = useState<Peg[]>([]);
  const [allHistoricalResults, setAllHistoricalResults] = useState<HistoricalResultLite[]>([]);
  const [results, setResults] = useState<MatchResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [lakeFilter, setLakeFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [customMinFished, setCustomMinFished] = useState<number | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('totalOz');
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedPegId, setSelectedPegId] = useState<string | null>(null);

  useEffect(() => {
    setSortKey('totalOz');
    setSortAsc(false);
    setCustomMinFished(null);
  }, [selectedSeason]);

  // Load universal pegs + lightweight all-time results once for Overall & Zone Peg Ranks
  useEffect(() => {
    async function loadUniversalMasterData() {
      const [{ data: pegData }, { data: allResData }] = await Promise.all([
        supabase
          .from('pegs')
          .select('*')
          .order('lake', { ascending: true })
          .order('sort_order', { ascending: true }),
        supabase
          .from('match_results')
          .select('match_id, peg_id, total_weight_oz, is_dnw'),
      ]);

      setPegs((pegData ?? []) as Peg[]);
      setAllHistoricalResults((allResData ?? []) as HistoricalResultLite[]);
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

  const enrichedPegStats = useMemo<EnrichedPegStatRow[]>(() => {
    const { pegStats } = calculateStats(results, pegs);
    return pegStats.map((row) => {
      const mInfo = masterPegMap.get(row.peg.id) ?? null;
      return {
        ...row,
        masterRank: mInfo?.masterRank ?? null,
        zoneRank: mInfo?.zoneRank ?? null,
        masterInfo: mInfo,
      };
    });
  }, [results, pegs, masterPegMap]);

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

      if (sortKey === 'masterRank' || sortKey === 'zoneRank') {
        const rankA = a[sortKey];
        const rankB = b[sortKey];
        if (rankA === null && rankB === null) return a.peg.sort_order - b.peg.sort_order;
        if (rankA === null) return 1;
        if (rankB === null) return -1;
        if (rankA !== rankB) return sortAsc ? rankA - rankB : rankB - rankA;

        if ((a.masterRank ?? 9999) !== (b.masterRank ?? 9999)) {
          return (a.masterRank ?? 9999) - (b.masterRank ?? 9999);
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
        <div className="px-4 py-3 border-b border-slate-100 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-bold text-slate-900 text-sm sm:text-base">
                Hallcroft Peg Rankings (
                {isFiltered
                  ? `${filteredAndSorted.length} of ${lakeScopedPegs.length}`
                  : filteredAndSorted.length}
                )
              </h2>
              <p className="text-[11px] text-slate-500 hidden sm:block">
                Overall & Zone Ranks use all-time results • Avg sorts auto-filter low-sample pegs • Tap a peg for history
              </p>
           <p className="text-[11px] text-slate-500 sm:hidden">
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

          <div className="flex items-start gap-2 rounded-xl bg-indigo-50/70 border border-indigo-100 px-3 py-2 text-[11px] leading-relaxed text-slate-600">
            <Info className="w-3.5 h-3.5 text-indigo-600 shrink-0 mt-0.5" />
            <p>
              <strong className="text-slate-800">Overall &amp; Zone Ranks:</strong>{' '}
              Calculated from all-time results. Each match scores every peg 0–100 against the other pegs fished that same day (so tough winter days count equally), then smooths low-fished pegs so one-off big weights don&apos;t jump straight to the top.
            </p>
          </div>
        </div>

        {/* Mobile Sort Pills */}
        <div className="sm:hidden px-3 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto">
          {SORT_OPTIONS.map(({ key, pillLabel }) => {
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
            {/* Mobile Card List (Full-Width Peg Header + Highlighted 3x2 Grid + Side Total Box) */}
            <div className="sm:hidden divide-y divide-slate-100">
              {filteredAndSorted.map((row, idx) => {
                const displayRank = idx + 1;
                const theme = getLakeTheme(row.peg.lake);
                const isTotalActive = sortKey === 'totalOz';
                const isFishedActive = sortKey === 'timesFished';
                const isPegNumActive = sortKey === 'sort_order';

                return (
                  <button
                    key={row.peg.id}
                    type="button"
                    onClick={() => setSelectedPegId(row.peg.id)}
                    className={`w-full text-left px-3 py-3 hover:bg-amber-50/60 active:bg-amber-50 transition space-y-2.5 ${theme.rowBorder}`}
                  >
                    {/* Top Row: List Position, Peg Number & Zone-Coloured Lake Pill */}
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
                    </div>

                    {/* Bottom Split: 3x2 Stat Grid (Left) + Total Box (Right) */}
                    <div className="flex items-stretch gap-2">
                      <div className="flex-1 bg-slate-50/90 rounded-xl p-1.5 border border-slate-200/80 grid grid-cols-[1fr_1fr_1.15fr] gap-1 text-center">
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

                        <div className={pegStatCellClass(sortKey === 'masterRank')}>
                          <div className={pegStatLabelClass(sortKey === 'masterRank')}>
                            Overall Rank
                          </div>
                          <div
                            className={`text-[11px] tabular-nums whitespace-nowrap ${
                              sortKey === 'masterRank'
                                ? 'font-extrabold text-indigo-900'
                                : 'font-bold text-indigo-700'
                            }`}
                          >
                            {row.masterRank !== null ? `#${row.masterRank}` : '—'}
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

                        <div className={pegStatCellClass(sortKey === 'zoneRank')}>
                          <div className={pegStatLabelClass(sortKey === 'zoneRank')}>
                            Zone Rank
                          </div>
                          <div
                            className={`text-[11px] tabular-nums whitespace-nowrap ${
                              sortKey === 'zoneRank'
                                ? 'font-extrabold text-slate-950'
                                : 'font-bold text-slate-700'
                            }`}
                          >
                            {row.zoneRank !== null ? `#${row.zoneRank}` : '—'}
                          </div>
                        </div>
                      </div>

                      <div
                        className={`w-[88px] shrink-0 rounded-xl px-1.5 py-2 border flex flex-col items-center justify-center text-center transition ${
                          isTotalActive
                            ? 'bg-amber-100/90 border-amber-300 ring-1 ring-amber-300'
                            : 'bg-slate-100/90 border-slate-200'
                        }`}
                      >
                        <div
                          className={`text-[10px] uppercase tracking-wider font-bold ${
                            isTotalActive ? 'text-amber-900' : 'text-slate-500'
                          }`}
                        >
                          Total
                        </div>
                        <div className="text-xs font-extrabold text-slate-950 tabular-nums whitespace-nowrap mt-0.5">
                          {row.timesFished > 0 ? formatWeight(row.totalOz) : '—'}
                        </div>
                        <div
                          className={`text-[10px] tabular-nums mt-0.5 ${
                            isFishedActive
                              ? 'px-1.5 py-0.5 rounded-md bg-amber-100 ring-1 ring-amber-300 text-amber-950 font-bold'
                              : isTotalActive
                                ? 'text-amber-800/80 font-medium'
                                : 'text-slate-400 font-medium'
                          }`}
                        >
                          {row.timesFished} fished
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
                    {TABLE_COLUMNS.map(({ key, label }) => {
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
                        <td
                          className={`py-2.5 px-2 text-right font-bold text-slate-950 tabular-nums whitespace-nowrap ${
                            sortKey === 'totalOz' ? 'bg-amber-50/50' : ''
                          }`}
                        >
                          {row.timesFished > 0 ? formatWeight(row.totalOz) : '—'}
                        </td>
                        <td
                          className={`py-2.5 px-2 text-right font-semibold text-slate-800 tabular-nums whitespace-nowrap ${
                            sortKey === 'avgOz' ? 'bg-amber-50/50 font-bold text-slate-950' : ''
                          }`}
                        >
                          {row.timesFished > 0 ? formatWeight(row.avgOz) : '—'}
                        </td>
                        <td
                          className={`py-2.5 px-2 text-right text-xs text-slate-600 tabular-nums whitespace-nowrap ${
                            sortKey === 'bestOz' ? 'bg-amber-50/50 font-bold text-slate-950' : ''
                          }`}
                        >
                          {row.timesFished > 0 ? formatWeight(row.bestOz) : '—'}
                        </td>
                        <td
                          className={`py-2.5 px-2 text-right text-xs font-medium text-slate-700 tabular-nums whitespace-nowrap ${
                            sortKey === 'avgSectionPos' ? 'bg-amber-50/50 font-bold text-slate-950' : ''
                          }`}
                        >
                          {row.avgSectionPos !== null ? row.avgSectionPos.toFixed(2) : '—'}
                        </td>
                        <td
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
                        <td
                          className={`py-2.5 px-2 text-right text-xs font-bold text-indigo-700 tabular-nums whitespace-nowrap ${
                            sortKey === 'masterRank' ? 'bg-amber-50/50 text-indigo-950' : ''
                          }`}
                        >
                          {row.masterRank !== null ? `#${row.masterRank}` : '—'}
                        </td>
                        <td
                          className={`py-2.5 px-2 text-right text-xs font-semibold text-slate-700 tabular-nums whitespace-nowrap ${
                            sortKey === 'zoneRank' ? 'bg-amber-50/50 font-bold text-slate-950' : ''
                          }`}
                        >
                          {row.zoneRank !== null ? `#${row.zoneRank}` : '—'}
                        </td>
                        <td
                          className={`py-2.5 pl-2 pr-3 text-right text-xs text-slate-500 tabular-nums ${
                            sortKey === 'timesFished' ? 'bg-amber-50/50 font-bold text-slate-950' : ''
                          }`}
                        >
                          {row.timesFished}
                        </td>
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
            className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-slate-900 text-white flex items-start justify-between gap-3">
              <div>
                <div
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-xs font-semibold mb-1 ${selectedModalTheme.modalPill}`}
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>
                    {selectedPeg.peg.lake} • {selectedPeg.peg.zone}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                  <h3 className="text-lg font-bold mr-1">Peg {selectedPeg.peg.peg_number}</h3>
                  {selectedPeg.masterRank !== null && (
                    <span className="inline-flex items-center gap-1 shrink-0">
                      <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 whitespace-nowrap">
                        Overall #{selectedPeg.masterRank}
                      </span>
                      {selectedPeg.zoneRank !== null && (
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-200 border border-slate-700 whitespace-nowrap">
                          Zone #{selectedPeg.zoneRank}
                        </span>
                      )}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-300 mt-1">
                  Total: <strong className="text-white">{formatWeight(selectedPeg.totalOz)}</strong>{' '}
                  • Avg: <strong className="text-white">{formatWeight(selectedPeg.avgOz)}</strong>{' '}
                  • Best: <strong className="text-white">{formatWeight(selectedPeg.bestOz)}</strong>{' '}
                  • Avg Sec:{' '}
                  <strong className="text-white">
                    {selectedPeg.avgSectionPos !== null
                      ? selectedPeg.avgSectionPos.toFixed(2)
                      : '—'}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPegId(null)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto divide-y divide-slate-100">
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
