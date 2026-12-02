import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Search,
  Users,
  X,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatWeight } from '../lib/weights';
import { calculateStats, formatOrdinal, type AnglerStatRow } from '../lib/stats';
import {
  calculateMasterPegRanks,
  type HistoricalResultLite,
} from '../lib/masterPegRank';
import type { MatchResult, Peg, SeasonFilter } from '../types/database';

interface AnglersPageProps {
  selectedSeason: SeasonFilter;
}

type SortKey =
  | 'totalOz'
  | 'avgOz'
  | 'bestOz'
  | 'avgSecPts'
  | 'sectionWins'
  | 'avgPegRank'
  | 'matches';

const LOWEST_FIRST_KEYS: SortKey[] = ['avgSecPts', 'avgPegRank'];
const AVERAGE_SORT_KEYS: SortKey[] = ['avgOz', 'avgSecPts', 'avgPegRank'];

const SORT_OPTIONS: { key: SortKey; tableLabel: string; pillLabel: string }[] = [
  { key: 'totalOz', tableLabel: 'Total Wt', pillLabel: 'Total Wt' },
  { key: 'avgOz', tableLabel: 'Avg Wt', pillLabel: 'Avg Wt' },
  { key: 'bestOz', tableLabel: 'Best Wt', pillLabel: 'Best Wt' },
  { key: 'avgSecPts', tableLabel: 'Avg Sec', pillLabel: 'Avg Sec' },
  { key: 'sectionWins', tableLabel: 'Sec Wins', pillLabel: 'Sec Wins' },
  { key: 'avgPegRank', tableLabel: 'Avg Peg Rank', pillLabel: 'Avg Peg Rank' },
  { key: 'matches', tableLabel: 'Rds', pillLabel: 'Rounds' },
];

