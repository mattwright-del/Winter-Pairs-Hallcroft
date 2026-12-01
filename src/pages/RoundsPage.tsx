import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Calendar,
  Trophy,
  Award,
  Edit3,
  Plus,
  Save,
  X,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAdmin } from '../context/AdminContext';
import { formatWeight, toTotalOz } from '../lib/weights';
import type {
  Angler,
  Match,
  MatchResult,
  Pair,
  Peg,
  Season,
  SeasonFilter,
} from '../types/database';

interface RoundsPageProps {
  seasons: Season[];
  selectedSeason: SeasonFilter;
}

interface EntryRowState {
  existingResultId: string | null;
  pairId: string;
  defaultAnglerId: string;
  defaultAnglerName: string;
  isSubstitute: boolean;
  subName: string;
  pegId: string;
  sectionName: string;
  lbs: string;
  oz: string;
  isDnw: boolean;
}

function defaultSectionForPeg(peg: Peg | undefined): string {
  if (!peg) return '';
  const n = peg.sort_order;
  if (peg.lake === 'Moat (Outer)') {
    if (n <= 24) return 'Moat Sec 1 (12-24)';
    if (n <= 39) return 'Moat Sec 2 (27-39)';
    if (n <= 54) return 'Moat Sec 3 (42-54)';
    if (n <= 75) return 'Moat Sec 4 (60-75)';
    if (n <= 90) return 'Moat Sec 5 (78-90)';
    return 'Moat Sec 6 (93-102)';
  }
  if (peg.lake === 'Bridge (Outer)') {
    if (n <= 17) return 'Bridge Sec 1 (8-17)';
    if (n <= 29) return 'Bridge Sec 2 (20-29)';
    if (n <= 46) return 'Bridge Sec 3 (37-46)';
    return 'Bridge Sec 4 (48-55)';
  }
  if (peg.lake === 'Croft') {
    if (n <= 10) return 'Croft Sec 1 (2-10)';
    return 'Croft Sec 2 (20-28)';
  }
  return peg.lake;
}

