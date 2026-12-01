import { useEffect, useMemo, useState } from 'react';
import { Award, MapPin, X, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatWeight } from '../lib/weights';
import { calculateStats, formatOrdinal, type PegStatRow } from '../lib/stats';
import type { MatchResult, Peg, SeasonFilter } from '../types/database';

interface PegsPageProps {
  selectedSeason: SeasonFilter;
}

type SortKey =
  | 'sort_order'
  | 'totalOz'
  | 'avgOz'
  | 'bestOz'
  | 'avgSectionPos'
  | 'sectionWins'
  | 'timesFished';

const LOWEST_FIRST_KEYS: SortKey[] = ['sort_order', 'avgSectionPos'];

const SORT_OPTIONS: { key: SortKey; tableLabel: string; pillLabel: string }[] = [
  { key: 'totalOz', tableLabel: 'Total Wt', pillLabel: 'Total Wt' },
  { key: 'avgOz', tableLabel: 'Avg Wt', pillLabel: 'Avg Wt' },
  { key: 'bestOz', tableLabel: 'Best', pillLabel: 'Best Wt' },
  { key: 'avgSectionPos', tableLabel: 'Avg Sec', pillLabel: 'Avg Sec' },
  { key: 'sectionWins', tableLabel: 'Sec W', pillLabel: 'Sec Wins' },
  { key: 'timesFished', tableLabel: 'Fished', pillLabel: 'Fished' },
  { key: 'sort_order', tableLabel: 'Peg', pillLabel: 'Peg #' },
];

