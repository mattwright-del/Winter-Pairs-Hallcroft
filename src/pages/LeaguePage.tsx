import { useEffect, useMemo, useState } from 'react';
import { Trophy, X, Award, Users } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatWeight } from '../lib/weights';
import type { Match, MatchResult, Pair, Season, SeasonFilter } from '../types/database';

interface LeaguePageProps {
  seasons: Season[];
  selectedSeason: SeasonFilter;
}

interface PairStanding {
  pair: Pair;
  rank: number;
  totalOz: number;
  roundsFished: number;
  roundTotals: Record<string, { totalOz: number; results: MatchResult[] }>;
}

export function LeaguePage({ seasons, selectedSeason }: LeaguePageProps) {
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [results, setResults] = useState<MatchResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPair, setSelectedPair] = useState<PairStanding | null>(null);

  const activeSeasonId =
    selectedSeason === 'ALL'
      ? (seasons.find((s) => s.is_active)?.id ?? seasons[0]?.id ?? null)
      : selectedSeason;

  const activeSeasonName =
    seasons.find((s) => s.id === activeSeasonId)?.name ?? 'Current Season';

  useEffect(() => {
    async function loadLeagueData() {
      if (!activeSeasonId) {
        setLoading(false);
        return;
      }

      setLoading(true);

      const [{ data: pairData }, { data: matchData }] = await Promise.all([
        supabase
          .from('pairs')
          .select(
            '*, angler_1:anglers!pairs_angler_1_id_fkey(*), angler_2:anglers!pairs_angler_2_id_fkey(*)'
          )
          .eq('season_id', activeSeasonId)
          .order('pair_name', { ascending: true }),
        supabase
          .from('matches')
          .select('*')
          .eq('season_id', activeSeasonId)
          .order('round_number', { ascending: true }),
      ]);

      const typedPairs = (pairData ?? []) as Pair[];
      const typedMatches = (matchData ?? []) as Match[];
      setPairs(typedPairs);
      setMatches(typedMatches);

      if (typedMatches.length > 0) {
        const matchIds = typedMatches.map((m) => m.id);
        const { data: resultData } = await supabase
          .from('match_results')
          .select('*, angler:anglers(*), peg:pegs(*), match:matches(*)')
          .in('match_id', matchIds);

        setResults((resultData ?? []) as MatchResult[]);
      } else {
        setResults([]);
      }

      setLoading(false);
    }

    void loadLeagueData();
  }, [activeSeasonId]);

  const roundSlots = useMemo(() => {
    const maxRound = Math.max(6, ...matches.map((m) => m.round_number));
    return Array.from({ length: maxRound }, (_, i) => i + 1);
  }, [matches]);

  const matchByRound = useMemo(() => {
    const map = new Map<number, Match>();
    for (const m of matches) {
      map.set(m.round_number, m);
    }
    return map;
  }, [matches]);

  const standings = useMemo<PairStanding[]>(() => {
    const rows: PairStanding[] = pairs.map((pair) => {
      const pairResults = results.filter((r) => r.pair_id === pair.id);
      const roundTotals: Record<string, { totalOz: number; results: MatchResult[] }> = {};

      let totalOz = 0;
      for (const r of pairResults) {
        const oz = r.is_dnw ? 0 : r.total_weight_oz;
        totalOz += oz;
        if (!roundTotals[r.match_id]) {
          roundTotals[r.match_id] = { totalOz: 0, results: [] };
        }
        roundTotals[r.match_id].totalOz += oz;
        roundTotals[r.match_id].results.push(r);
      }

      return {
        pair,
        rank: 1,
        totalOz,
        roundsFished: Object.keys(roundTotals).length,
        roundTotals,
      };
    });

    rows.sort((a, b) => b.totalOz - a.totalOz || a.pair.pair_name.localeCompare(b.pair.pair_name));

    let currentRank = 1;
    for (let i = 0; i < rows.length; i++) {
      if (i > 0 && rows[i].totalOz < rows[i - 1].totalOz) {
        currentRank = i + 1;
      }
      rows[i].rank = currentRank;
    }

    return rows;
  }, [pairs, results]);

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
        Loading league table...
      </div>
    );
  }

  if (standings.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
        <Trophy className="w-8 h-8 text-slate-300 mx-auto" />
        <h2 className="font-bold text-slate-900">No Pairs Found</h2>
        <p className="text-sm text-slate-500">
          Add your season and pairs in Setup or via Supabase to see the league table.
        </p>
      </div>
    );
  }

  const leader = standings[0];

  return (
    <div className="space-y-4">
      {/* Top Summary Strip */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-sm">
          <div className="text-[11px] font-medium text-slate-500">Season</div>
          <div className="text-sm sm:text-base font-bold text-slate-900 truncate">
            {activeSeasonName}
          </div>
          <div className="text-[11px] text-slate-400">
            {matches.length} of 6 rounds
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-sm">
          <div className="text-[11px] font-medium text-slate-500">Pairs</div>
          <div className="text-sm sm:text-base font-bold text-slate-900">
            {standings.length}
          </div>
          <div className="text-[11px] text-emerald-600 font-medium">
            Top 10 paid
          </div>
        </div>

        <div className="bg-slate-900 text-white rounded-2xl border border-slate-800 p-3 shadow-sm">
          <div className="text-[11px] font-medium text-amber-400 flex items-center gap-1">
            <Trophy className="w-3 h-3" />
            Leaders
          </div>
          <div className="text-xs sm:text-sm font-bold truncate">
            {leader.pair.pair_name}
          </div>
          <div className="text-[11px] text-slate-300">
            {formatWeight(leader.totalOz)}
          </div>
        </div>
      </div>

      {/* Standings Container */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-slate-900 text-sm sm:text-base">
              Overall Pairs Standings
            </h2>
            <p className="text-[11px] text-slate-500">
              Tap any pair to view round-by-round pegs &amp; weights
            </p>
          </div>
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
            Top 10 Paid
          </span>
        </div>

        {/* Mobile Card List (Full-Width Pair Header + 6-Round Grid + Side Total) */}
        <div className="sm:hidden divide-y divide-slate-100">
          {standings.map((row) => {
            const isPaid = row.rank <= 10;
            const isPodium = row.rank <= 3;

            return (
              <button
                key={row.pair.id}
                type="button"
                onClick={() => setSelectedPair(row)}
                className={`w-full text-left px-3.5 py-3 transition hover:bg-amber-50/60 active:bg-amber-50 space-y-2.5 ${
                  isPaid ? 'bg-emerald-50/25' : 'bg-white'
                }`}
              >
                {/* Top Row: Rank + Full Pair Name */}
                <div className="flex items-center gap-2.5">
                  <span
                    className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold shrink-0 ${
                      row.rank === 1
                        ? 'bg-amber-400 text-slate-950'
                        : row.rank === 2
                          ? 'bg-slate-300 text-slate-900'
                          : row.rank === 3
                            ? 'bg-amber-700 text-white'
                            : isPaid
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {row.rank}
                  </span>
                  <span className="font-bold text-sm text-slate-900 leading-snug">
                    {row.pair.pair_name}
                  </span>
                  {isPodium && <Award className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                </div>

                {/* Bottom Split: 6 Rounds Grid (Left) + Total Box (Right) */}
                <div className="flex items-stretch gap-2">
                  <div className="flex-1 bg-slate-50/90 rounded-xl p-2 border border-slate-200/80 grid grid-cols-3 gap-x-1 gap-y-2 text-center">
                    {roundSlots.map((roundNum) => {
                      const match = matchByRound.get(roundNum);
                      const rd = match ? row.roundTotals[match.id] : undefined;
                      return (
                        <div key={roundNum}>
                          <div className="text-[10px] uppercase tracking-wide text-slate-400 font-semibold">
                            R{roundNum}
                          </div>
                          <div
                            className={`text-[11px] font-semibold tabular-nums whitespace-nowrap ${
                              rd ? 'text-slate-800' : 'text-slate-300'
                            }`}
                          >
                            {rd ? formatWeight(rd.totalOz) : '—'}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="w-24 shrink-0 bg-slate-100/90 rounded-xl px-2 py-2 border border-slate-200 flex flex-col items-center justify-center text-center">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                      Total
                    </div>
                    <div className="text-xs font-extrabold text-slate-950 tabular-nums whitespace-nowrap mt-0.5">
                      {formatWeight(row.totalOz)}
                    </div>
                    <div className="text-[10px] text-slate-400 font-medium tabular-nums mt-0.5">
                      {row.roundsFished} {row.roundsFished === 1 ? 'rd' : 'rds'}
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
                <th className="py-2.5 pl-3 pr-2 font-semibold w-10">Pos</th>
                <th className="py-2.5 px-2 font-semibold sticky left-0 bg-slate-50">Pair</th>
                {matches.map((m) => (
                  <th key={m.id} className="py-2.5 px-2 font-semibold text-right whitespace-nowrap">
                    R{m.round_number}
                  </th>
                ))}
                <th className="py-2.5 pl-2 pr-3 font-semibold text-right whitespace-nowrap">
                  Total
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {standings.map((row) => {
                const isPaid = row.rank <= 10;
                const isPodium = row.rank <= 3;

                return (
                  <tr
                    key={row.pair.id}
                    onClick={() => setSelectedPair(row)}
                    className={`cursor-pointer transition hover:bg-amber-50/60 ${
                      isPaid ? 'bg-emerald-50/20' : 'bg-white'
                    }`}
                  >
                    <td className="py-2.5 pl-3 pr-2 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold ${
                          row.rank === 1
                            ? 'bg-amber-400 text-slate-950'
                            : row.rank === 2
                              ? 'bg-slate-300 text-slate-900'
                              : row.rank === 3
                                ? 'bg-amber-700 text-white'
                                : isPaid
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'text-slate-500'
                        }`}
                      >
                        {row.rank}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 font-medium text-slate-900 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span>{row.pair.pair_name}</span>
                        {isPodium && <Award className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                      </div>
                    </td>
                    {matches.map((m) => {
                      const rd = row.roundTotals[m.id];
                      return (
                        <td
                          key={m.id}
                          className="py-2.5 px-2 text-right text-xs text-slate-600 tabular-nums whitespace-nowrap"
                        >
                          {rd ? formatWeight(rd.totalOz) : '—'}
                        </td>
                      );
                    })}
                    <td className="py-2.5 pl-2 pr-3 text-right font-bold text-slate-950 tabular-nums whitespace-nowrap">
                      {formatWeight(row.totalOz)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Tap-to-Open Pair Breakdown Modal */}
      {selectedPair && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedPair(null)}
        >
          <div
            className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-slate-900 text-white flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs text-amber-400 font-semibold">
                  <Users className="w-3.5 h-3.5" />
                  <span>Rank #{selectedPair.rank} Overall</span>
                </div>
                <h3 className="text-base sm:text-lg font-bold mt-0.5">
                  {selectedPair.pair.pair_name}
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Total Weight: <strong className="text-white">{formatWeight(selectedPair.totalOz)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPair(null)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3">
              {matches.map((match) => {
                const rd = selectedPair.roundTotals[match.id];
                return (
                  <div
                    key={match.id}
                    className="border border-slate-200 rounded-xl overflow-hidden"
                  >
                    <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-800">
                        {match.title ?? `Round ${match.round_number}`}
                        <span className="font-normal text-slate-500 ml-1.5">
                          ({match.match_date})
                        </span>
                      </span>
                      <span className="font-bold text-slate-900 tabular-nums">
                        {rd ? formatWeight(rd.totalOz) : 'No score'}
                      </span>
                    </div>

                    {rd && rd.results.length > 0 ? (
                      <div className="divide-y divide-slate-100">
                        {rd.results.map((res) => (
                          <div
                            key={res.id}
                            className="px-3 py-2 flex items-center justify-between text-sm"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-medium text-slate-900 truncate">
                                  {res.angler?.name ?? 'Unknown'}
                                </span>
                                {res.is_substitute && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                    SUB
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {res.peg
                                  ? `${res.peg.lake} — Peg ${res.peg.peg_number}`
                                  : 'No peg recorded'}
                              </div>
                            </div>
                            <div className="font-semibold text-slate-900 tabular-nums shrink-0 ml-2">
                              {formatWeight(res.total_weight_oz, res.is_dnw)}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="px-3 py-2 text-xs text-slate-400">
                        No weights entered yet.
                      </div>
                    )}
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