export function RoundsPage({ seasons, selectedSeason }: RoundsPageProps) {
  const { isAdmin } = useAdmin();

  const [matches, setMatches] = useState<Match[]>([]);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [pegs, setPegs] = useState<Peg[]>([]);
  const [results, setResults] = useState<MatchResult[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'pairs' | 'sections'>('pairs');
  const [loading, setLoading] = useState(true);

  // Add Round modal
  const [showAddRound, setShowAddRound] = useState(false);
  const [newRoundNumber, setNewRoundNumber] = useState('2');
  const [newRoundDate, setNewRoundDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Data Entry mode
  const [isEditing, setIsEditing] = useState(false);
  const [entryRows, setEntryRows] = useState<Record<string, EntryRowState>>({});
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const activeSeasonId =
    selectedSeason === 'ALL'
      ? (seasons.find((s) => s.is_active)?.id ?? seasons[0]?.id ?? null)
      : selectedSeason;

  const loadSeasonData = useCallback(async () => {
    if (!activeSeasonId) {
      setLoading(false);
      return;
    }
    setLoading(true);

    const [{ data: matchData }, { data: pairData }, { data: pegData }] = await Promise.all([
      supabase
        .from('matches')
        .select('*')
        .eq('season_id', activeSeasonId)
        .order('round_number', { ascending: true }),
      supabase
        .from('pairs')
        .select(
          '*, angler_1:anglers!pairs_angler_1_id_fkey(*), angler_2:anglers!pairs_angler_2_id_fkey(*)'
        )
        .eq('season_id', activeSeasonId)
        .order('pair_name', { ascending: true }),
      supabase
        .from('pegs')
        .select('*')
        .order('lake', { ascending: true })
        .order('sort_order', { ascending: true }),
    ]);

    const typedMatches = (matchData ?? []) as Match[];
    setMatches(typedMatches);
    setPairs((pairData ?? []) as Pair[]);
    setPegs((pegData ?? []) as Peg[]);

    if (typedMatches.length > 0) {
      const nextNum = Math.max(...typedMatches.map((m) => m.round_number)) + 1;
      setNewRoundNumber(String(nextNum));
      setSelectedMatchId((prev) =>
        prev && typedMatches.some((m) => m.id === prev)
          ? prev
          : typedMatches[0].id
      );
    } else {
      setSelectedMatchId(null);
      setNewRoundNumber('1');
    }

    setLoading(false);
  }, [activeSeasonId]);

  const loadMatchResults = useCallback(async (matchId: string | null) => {
    if (!matchId) {
      setResults([]);
      return;
    }
    const { data } = await supabase
      .from('match_results')
      .select('*, angler:anglers(*), peg:pegs(*)')
      .eq('match_id', matchId);

    setResults((data ?? []) as MatchResult[]);
  }, []);

  useEffect(() => {
    void loadSeasonData();
  }, [loadSeasonData]);

  useEffect(() => {
    setIsEditing(false);
    setFeedback(null);
    void loadMatchResults(selectedMatchId);
  }, [selectedMatchId, loadMatchResults]);

  const selectedMatch = matches.find((m) => m.id === selectedMatchId) ?? null;

  const pegMap = useMemo(() => {
    const map = new Map<string, Peg>();
    for (const p of pegs) map.set(p.id, p);
    return map;
  }, [pegs]);

  // Pair standings for the selected round
  const pairRoundResults = useMemo(() => {
    const rows = pairs.map((pair) => {
      const pairRes = results.filter((r) => r.pair_id === pair.id);
      const totalOz = pairRes.reduce((sum, r) => sum + (r.is_dnw ? 0 : r.total_weight_oz), 0);
      const hasSub = pairRes.some((r) => r.is_substitute);
      const a1HadSub =
        hasSub && !pairRes.some((r) => r.angler_id === pair.angler_1_id);
      const a2HadSub =
        hasSub && !pairRes.some((r) => r.angler_id === pair.angler_2_id);

      return {
        pair,
        results: pairRes,
        totalOz,
        a1HadSub,
        a2HadSub,
        rank: 1,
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

  // Section groupings for the selected round
  const sectionsGrouped = useMemo(() => {
    const groups = new Map<string, MatchResult[]>();
    for (const r of results) {
      const sec = r.section_name || r.peg?.lake || 'Unassigned';
      const list = groups.get(sec) ?? [];
      list.push(r);
      groups.set(sec, list);
    }

    return Array.from(groups.entries())
      .map(([sectionName, list]) => {
        const sorted = [...list].sort(
          (a, b) => (a.peg?.sort_order ?? 999) - (b.peg?.sort_order ?? 999)
        );
        const topOz = Math.max(
          0,
          ...sorted.map((r) => (r.is_dnw ? 0 : r.total_weight_oz))
        );
        return { sectionName, rows: sorted, topOz };
      })
      .sort((a, b) => a.sectionName.localeCompare(b.sectionName));
  }, [results]);

  function openDataEntry() {
    const draft: Record<string, EntryRowState> = {};

    for (const pair of pairs) {
      const pairRes = results.filter((r) => r.pair_id === pair.id);
      const a1 = pair.angler_1;
      const a2 = pair.angler_2;

      const res1 = pairRes.find((r) => r.angler_id === pair.angler_1_id);
      const res2 = pairRes.find((r) => r.angler_id === pair.angler_2_id);
      const remaining = pairRes.filter((r) => r.id !== res1?.id && r.id !== res2?.id);

      const finalRes1 = res1 ?? (!res1 && remaining.length > 0 ? remaining.shift() : undefined);
      const finalRes2 = res2 ?? (!res2 && remaining.length > 0 ? remaining.shift() : undefined);

      const slots: {
        slotKey: string;
        defaultAngler: Angler | undefined;
        defaultId: string;
        res: MatchResult | undefined;
      }[] = [
        { slotKey: `${pair.id}_1`, defaultAngler: a1, defaultId: pair.angler_1_id, res: finalRes1 },
        { slotKey: `${pair.id}_2`, defaultAngler: a2, defaultId: pair.angler_2_id, res: finalRes2 },
      ];

      for (const slot of slots) {
        const r = slot.res;
        const isSub = Boolean(r && (r.is_substitute || r.angler_id !== slot.defaultId));
        draft[slot.slotKey] = {
          existingResultId: r?.id ?? null,
          pairId: pair.id,
          defaultAnglerId: slot.defaultId,
          defaultAnglerName: slot.defaultAngler?.name ?? 'Angler',
          isSubstitute: isSub,
          subName: isSub ? (r?.angler?.name ?? '') : '',
          pegId: r?.peg_id ?? '',
          sectionName: r?.section_name ?? '',
          lbs: r ? String(r.weight_lbs) : '',
          oz: r ? String(r.weight_oz) : '',
          isDnw: r?.is_dnw ?? false,
        };
      }
    }

    setEntryRows(draft);
    setFeedback(null);
    setIsEditing(true);
  }

  function updateEntryRow(slotKey: string, patch: Partial<EntryRowState>) {
    setEntryRows((prev) => {
      const current = prev[slotKey];
      if (!current) return prev;
      const next = { ...current, ...patch };
      if (patch.pegId !== undefined) {
        const peg = pegMap.get(patch.pegId);
        next.sectionName = defaultSectionForPeg(peg);
      }
      return { ...prev, [slotKey]: next };
    });
  }

  async function handleSaveEntries() {
    if (!selectedMatchId) return;
    setSaving(true);
    setFeedback(null);

    const rowsList = Object.values(entryRows);

    // 1. Ensure any substitute anglers exist in `anglers`
    const subNames = Array.from(
      new Set(
        rowsList
          .filter((r) => r.isSubstitute && r.subName.trim().length > 0)
          .map((r) => r.subName.trim())
      )
    );

    const subNameToId = new Map<string, string>();
    if (subNames.length > 0) {
      const { error: subUpsertErr } = await supabase
        .from('anglers')
        .upsert(
          subNames.map((name) => ({ name, is_guest: true })),
          { onConflict: 'name' }
        );

      if (subUpsertErr) {
        setSaving(false);
        setFeedback({ type: 'error', text: subUpsertErr.message });
        return;
      }

      const { data: subRows, error: subFetchErr } = await supabase
        .from('anglers')
        .select('id, name')
        .in('name', subNames);

      if (subFetchErr || !subRows) {
        setSaving(false);
        setFeedback({ type: 'error', text: subFetchErr?.message ?? 'Failed loading subs' });
        return;
      }

      for (const s of subRows as { id: string; name: string }[]) {
        subNameToId.set(s.name, s.id);
      }
    }

    // 2. Build payload for every row that has a peg, weight, or DNW entered
    const payload = rowsList
      .filter((r) => {
        const hasWeight = r.lbs.trim() !== '' || r.oz.trim() !== '';
        return r.pegId !== '' || hasWeight || r.isDnw;
      })
      .map((r) => {
        const lbs = Math.max(0, parseInt(r.lbs || '0', 10) || 0);
        const oz = Math.max(0, Math.min(15, parseInt(r.oz || '0', 10) || 0));
        const anglerId =
          r.isSubstitute && r.subName.trim()
            ? (subNameToId.get(r.subName.trim()) ?? r.defaultAnglerId)
            : r.defaultAnglerId;

        return {
          match_id: selectedMatchId,
          pair_id: r.pairId,
          angler_id: anglerId,
          peg_id: r.pegId || null,
          is_substitute: r.isSubstitute && r.subName.trim().length > 0,
          section_name: r.sectionName || null,
          weight_lbs: r.isDnw ? 0 : lbs,
          weight_oz: r.isDnw ? 0 : oz,
          is_dnw: r.isDnw,
        };
      });

    // Replace results for this match cleanly so swapping an angler for a sub never leaves a duplicate row
    const { error: deleteErr } = await supabase
      .from('match_results')
      .delete()
      .eq('match_id', selectedMatchId);

    if (deleteErr) {
      setSaving(false);
      setFeedback({ type: 'error', text: deleteErr.message });
      return;
    }

    if (payload.length > 0) {
      const { error: insertErr } = await supabase.from('match_results').insert(payload);
      if (insertErr) {
        setSaving(false);
        setFeedback({ type: 'error', text: insertErr.message });
        return;
      }
    }

    await supabase
      .from('matches')
      .update({ is_completed: payload.length > 0 })
      .eq('id', selectedMatchId);

    await loadMatchResults(selectedMatchId);
    setSaving(false);
    setIsEditing(false);
    setFeedback({ type: 'success', text: `Saved ${payload.length} angler weights.` });
  }

  async function handleAddRound(e: FormEvent) {
    e.preventDefault();
    if (!activeSeasonId) return;
    const num = parseInt(newRoundNumber, 10);
    if (!Number.isFinite(num) || num < 1) return;

    const { data, error } = await supabase
      .from('matches')
      .insert({
        season_id: activeSeasonId,
        round_number: num,
        match_date: newRoundDate,
        title: `Round ${num}`,
        is_completed: false,
      })
      .select()
      .single();

    if (error) {
      setFeedback({ type: 'error', text: error.message });
      return;
    }

    const created = data as Match;
    setShowAddRound(false);
    await loadSeasonData();
    setSelectedMatchId(created.id);
    setFeedback({ type: 'success', text: `Created Round ${num}.` });
  }

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
        Loading rounds...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-red-50 text-red-800 border-red-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Round Picker Strip */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {matches.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setSelectedMatchId(m.id)}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap border transition ${
              m.id === selectedMatchId
                ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {m.title ?? `Round ${m.round_number}`}
          </button>
        ))}

        {isAdmin && (
          <button
            type="button"
            onClick={() => setShowAddRound(true)}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap bg-amber-400 text-slate-950 hover:bg-amber-300 transition"
          >
            <Plus className="w-4 h-4" />
            Add Round
          </button>
        )}
      </div>

      {!selectedMatch ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
          <Calendar className="w-8 h-8 text-slate-300 mx-auto" />
          <h2 className="font-bold text-slate-900">No Rounds Yet</h2>
          <p className="text-sm text-slate-500">
            Unlock Admin Mode and click Add Round to create Round 1.
          </p>
        </div>
      ) : isEditing ? (
        /* ADMIN DATA ENTRY SHEET */
        <div className="space-y-3">
          <div className="sticky top-14 z-20 bg-slate-900 text-white rounded-2xl p-3.5 shadow-md flex items-center justify-between gap-2">
            <div>
              <h2 className="font-bold text-sm sm:text-base">
                Weigh-In Sheet — {selectedMatch.title ?? `Round ${selectedMatch.round_number}`}
              </h2>
              <p className="text-[11px] text-slate-300">
                Enter peg &amp; weight for each angler ({pairs.length} pairs)
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-xs font-semibold hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveEntries()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-400 text-slate-950 text-xs font-bold hover:bg-amber-300 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Save All'}
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {pairs.map((pair, idx) => {
              const r1 = entryRows[`${pair.id}_1`];
              const r2 = entryRows[`${pair.id}_2`];
              if (!r1 || !r2) return null;

              const pairOz =
                (r1.isDnw ? 0 : toTotalOz(Number(r1.lbs || 0), Number(r1.oz || 0))) +
                (r2.isDnw ? 0 : toTotalOz(Number(r2.lbs || 0), Number(r2.oz || 0)));

              return (
                <div
                  key={pair.id}
                  className="bg-white rounded-2xl border border-slate-200 p-3 shadow-sm space-y-2.5"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <div className="text-xs sm:text-sm font-bold text-slate-900">
                      <span className="text-slate-400 mr-1.5">#{idx + 1}</span>
                      {pair.pair_name}
                    </div>
                    <div className="text-xs font-bold text-emerald-700 tabular-nums">
                      {formatWeight(pairOz)}
                    </div>
                  </div>

                  {[
                    { key: `${pair.id}_1`, row: r1 },
                    { key: `${pair.id}_2`, row: r2 },
                  ].map(({ key, row }) => (
                    <div
                      key={key}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-slate-50 rounded-xl p-2"
                    >
                      {/* Angler Name + Sub Toggle */}
                      <div className="sm:col-span-4 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-800 truncate">
                            {row.defaultAnglerName}
                          </span>
                          <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={row.isSubstitute}
                              onChange={(e) =>
                                updateEntryRow(key, { isSubstitute: e.target.checked })
                              }
                            />
                            Sub
                          </label>
                        </div>
                        {row.isSubstitute && (
                          <input
                            type="text"
                            value={row.subName}
                            onChange={(e) => updateEntryRow(key, { subName: e.target.value })}
                            placeholder="Substitute name..."
                            className="w-full px-2 py-1 text-xs bg-white border border-amber-300 rounded-lg"
                          />
                        )}
                      </div>

                      {/* Peg Dropdown */}
                      <div className="sm:col-span-4">
                        <select
                          value={row.pegId}
                          onChange={(e) => updateEntryRow(key, { pegId: e.target.value })}
                          className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        >
                          <option value="">Select peg...</option>
                          {(['Moat (Outer)', 'Moat (Island)', 'Bridge (Outer)', 'Croft'] as const).map(
                            (lake) => {
                              const lakePegs = pegs.filter((p) => p.lake === lake);
                              if (lakePegs.length === 0) return null;
                              return (
                                <optgroup key={lake} label={lake}>
                                  {lakePegs.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.lake} — Peg {p.peg_number}
                                    </option>
                                  ))}
                                </optgroup>
                              );
                            }
                          )}
                        </select>
                      </div>

                      {/* Weight lbs / oz / DNW */}
                      <div className="sm:col-span-4 flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          disabled={row.isDnw}
                          value={row.lbs}
                          onChange={(e) => updateEntryRow(key, { lbs: e.target.value })}
                          placeholder="lb"
                          className="w-16 px-2 py-1.5 text-xs text-center bg-white border border-slate-300 rounded-lg disabled:bg-slate-200"
                        />
                        <input
                          type="number"
                          min={0}
                          max={15}
                          disabled={row.isDnw}
                          value={row.oz}
                          onChange={(e) => updateEntryRow(key, { oz: e.target.value })}
                          placeholder="oz"
                          className="w-14 px-2 py-1.5 text-xs text-center bg-white border border-slate-300 rounded-lg disabled:bg-slate-200"
                        />
                        <label className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 ml-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={row.isDnw}
                            onChange={(e) => updateEntryRow(key, { isDnw: e.target.checked })}
                          />
                          DNW
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* SPECTATOR / READ-ONLY ROUND VIEW */
        <div className="space-y-4">
          {/* Round Header Card */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                {selectedMatch.title ?? `Round ${selectedMatch.round_number}`}
              </h2>
              <p className="text-xs text-slate-500">
                {selectedMatch.match_date} • {results.length} anglers weighed in
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setViewMode('pairs')}
                  className={`px-3 py-1 rounded-lg transition ${
                    viewMode === 'pairs'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  Pairs (Top 4 Paid)
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('sections')}
                  className={`px-3 py-1 rounded-lg transition ${
                    viewMode === 'sections'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  Sections
                </button>
              </div>

              {isAdmin && (
                <button
                  type="button"
                  onClick={openDataEntry}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Enter Weights
                </button>
              )}
            </div>
          </div>

          {viewMode === 'pairs' ? (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              {/* Mobile Card List (Zero Horizontal Scroll) */}
              <div className="sm:hidden divide-y divide-slate-100">
                {pairRoundResults.map((row) => {
                  const isPaidOnDay = row.rank <= 4 && row.totalOz > 0;
                  const a1Name = row.pair.angler_1?.name;
                  const a2Name = row.pair.angler_2?.name;

                  return (
                    <div
                      key={row.pair.id}
                      className={`px-3.5 py-3 space-y-2 ${
                        isPaidOnDay ? 'bg-amber-50/40' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className={`mt-0.5 inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold shrink-0 ${
                              row.rank === 1
                                ? 'bg-amber-400 text-slate-950'
                                : isPaidOnDay
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {row.rank}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap font-bold text-sm text-slate-900 leading-snug">
                              {a1Name && a2Name ? (
                                <>
                                  <span>{a1Name}</span>
                                  {row.a1HadSub && (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                      SUB
                                    </span>
                                  )}
                                  <span>&amp; {a2Name}</span>
                                  {row.a2HadSub && (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                      SUB
                                    </span>
                                  )}
                                </>
                              ) : (
                                <span>{row.pair.pair_name}</span>
                              )}
                              {isPaidOnDay && (
                                <Trophy className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-sm font-extrabold text-slate-950 tabular-nums">
                            {formatWeight(row.totalOz)}
                          </div>
                        </div>
                      </div>

                      {row.results.length > 0 && (
                        <div className="bg-slate-50 rounded-xl p-2 border border-slate-100 divide-y divide-slate-200/60">
                          {row.results.map((r) => (
                            <div
                              key={r.id}
                              className="py-1 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                                <span className="font-medium text-slate-800 truncate">
                                  {r.angler?.name ?? 'Angler'}
                                </span>
                                {r.is_substitute && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                    SUB
                                  </span>
                                )}
                                {r.peg && (
                                  <span className="text-[11px] text-slate-400">
                                    • {r.peg.lake} {r.peg.peg_number}
                                  </span>
                                )}
                              </div>
                              <span className="font-semibold text-slate-700 tabular-nums shrink-0">
                                {formatWeight(r.total_weight_oz, r.is_dnw)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Full Table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 pl-3 pr-2 w-10">Pos</th>
                      <th className="py-2.5 px-2">Pair</th>
                      <th className="py-2.5 px-2">Breakdown</th>
                      <th className="py-2.5 pl-2 pr-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {pairRoundResults.map((row) => {
                      const isPaidOnDay = row.rank <= 4 && row.totalOz > 0;
                      const a1Name = row.pair.angler_1?.name;
                      const a2Name = row.pair.angler_2?.name;

                      return (
                        <tr
                          key={row.pair.id}
                          className={isPaidOnDay ? 'bg-amber-50/40' : 'bg-white'}
                        >
                          <td className="py-2.5 pl-3 pr-2 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold ${
                                row.rank === 1
                                  ? 'bg-amber-400 text-slate-950'
                                  : isPaidOnDay
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'text-slate-500'
                              }`}
                            >
                              {row.rank}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 font-medium text-slate-900 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              {a1Name && a2Name ? (
                                <span className="inline-flex items-center gap-1">
                                  <span>{a1Name}</span>
                                  {row.a1HadSub && (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                      SUB
                                    </span>
                                  )}
                                  <span>&amp; {a2Name}</span>
                                  {row.a2HadSub && (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                      SUB
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span>{row.pair.pair_name}</span>
                              )}
                              {isPaidOnDay && (
                                <Trophy className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-xs text-slate-500 whitespace-nowrap">
                            {row.results.length > 0
                              ? row.results
                                  .map(
                                    (r) =>
                                      `${r.angler?.name ?? 'Angler'}${
                                        r.is_substitute ? ' (SUB)' : ''
                                      }: ${formatWeight(r.total_weight_oz, r.is_dnw)}`
                                  )
                                  .join(' + ')
                              : '—'}
                          </td>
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
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {sectionsGrouped.map((sec) => (
                <div
                  key={sec.sectionName}
                  className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
                >
                  <div className="px-3.5 py-2.5 bg-slate-900 text-white text-xs font-bold flex items-center justify-between">
                    <span>{sec.sectionName}</span>
                    <span className="text-amber-400">
                      {sec.rows.length} pegs
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {sec.rows.map((r) => {
                      const isSecWinner =
                        !r.is_dnw && sec.topOz > 0 && r.total_weight_oz === sec.topOz;
                      return (
                        <div
                          key={r.id}
                          className={`px-3.5 py-2 flex items-center justify-between text-sm ${
                            isSecWinner ? 'bg-amber-50/60' : ''
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-xs font-bold text-slate-500 w-7 shrink-0">
                              {r.peg?.peg_number ?? '-'}
                            </span>
                            <span className="font-medium text-slate-900 truncate">
                              {r.angler?.name ?? 'Unknown'}
                            </span>
                            {r.is_substitute && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 shrink-0">
                                SUB
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0 ml-2">
                            {isSecWinner && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                                <Award className="w-3 h-3" />
                                SEC
                              </span>
                            )}
                            <span className="font-bold text-slate-900 tabular-nums">
                              {formatWeight(r.total_weight_oz, r.is_dnw)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Add Round Modal */}
      {showAddRound && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-xs w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900">Add New Round</h3>
              <button
                type="button"
                onClick={() => setShowAddRound(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddRound} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Round Number
                </label>
                <input
                  type="number"
                  min={1}
                  value={newRoundNumber}
                  onChange={(e) => setNewRoundNumber(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Match Date
                </label>
                <input
                  type="date"
                  value={newRoundDate}
                  onChange={(e) => setNewRoundDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800"
              >
                Create Round
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