const TABLE_COLUMNS: { key: SortKey; label: string }[] = [
  { key: 'totalOz', label: 'Total Wt' },
  { key: 'avgOz', label: 'Avg Wt' },
  { key: 'bestOz', label: 'Best' },
  { key: 'avgSectionPos', label: 'Avg Sec' },
  { key: 'sectionWins', label: 'Sec W' },
  { key: 'timesFished', label: 'Fished' },
];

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
        modalPill: 'bg-lime-500/20 text-lime-200 border-lime-400/30',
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
  const [results, setResults] = useState<MatchResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [lakeFilter, setLakeFilter] = useState<string>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>(() =>
    selectedSeason === 'ALL' ? 'totalOz' : 'avgOz'
  );
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedPeg, setSelectedPeg] = useState<PegStatRow | null>(null);

  useEffect(() => {
    setSortKey(selectedSeason === 'ALL' ? 'totalOz' : 'avgOz');
    setSortAsc(false);
  }, [selectedSeason]);

  useEffect(() => {
    async function loadPegData() {
      setLoading(true);

      const { data: pegData } = await supabase
        .from('pegs')
        .select('*')
        .order('lake', { ascending: true })
        .order('sort_order', { ascending: true });

      setPegs((pegData ?? []) as Peg[]);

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

  const { pegStats } = useMemo(() => calculateStats(results, pegs), [results, pegs]);

  const visiblePegStats = useMemo(() => {
    return results.length > 0
      ? pegStats.filter((row) => row.timesFished > 0)
      : pegStats;
  }, [pegStats, results.length]);

  const lakes = useMemo(() => {
    return Array.from(new Set(visiblePegStats.map((row) => row.peg.lake)));
  }, [visiblePegStats]);

  const activeLakeFilter =
    lakeFilter === 'ALL' || lakes.includes(lakeFilter) ? lakeFilter : 'ALL';

  const filteredAndSorted = useMemo(() => {
    const filtered =
      activeLakeFilter === 'ALL'
        ? visiblePegStats
        : visiblePegStats.filter((row) => row.peg.lake === activeLakeFilter);

    return [...filtered].sort((a, b) => {
      if (sortKey === 'sort_order') {
        const diff = a.peg.lake.localeCompare(b.peg.lake) || a.peg.sort_order - b.peg.sort_order;
        return sortAsc ? diff : -diff;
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
  }, [visiblePegStats, activeLakeFilter, sortKey, sortAsc]);

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(LOWEST_FIRST_KEYS.includes(key));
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
  const selectedModalTheme = selectedPeg ? getLakeTheme(selectedPeg.peg.lake) : null;

  return (
    <div className="space-y-4">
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
        <div className="px-4 py-3 border-b border-slate-100">
          <h2 className="font-bold text-slate-900 text-sm sm:text-base">
            Hallcroft Peg Rankings &amp; Form Guide
          </h2>
          <p className="text-[11px] text-slate-500 hidden sm:block">
            {selectedSeason === 'ALL'
              ? 'Ranked by total weight • Tap any column header to re-rank • Tap a peg for full history'
              : 'Ranked by average weight • Tap any column header to re-rank • Tap a peg for full history'}
          </p>
          <p className="text-[11px] text-slate-500 sm:hidden">
            Sort by stat below • Tap any peg for full history
          </p>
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
                    ? 'bg-slate-900 text-white shadow-xs'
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

        {/* Mobile Card List (Zero Horizontal Scroll) */}
        <div className="sm:hidden divide-y divide-slate-100">
          {filteredAndSorted.map((row, idx) => {
            const displayRank = idx + 1;
            const theme = getLakeTheme(row.peg.lake);
            const showTotalPrimary =
              sortKey === 'totalOz' ||
              (sortKey !== 'avgOz' && sortKey !== 'bestOz' && selectedSeason === 'ALL');
            const primaryWeightOz =
              sortKey === 'bestOz'
                ? row.bestOz
                : showTotalPrimary
                  ? row.totalOz
                  : row.avgOz;
            const primaryWeightLabel =
              sortKey === 'bestOz' ? 'best' : showTotalPrimary ? 'total' : 'avg';

            return (
              <button
                key={row.peg.id}
                type="button"
                onClick={() => setSelectedPeg(row)}
                className={`w-full text-left px-3.5 py-3 hover:bg-amber-50/60 active:bg-amber-50 transition space-y-2.5 ${theme.rowBorder}`}
              >
                {/* Top Row: Rank, Peg & Lake Pill, Primary Weight */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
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

                    <div className="min-w-0">
                      <div className="font-bold text-sm text-slate-900 leading-snug">
                        Peg {row.peg.peg_number}
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded-md border text-[10px] font-semibold ${theme.pill}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${theme.dot}`} />
                        {row.peg.lake}
                      </span>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-sm font-extrabold text-slate-950 tabular-nums">
                      {row.timesFished > 0 ? formatWeight(primaryWeightOz) : '—'}
                    </div>
                    <div className="text-[11px] text-slate-400 font-medium tabular-nums">
                      {primaryWeightLabel} • {row.timesFished} fished
                    </div>
                  </div>
                </div>

                {/* Bottom 3x2 Stat Grid */}
                <div className="grid grid-cols-3 gap-1.5 bg-slate-50 rounded-xl p-2 border border-slate-100 text-center">
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-slate-400 font-semibold">
                      Total Wt
                    </div>
                    <div className="text-xs font-bold text-slate-800 tabular-nums">
                      {row.timesFished > 0 ? formatWeight(row.totalOz) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-slate-400 font-semibold">
                      Avg Wt
                    </div>
                    <div className="text-xs font-semibold text-slate-700 tabular-nums">
                      {row.timesFished > 0 ? formatWeight(row.avgOz) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-slate-400 font-semibold">
                      Best
                    </div>
                    <div className="text-xs font-semibold text-slate-700 tabular-nums">
                      {row.timesFished > 0 ? formatWeight(row.bestOz) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-slate-400 font-semibold">
                      Avg Sec
                    </div>
                    <div className="text-xs font-bold text-indigo-700 tabular-nums">
                      {row.avgSectionPos !== null ? row.avgSectionPos.toFixed(2) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-slate-400 font-semibold">
                      Sec Wins
                    </div>
                    <div
                      className={`text-xs font-bold tabular-nums ${
                        row.sectionWins > 0 ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    >
                      {row.sectionWins}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-slate-400 font-semibold">
                      Fished
                    </div>
                    <div className="text-xs font-semibold text-slate-700 tabular-nums">
                      {row.timesFished}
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
                <th className="py-2.5 pl-3 pr-2 w-12 whitespace-nowrap">Rank</th>
                <th
                  onClick={() => handleSort('sort_order')}
                  className="py-2.5 px-2 sticky left-0 bg-slate-50 z-10 cursor-pointer select-none hover:text-slate-900 whitespace-nowrap"
                >
                  <span className="inline-flex items-center gap-0.5">
                    Peg
                    <ArrowUpDown
                      className={`w-3 h-3 ${
                        sortKey === 'sort_order' ? 'text-slate-900' : 'text-slate-300'
                      }`}
                    />
                  </span>
                </th>
                {TABLE_COLUMNS.map(({ key, label }) => (
                  <th
                    key={key}
                    onClick={() => handleSort(key)}
                    className="py-2.5 px-2 text-right whitespace-nowrap cursor-pointer select-none hover:text-slate-900"
                  >
                    <span className="inline-flex items-center gap-0.5 justify-end">
                      {label}
                      <ArrowUpDown
                        className={`w-3 h-3 ${
                          sortKey === key ? 'text-slate-900' : 'text-slate-300'
                        }`}
                      />
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredAndSorted.map((row, idx) => {
                const displayRank = idx + 1;
                const theme = getLakeTheme(row.peg.lake);
                return (
                  <tr
                    key={row.peg.id}
                    onClick={() => setSelectedPeg(row)}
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
                    <td className="py-2.5 px-2 whitespace-nowrap sticky left-0 bg-white group-hover:bg-amber-50/60 transition">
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
                    <td className="py-2.5 px-2 text-right font-bold text-slate-950 tabular-nums whitespace-nowrap">
                      {row.timesFished > 0 ? formatWeight(row.totalOz) : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-right font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                      {row.timesFished > 0 ? formatWeight(row.avgOz) : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-right text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {row.timesFished > 0 ? formatWeight(row.bestOz) : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-right text-xs font-medium text-indigo-700 tabular-nums whitespace-nowrap">
                      {row.avgSectionPos !== null ? row.avgSectionPos.toFixed(2) : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-right whitespace-nowrap">
                      {row.sectionWins > 0 ? (
                        <span className="inline-flex items-center text-xs font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          {row.sectionWins}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">0</span>
                      )}
                    </td>
                    <td className="py-2.5 pl-2 pr-3 text-right text-xs text-slate-500 tabular-nums">
                      {row.timesFished}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Tap-to-Open Peg History Modal */}
      {selectedPeg && selectedModalTheme && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedPeg(null)}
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
                <div className="flex items-center gap-2 mt-0.5">
                  <h3 className="text-lg font-bold">Peg {selectedPeg.peg.peg_number}</h3>
                  {selectedPeg.pegRank !== null && (
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber-400 text-slate-950">
                      Peg Rank #{selectedPeg.pegRank}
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
                onClick={() => setSelectedPeg(null)}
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
