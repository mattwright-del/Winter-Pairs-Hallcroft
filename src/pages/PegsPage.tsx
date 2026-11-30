import { useEffect, useMemo, useState } from 'react';
import { Award, MapPin, X, ArrowUpDown } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatWeight } from '../lib/weights';
import type { MatchResult, Peg, SeasonFilter } from '../types/database';

interface PegsPageProps {
  selectedSeason: SeasonFilter;
}

interface PegStatRow {
  peg: Peg;
  timesFished: number;
  avgOz: number;
  bestOz: number;
  sectionWins: number;
  results: (MatchResult & { isSectionWin: boolean })[];
}

type SortKey = 'sort_order' | 'avgOz' | 'bestOz' | 'sectionWins' | 'timesFished';

export function PegsPage({ selectedSeason }: PegsPageProps) {
  const [pegs, setPegs] = useState<Peg[]>([]);
  const [results, setResults] = useState<MatchResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [lakeFilter, setLakeFilter] = useState<string>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('avgOz');
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedPeg, setSelectedPeg] = useState<PegStatRow | null>(null);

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

  const lakes = useMemo(() => {
    return Array.from(new Set(pegs.map((p) => p.lake)));
  }, [pegs]);

  const pegStats = useMemo<PegStatRow[]>(() => {
    const sectionTopOz = new Map<string, number>();
    for (const r of results) {
      if (r.is_dnw || !r.section_name) continue;
      const key = `${r.match_id}__${r.section_name}`;
      const prev = sectionTopOz.get(key) ?? 0;
      if (r.total_weight_oz > prev) {
        sectionTopOz.set(key, r.total_weight_oz);
      }
    }

    const byPeg = new Map<string, (MatchResult & { isSectionWin: boolean })[]>();
    for (const r of results) {
      if (!r.peg_id) continue;
      const key = `${r.match_id}__${r.section_name ?? ''}`;
      const top = sectionTopOz.get(key) ?? 0;
      const isSectionWin = Boolean(
        !r.is_dnw && r.section_name && top > 0 && r.total_weight_oz === top
      );
      const list = byPeg.get(r.peg_id) ?? [];
      list.push({ ...r, isSectionWin });
      byPeg.set(r.peg_id, list);
    }

    return pegs.map((peg) => {
      const items = [...(byPeg.get(peg.id) ?? [])].sort(
        (a, b) => (b.is_dnw ? 0 : b.total_weight_oz) - (a.is_dnw ? 0 : a.total_weight_oz)
      );
      const totalOz = items.reduce((sum, r) => sum + (r.is_dnw ? 0 : r.total_weight_oz), 0);
      const bestOz = Math.max(0, ...items.map((r) => (r.is_dnw ? 0 : r.total_weight_oz)));
      const sectionWins = items.filter((r) => r.isSectionWin).length;

      return {
        peg,
        timesFished: items.length,
        avgOz: items.length > 0 ? Math.round(totalOz / items.length) : 0,
        bestOz,
        sectionWins,
        results: items,
      };
    });
  }, [pegs, results]);

  const filteredAndSorted = useMemo(() => {
    const filtered =
      lakeFilter === 'ALL'
        ? pegStats
        : pegStats.filter((row) => row.peg.lake === lakeFilter);

    return [...filtered].sort((a, b) => {
      let diff = 0;
      if (sortKey === 'sort_order') {
        diff = a.peg.lake.localeCompare(b.peg.lake) || a.peg.sort_order - b.peg.sort_order;
        return sortAsc ? diff : -diff;
      }
      diff = a[sortKey] - b[sortKey];
      if (diff !== 0) return sortAsc ? diff : -diff;
      return b.avgOz - a.avgOz || a.peg.sort_order - b.peg.sort_order;
    });
  }, [pegStats, lakeFilter, sortKey, sortAsc]);

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(key === 'sort_order');
    }
  }

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
        Loading peg form guide...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Lake Filter Pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setLakeFilter('ALL')}
          className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap border transition ${
            lakeFilter === 'ALL'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          All Lakes ({pegs.length})
        </button>
        {lakes.map((lake) => (
          <button
            key={lake}
            type="button"
            onClick={() => setLakeFilter(lake)}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap border transition ${
              lakeFilter === lake
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {lake}
          </button>
        ))}
      </div>

      {/* Peg Form Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100">
          <h2 className="font-bold text-slate-900 text-sm sm:text-base">
            Hallcroft Peg Form Guide
          </h2>
          <p className="text-[11px] text-slate-500">
            Tap column headers to sort • Tap any peg to see every recorded weight
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                <th
                  onClick={() => handleSort('sort_order')}
                  className="py-2.5 pl-3 pr-2 sticky left-0 bg-slate-50 cursor-pointer select-none hover:text-slate-900"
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
                {(
                  [
                    ['avgOz', 'Avg'],
                    ['bestOz', 'Best'],
                    ['sectionWins', 'Sec'],
                    ['timesFished', 'Fished'],
                  ] as [SortKey, string][]
                ).map(([key, label]) => (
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
              {filteredAndSorted.map((row) => (
                <tr
                  key={row.peg.id}
                  onClick={() => setSelectedPeg(row)}
                  className="cursor-pointer hover:bg-amber-50/60 transition"
                >
                  <td className="py-2.5 pl-3 pr-2 whitespace-nowrap sticky left-0 bg-white">
                    <div className="font-bold text-slate-900">
                      Peg {row.peg.peg_number}
                    </div>
                    <div className="text-[11px] text-slate-500">{row.peg.lake}</div>
                  </td>
                  <td className="py-2.5 px-2 text-right font-bold text-slate-950 tabular-nums whitespace-nowrap">
                    {row.timesFished > 0 ? formatWeight(row.avgOz) : '—'}
                  </td>
                  <td className="py-2.5 px-2 text-right text-xs text-slate-600 tabular-nums whitespace-nowrap">
                    {row.timesFished > 0 ? formatWeight(row.bestOz) : '—'}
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
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Tap-to-Open Peg History Modal */}
      {selectedPeg && (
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
                <div className="flex items-center gap-1.5 text-xs text-amber-400 font-semibold">
                  <MapPin className="w-3.5 h-3.5" />
                  <span>{selectedPeg.peg.lake} • {selectedPeg.peg.zone}</span>
                </div>
                <h3 className="text-lg font-bold mt-0.5">
                  Peg {selectedPeg.peg.peg_number}
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Avg: <strong className="text-white">{formatWeight(selectedPeg.avgOz)}</strong> • Best:{' '}
                  <strong className="text-white">{formatWeight(selectedPeg.bestOz)}</strong>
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
                        {res.match?.title ?? `Round ${res.match?.round_number ?? '?'}`} ({res.match?.match_date})
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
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