function statCellClass(isActive: boolean): string {
  return `rounded-lg py-1 px-0.5 transition ${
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
  const [results, setResults] = useState<MatchResult[]>([]);
  const [allHistoricalResults, setAllHistoricalResults] = useState<HistoricalResultLite[]>([]);
  const [pegs, setPegs] = useState<Peg[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [customMinRounds, setCustomMinRounds] = useState<number | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('totalOz');
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedAnglerId, setSelectedAnglerId] = useState<string | null>(null);

  useEffect(() => {
    setCustomMinRounds(null);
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

  // Precompute universal Overall & Zone Peg Ranks across all historical seasons
  const masterPegMap = useMemo(
    () => calculateMasterPegRanks(allHistoricalResults, pegs),
    [allHistoricalResults, pegs]
  );

  // Calculate angler stats and override avgPegRank with the universal Overall Peg Rank average
  const anglerStats = useMemo(() => {
    const { anglerStats: rawAnglerStats } = calculateStats(results, pegs);

    return rawAnglerStats.map((row) => {
      const drawnMasterRanks = row.results
        .map((r) => (r.peg_id ? masterPegMap.get(r.peg_id)?.masterRank ?? null : null))
        .filter((v): v is number => v !== null);

      const masterAvgPegRank =
        drawnMasterRanks.length > 0
          ? drawnMasterRanks.reduce((sum, v) => sum + v, 0) / drawnMasterRanks.length
          : null;

      return {
        ...row,
        avgPegRank: masterAvgPegRank,
      };
    });
  }, [results, pegs, masterPegMap]);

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
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-slate-900 text-sm sm:text-base">
              Individual Angler Stats (
              {isFiltered
                ? `${filteredAndSorted.length} of ${anglerStats.length}`
                : filteredAndSorted.length}
              )
            </h2>
        <p className="text-[11px] text-slate-500 hidden sm:block">
              Tap any column to sort • Avg sorts auto-filter low-round anglers • Tap an angler for history
            </p>
            <p className="text-[11px] text-slate-500 sm:hidden">
              Sort by stat below • Tap any angler for full history
              <br />
              Select the season from the drop down menu above
            </p>
          </div>

          {activeMinRounds > 1 && (
            <button
              type="button"
              onClick={clearMinFilter}
              title="Show all anglers including 1-round anglers"
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-900 hover:bg-amber-200 transition"
            >
              <span>
                {isAutoMinActive ? `Auto: ${activeMinRounds}+` : `${activeMinRounds}+ rds`}
              </span>
              <X className="w-3 h-3" />
            </button>
          )}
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
            {/* Mobile Card List (Full-Width Name + Highlighted 3x2 Stat Grid + Side Total Box) */}
            <div className="sm:hidden divide-y divide-slate-100">
              {filteredAndSorted.map((row, idx) => {
                const isTotalActive = sortKey === 'totalOz';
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
                      <span className="mt-0.5 w-6 h-6 rounded-full bg-slate-100 text-slate-600 text-xs font-bold inline-flex items-center justify-center shrink-0">
                        {idx + 1}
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

                    {/* Bottom Split: 3x2 Stat Grid (Left) + Total Box (Right) */}
                    <div className="flex items-stretch gap-2">
                      <div className="flex-1 bg-slate-50/90 rounded-xl p-1.5 border border-slate-200/80 grid grid-cols-[1fr_1fr_1.3fr] gap-1 text-center">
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

                        <div className={statCellClass(sortKey === 'avgPegRank')}>
                          <div className={statLabelClass(sortKey === 'avgPegRank')}>
                            Avg Peg Rank
                          </div>
                          <div
                            className={`text-[11px] tabular-nums whitespace-nowrap ${
                              sortKey === 'avgPegRank'
                                ? 'font-extrabold text-indigo-900'
                                : 'font-bold text-indigo-700'
                            }`}
                          >
                            {row.avgPegRank !== null ? `#${row.avgPegRank.toFixed(1)}` : '—'}
                          </div>
                        </div>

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
                          {formatWeight(row.totalOz)}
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
                    {SORT_OPTIONS.map(({ key, tableLabel }) => {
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
                        className="cursor-pointer hover:bg-amber-50/60 transition"
                      >
                        <td className="py-2.5 pl-3 pr-2 text-xs font-semibold text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-2 font-medium text-slate-900 whitespace-nowrap sticky left-0 bg-white">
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
                        <td
                          className={`py-2.5 px-2 text-right font-bold text-slate-950 tabular-nums whitespace-nowrap ${
                            sortKey === 'totalOz' ? 'bg-amber-50/50' : ''
                          }`}
                        >
                          {formatWeight(row.totalOz)}
                        </td>
                        <td
                          className={`py-2.5 px-2 text-right text-xs font-medium text-slate-700 tabular-nums whitespace-nowrap ${
                            sortKey === 'avgOz' ? 'bg-amber-50/50 font-bold text-slate-950' : ''
                          }`}
                        >
                          {formatWeight(row.avgOz)}
                        </td>
                        <td
                          className={`py-2.5 px-2 text-right text-xs text-slate-600 tabular-nums whitespace-nowrap ${
                            sortKey === 'bestOz' ? 'bg-amber-50/50 font-bold text-slate-950' : ''
                          }`}
                        >
                          {formatWeight(row.bestOz)}
                        </td>
                        <td
                          className={`py-2.5 px-2 text-right text-xs text-slate-600 tabular-nums whitespace-nowrap ${
                            sortKey === 'avgSecPts' ? 'bg-amber-50/50 font-bold text-slate-950' : ''
                          }`}
                        >
                          {row.avgSecPts !== null ? row.avgSecPts.toFixed(2) : '—'}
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
                          className={`py-2.5 px-2 text-right text-xs font-medium text-indigo-700 tabular-nums whitespace-nowrap ${
                            sortKey === 'avgPegRank' ? 'bg-amber-50/50 font-bold text-indigo-900' : ''
                          }`}
                        >
                          {row.avgPegRank !== null ? `#${row.avgPegRank.toFixed(1)}` : '—'}
                        </td>
                        <td
                          className={`py-2.5 pl-2 pr-3 text-right text-xs text-slate-500 tabular-nums ${
                            sortKey === 'matches' ? 'bg-amber-50/50 font-bold text-slate-950' : ''
                          }`}
                        >
                          {row.matches}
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

      {/* Tap-to-Open Angler Profile Modal */}
      {selectedAngler && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedAnglerId(null)}
        >
          <div
            className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-slate-900 text-white flex items-start justify-between gap-3">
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
                className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Summary Stat Cards */}
            <div className="grid grid-cols-4 gap-2 p-4 bg-slate-50 border-b border-slate-200 text-center">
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
            <div className="p-3 bg-slate-100/70 overflow-y-auto space-y-2.5">
              {selectedAngler.results.map((res) => {
                const masterInfo = res.peg_id ? masterPegMap.get(res.peg_id) : undefined;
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
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-indigo-100/80 text-indigo-800 whitespace-nowrap">
                              Overall #{masterInfo.masterRank}
                            </span>
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 whitespace-nowrap">
                              Zone #{masterInfo.zoneRank}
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
    </div>
  );
}
