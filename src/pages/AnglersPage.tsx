import { useEffect, useMemo, useState } from 'react';
import { Award, Search, Users, X, ArrowUpDown } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatWeight } from '../lib/weights';
import type { Angler, MatchResult, SeasonFilter } from '../types/database';

interface AnglersPageProps {
  selectedSeason: SeasonFilter;
}

interface AnglerStatRow {
  angler: Angler;
  matches: number;
  totalOz: number;
  avgOz: number;
  bestOz: number;
  sectionWins: number;
  dnws: number;
  results: (MatchResult & { isSectionWin: boolean })[];
}

type SortKey = 'totalOz' | 'avgOz' | 'bestOz' | 'sectionWins' | 'matches';

export function AnglersPage({ selectedSeason }: AnglersPageProps) {
  const [results, setResults] = useState<MatchResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('totalOz');
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedAngler, setSelectedAngler] = useState<AnglerStatRow | null>(null);

  useEffect(() => {
    async function loadResults() {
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
        .select('*, angler:anglers(*), peg:pegs(*), match:matches(*)');

      if (matchIds !== null) {
        query = query.in('match_id', matchIds);
      }

      const { data } = await query;
      setResults((data ?? []) as MatchResult[]);
      setLoading(false);
    }

    void loadResults();
  }, [selectedSeason]);

  const anglerStats = useMemo<AnglerStatRow[]>(() => {
    // 1. Find top weight per (match_id, section_name) to flag section wins
    const sectionTopOz = new Map<string, number>();
    for (const r of results) {
      if (r.is_dnw || !r.section_name) continue;
      const key = `${r.match_id}__${r.section_name}`;
      const prev = sectionTopOz.get(key) ?? 0;
      if (r.total_weight_oz > prev) {
        sectionTopOz.set(key, r.total_weight_oz);
      }
    }

    // 2. Group results by angler
    const byAngler = new Map<
      string,
      { angler: Angler; items: (MatchResult & { isSectionWin: boolean })[] }
    >();

    for (const r of results) {
      if (!r.angler) continue;
      const key = `${r.match_id}__${r.section_name ?? ''}`;
      const top = sectionTopOz.get(key) ?? 0;
      const isSectionWin = Boolean(
        !r.is_dnw && r.section_name && top > 0 && r.total_weight_oz === top
      );

      const entry = byAngler.get(r.angler_id) ?? { angler: r.angler, items: [] };
      entry.items.push({ ...r, isSectionWin });
      byAngler.set(r.angler_id, entry);
    }

    // 3. Build stats rows
    const rows: AnglerStatRow[] = [];
    for (const { angler, items } of byAngler.values()) {
      const sortedItems = [...items].sort((a, b) =>
        (b.match?.match_date ?? '').localeCompare(a.match?.match_date ?? '')
      );
      const totalOz = items.reduce((sum, r) => sum + (r.is_dnw ? 0 : r.total_weight_oz), 0);
      const bestOz = Math.max(0, ...items.map((r) => (r.is_dnw ? 0 : r.total_weight_oz)));
      const sectionWins = items.filter((r) => r.isSectionWin).length;
      const dnws = items.filter((r) => r.is_dnw).length;

      rows.push({
        angler,
        matches: items.length,
        totalOz,
        avgOz: items.length > 0 ? Math.round(totalOz / items.length) : 0,
        bestOz,
        sectionWins,
        dnws,
        results: sortedItems,
      });
    }

    return rows;
  }, [results]);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? anglerStats.filter((row) => row.angler.name.toLowerCase().includes(q))
      : anglerStats;

    return [...filtered].sort((a, b) => {
      const diff = a[sortKey] - b[sortKey];
      if (diff !== 0) return sortAsc ? diff : -diff;
      return b.totalOz - a.totalOz || a.angler.name.localeCompare(b.angler.name);
    });
  }, [anglerStats, search, sortKey, sortAsc]);

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(false);
    }
  }

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
        Loading angler stats...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Search Bar */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search angler name..."
          className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-200 rounded-2xl shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
        />
      </div>

      {/* Sortable Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="font-bold text-slate-900 text-sm sm:text-base">
              Individual Angler Stats ({filteredAndSorted.length})
            </h2>
            <p className="text-[11px] text-slate-500">
              Tap column headers to sort • Tap any angler for match history
            </p>
          </div>
        </div>

        {filteredAndSorted.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No anglers found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 pl-3 pr-2 w-8">#</th>
                  <th className="py-2.5 px-2 sticky left-0 bg-slate-50">Angler</th>
                  {(
                    [
                      ['totalOz', 'Total'],
                      ['avgOz', 'Avg'],
                      ['bestOz', 'Best'],
                      ['sectionWins', 'Sec'],
                      ['matches', 'Rds'],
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
                {filteredAndSorted.map((row, idx) => (
                  <tr
                    key={row.angler.id}
                    onClick={() => setSelectedAngler(row)}
                    className="cursor-pointer hover:bg-amber-50/60 transition"
                  >
                    <td className="py-2.5 pl-3 pr-2 text-xs font-semibold text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-2 font-medium text-slate-900 whitespace-nowrap sticky left-0 bg-white">
                      <div className="flex items-center gap-1.5">
                        <span>{row.angler.name}</span>
                        {row.angler.is_guest && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                            SUB
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-bold text-slate-950 tabular-nums whitespace-nowrap">
                      {formatWeight(row.totalOz)}
                    </td>
                    <td className="py-2.5 px-2 text-right text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatWeight(row.avgOz)}
                    </td>
                    <td className="py-2.5 px-2 text-right text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatWeight(row.bestOz)}
                    </td>
                    <td className="py-2.5 px-2 text-right whitespace-nowrap">
                      {row.sectionWins > 0 ? (
                        <span className="inline-flex items-center gap-0.5 text-xs font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          {row.sectionWins}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">0</span>
                      )}
                    </td>
                    <td className="py-2.5 pl-2 pr-3 text-right text-xs text-slate-500 tabular-nums">
                      {row.matches}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Tap-to-Open Angler Profile Modal */}
      {selectedAngler && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedAngler(null)}
        >
          <div
            className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-slate-900 text-white flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs text-amber-400 font-semibold">
                  <Users className="w-3.5 h-3.5" />
                  <span>{selectedAngler.angler.is_guest ? 'Substitute / Guest' : 'League Angler'}</span>
                </div>
                <h3 className="text-lg font-bold mt-0.5">{selectedAngler.angler.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAngler(null)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Summary Stat Cards */}
            <div className="grid grid-cols-4 gap-2 p-4 bg-slate-50 border-b border-slate-200 text-center">
              <div className="bg-white rounded-xl border border-slate-200 p-2">
                <div className="text-[10px] font-semibold uppercase text-slate-400">Total</div>
                <div className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums">
                  {formatWeight(selectedAngler.totalOz)}
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-2">
                <div className="text-[10px] font-semibold uppercase text-slate-400">Avg</div>
                <div className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums">
                  {formatWeight(selectedAngler.avgOz)}
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-2">
                <div className="text-[10px] font-semibold uppercase text-slate-400">Best</div>
                <div className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums">
                  {formatWeight(selectedAngler.bestOz)}
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-2">
                <div className="text-[10px] font-semibold uppercase text-slate-400">Sec Wins</div>
                <div className="text-xs sm:text-sm font-bold text-emerald-700">
                  {selectedAngler.sectionWins}
                </div>
              </div>
            </div>

            {/* Match History */}
            <div className="p-4 overflow-y-auto divide-y divide-slate-100">
              {selectedAngler.results.map((res) => (
                <div key={res.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-slate-900">
                        {res.match?.title ?? `Round ${res.match?.round_number ?? '?'}`}
                      </span>
                      <span className="text-xs text-slate-400">{res.match?.match_date}</span>
                      {res.is_substitute && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                          SUB
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">
                      {res.peg ? `${res.peg.lake} — Peg ${res.peg.peg_number}` : 'No peg recorded'}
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
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
