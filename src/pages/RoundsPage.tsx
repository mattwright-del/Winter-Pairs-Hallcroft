import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Calendar,
  Trophy,
  Award,
  Edit3,
  FileText,
  Plus,
  Save,
  Trash2,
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

type PegSectionMap = Record<string, string>;
type EntryRowMap = Record<string, EntryRowState>;

interface FeedbackMessage {
  type: 'success' | 'error';
  text: string;
}

interface ParsedPasteEntry {
  lineNumber: number;
  slotKey: string;
  matchedRegularName: string;
  inputRegularName: string;
  isFuzzyMatch: boolean;
  isSubstitute: boolean;
  subName: string;
  pegId: string;
  pegLabel: string;
  sectionName: string;
  lbs: string;
  oz: string;
  isDnw: boolean;
}

interface PasteParseResult {
  entries: ParsedPasteEntry[];
  errors: string[];
  warnings: string[];
  totalOz: number;
  subCount: number;
  dnwCount: number;
}

const NICKNAME_GROUPS: string[][] = [
  ['dave', 'david'],
  ['dan', 'danny', 'daniel'],
  ['rich', 'richard', 'rick', 'ricky', 'richie'],
  ['steve', 'stephen', 'steven'],
  ['andy', 'andrew', 'drew'],
  ['rob', 'robert', 'bob', 'bobby', 'robbie'],
  ['chris', 'christopher'],
  ['matt', 'matty', 'matthew'],
  ['pete', 'peter'],
  ['mike', 'mick', 'micky', 'michael'],
  ['kev', 'kevin'],
  ['gaz', 'gary', 'garry'],
  ['baz', 'barry', 'barrie'],
  ['jim', 'jimmy', 'james', 'jamie'],
  ['tom', 'tommy', 'thomas'],
  ['bill', 'billy', 'will', 'william'],
  ['tony', 'anthony', 'ant'],
  ['joe', 'joey', 'joseph'],
  ['jon', 'john', 'johnny', 'jonny', 'jonathan'],
  ['al', 'alan', 'allan', 'alex', 'alexander'],
  ['phil', 'philip', 'phillip'],
  ['stu', 'stuart', 'stewart'],
  ['nick', 'nicky', 'nicholas'],
  ['ben', 'benny', 'benjamin'],
  ['sam', 'sammy', 'samuel'],
  ['ed', 'eddie', 'edward', 'ted'],
  ['terry', 'terence', 'tel'],
  ['mart', 'marty', 'martin', 'martyn'],
  ['len', 'lenny', 'leonard'],
  ['ken', 'kenny', 'kenneth'],
  ['ron', 'ronnie', 'ronald'],
  ['ray', 'raymond'],
  ['des', 'desmond'],
  ['les', 'leslie'],
  ['mal', 'malc', 'malcolm'],
  ['neil', 'neal'],
  ['shaun', 'sean', 'shane'],
  ['carl', 'karl'],
  ['marc', 'mark'],
  ['ian', 'iain'],
  ['tim', 'timmy', 'timothy'],
  ['greg', 'gregory'],
  ['jeff', 'geoff', 'jeffrey', 'geoffrey'],
  ['pat', 'patrick', 'paddy'],
  ['josh', 'joshua'],
  ['zac', 'zach', 'zachary', 'zak'],
];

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

function normalizeText(str: string): string {
  return str
    .toLowerCase()
    .replace(/['’`.-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePegNumber(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/^peg\s*/i, '')
    .replace(/^#/, '')
    .trim();
  const num = Number(cleaned);
  return Number.isInteger(num) && cleaned !== '' ? String(num) : cleaned;
}

function areFirstNamesEquivalent(a: string, b: string): boolean {
  if (a === b) return true;
  if ((a.length >= 3 && b.startsWith(a)) || (b.length >= 3 && a.startsWith(b))) {
    return true;
  }
  return NICKNAME_GROUPS.some((grp) => grp.includes(a) && grp.includes(b));
}

function editDistance(a: string, b: string): number {
  const dp: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array(b.length + 1).fill(0) as number[]
  );
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[a.length][b.length];
}

function parseAnglerSpec(raw: string): {
  regularName: string;
  isSubstitute: boolean;
  subName: string;
} {
  const trimmed = raw.trim();

  // Pattern 1: "Regular Name -> Sub Name" or "Regular Name => Sub Name"
  const arrowMatch = trimmed.match(/^(.+?)\s*(?:->|=>)\s*(.+)$/);
  if (arrowMatch) {
    return {
      regularName: arrowMatch[1].trim(),
      isSubstitute: true,
      subName: arrowMatch[2].trim(),
    };
  }

  // Pattern 2: "Sub Name (sub for Regular Name)" or "Sub Name (for Regular Name)"
  const parenMatch = trimmed.match(
    /^(.+?)\s*[\(\[]\s*(?:sub(?:bed)?\s+for|stand[\s-]*in\s+for|for)\s+(.+?)\s*[\)\]]$/i
  );
  if (parenMatch) {
    return {
      regularName: parenMatch[2].trim(),
      isSubstitute: true,
      subName: parenMatch[1].trim(),
    };
  }

  // Pattern 3: "SUB: Sub Name for Regular Name" or "Sub Name sub for Regular Name"
  const inlineSubMatch = trimmed.match(
    /^(?:sub\s*:\s*)?(.+?)\s+(?:sub(?:bed)?\s+for|stand[\s-]*in\s+for)\s+(.+)$/i
  );
  if (inlineSubMatch) {
    return {
      regularName: inlineSubMatch[2].trim(),
      isSubstitute: true,
      subName: inlineSubMatch[1].trim(),
    };
  }

  return {
    regularName: trimmed,
    isSubstitute: false,
    subName: '',
  };
}

function parseWeightSpec(
  raw: string
): { lbs: string; oz: string; isDnw: boolean } | { error: string } {
  const s = raw.trim().toLowerCase();
  if (!s) return { error: 'Missing weight' };

  if (
    s === 'dnw' ||
    s === 'd.n.w' ||
    s === 'd.n.w.' ||
    s === 'did not weigh' ||
    s === 'blank' ||
    s === 'nw' ||
    s === 'n/w' ||
    s === '-'
  ) {
    return { lbs: '0', oz: '0', isDnw: true };
  }

  // Explicit lb / oz labels: "17lb 09oz", "17lb", "9oz"
  const hasLbOzWords = /lb|oz/.test(s);
  if (hasLbOzWords) {
    const lbMatch = s.match(/(\d+)\s*lbs?/);
    const ozMatch = s.match(/(\d+)\s*ozs?/);
    if (!lbMatch && !ozMatch) {
      return { error: `Unrecognised weight "${raw}"` };
    }
    const lbs = lbMatch ? parseInt(lbMatch[1], 10) : 0;
    const oz = ozMatch ? parseInt(ozMatch[1], 10) : 0;
    if (oz > 15) return { error: `Ounces > 15 in "${raw}"` };
    if (lbs === 0 && oz === 0) return { lbs: '0', oz: '0', isDnw: true };
    return { lbs: String(lbs), oz: String(oz), isDnw: false };
  }

  // Separated pair: "17-09", "17.09", "17 09", "17/09"
  const pairMatch = s.match(/^(\d+)\s*[-./:\s]\s*(\d+)$/);
  if (pairMatch) {
    const lbs = parseInt(pairMatch[1], 10);
    const oz = parseInt(pairMatch[2], 10);
    if (oz > 15) return { error: `Ounces > 15 in "${raw}"` };
    if (lbs === 0 && oz === 0) return { lbs: '0', oz: '0', isDnw: true };
    return { lbs: String(lbs), oz: String(oz), isDnw: false };
  }

  // Single integer pounds: "17" or "0"
  const intMatch = s.match(/^(\d+)$/);
  if (intMatch) {
    const lbs = parseInt(intMatch[1], 10);
    if (lbs === 0) return { lbs: '0', oz: '0', isDnw: true };
    return { lbs: String(lbs), oz: '0', isDnw: false };
  }

  return { error: `Unrecognised weight "${raw}"` };
}

export function RoundsPage({ seasons, selectedSeason }: RoundsPageProps) {
  const { isAdmin } = useAdmin();

  const [matches, setMatches] = useState<Match[]>([]);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [pegs, setPegs] = useState<Peg[]>([]);
  const [results, setResults] = useState<MatchResult[]>([]);
  const [seasonPegSections, setSeasonPegSections] = useState<PegSectionMap>({});
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'pairs' | 'sections'>('pairs');
  const [loading, setLoading] = useState(true);

  // Add Round modal
  const [showAddRound, setShowAddRound] = useState(false);
  const [newRoundNumber, setNewRoundNumber] = useState('2');
  const [newRoundDate, setNewRoundDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Data Entry & Bulk Paste mode
  const [isEditing, setIsEditing] = useState(false);
  const [entryRows, setEntryRows] = useState<EntryRowMap>({});
  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null);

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

    // Learn peg -> section_name mappings already used in this season (e.g. Round 1)
    if (typedMatches.length > 0) {
      const mIds = typedMatches.map((m) => m.id);
      const { data: secRows } = await supabase
        .from('match_results')
        .select('peg_id, section_name')
        .in('match_id', mIds);

      const secMap: PegSectionMap = {};
      for (const row of (secRows ?? []) as {
        peg_id: string | null;
        section_name: string | null;
      }[]) {
        if (row.peg_id && row.section_name) {
          secMap[row.peg_id] = row.section_name;
        }
      }
      setSeasonPegSections(secMap);

      const nextNum = Math.max(...typedMatches.map((m) => m.round_number)) + 1;
      setNewRoundNumber(String(nextNum));
      setSelectedMatchId((prev) =>
        prev && typedMatches.some((m) => m.id === prev) ? prev : typedMatches[0].id
      );
    } else {
      setSeasonPegSections({});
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
    setShowBulkPaste(false);
    setFeedback(null);
    void loadMatchResults(selectedMatchId);
  }, [selectedMatchId, loadMatchResults]);

  const selectedMatch = matches.find((m) => m.id === selectedMatchId) ?? null;

  const pegMap = useMemo(() => {
    const lookup = new Map<string, Peg>();
    for (const p of pegs) lookup.set(p.id, p);
    return lookup;
  }, [pegs]);

  const resolveSectionForPeg = useCallback(
    (peg: Peg | undefined): string => {
      if (!peg) return '';
      return seasonPegSections[peg.id] ?? defaultSectionForPeg(peg);
    },
    [seasonPegSections]
  );

  // Pair standings for the selected round
  const pairRoundResults = useMemo(() => {
    const rows = pairs.map((pair) => {
      const pairRes = results.filter((r) => r.pair_id === pair.id);
      const totalOz = pairRes.reduce((sum, r) => sum + (r.is_dnw ? 0 : r.total_weight_oz), 0);
      const hasSub = pairRes.some((r) => r.is_substitute);
      const a1HadSub = hasSub && !pairRes.some((r) => r.angler_id === pair.angler_1_id);
      const a2HadSub = hasSub && !pairRes.some((r) => r.angler_id === pair.angler_2_id);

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
        const topOz = Math.max(0, ...sorted.map((r) => (r.is_dnw ? 0 : r.total_weight_oz)));
        return { sectionName, rows: sorted, topOz };
      })
      .sort((a, b) => a.sectionName.localeCompare(b.sectionName));
  }, [results]);

  function openDataEntry(openPasteImmediately = false) {
    const draft: EntryRowMap = {};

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
        const existingPeg = r?.peg_id ? pegMap.get(r.peg_id) : undefined;
        draft[slot.slotKey] = {
          existingResultId: r?.id ?? null,
          pairId: pair.id,
          defaultAnglerId: slot.defaultId,
          defaultAnglerName: slot.defaultAngler?.name ?? 'Angler',
          isSubstitute: isSub,
          subName: isSub ? (r?.angler?.name ?? '') : '',
          pegId: r?.peg_id ?? '',
          sectionName: r?.section_name ?? (existingPeg ? resolveSectionForPeg(existingPeg) : ''),
          lbs: r ? String(r.weight_lbs) : '',
          oz: r ? String(r.weight_oz) : '',
          isDnw: r?.is_dnw ?? false,
        };
      }
    }

    setEntryRows(draft);
    setFeedback(null);
    setIsEditing(true);
    if (openPasteImmediately) {
      setShowBulkPaste(true);
    }
  }

  function updateEntryRow(slotKey: string, patch: Partial<EntryRowState>) {
    setEntryRows((prev) => {
      const current = prev[slotKey];
      if (!current) return prev;
      const next = { ...current, ...patch };
      if (patch.pegId !== undefined && patch.sectionName === undefined) {
        const peg = pegMap.get(patch.pegId);
        next.sectionName = resolveSectionForPeg(peg);
      }
      return { ...prev, [slotKey]: next };
    });
  }

  function clearAllEntryRows() {
    setEntryRows((prev) => {
      const cleared: EntryRowMap = {};
      for (const [k, row] of Object.entries(prev)) {
        cleared[k] = {
          ...row,
          isSubstitute: false,
          subName: '',
          pegId: '',
          sectionName: '',
          lbs: '',
          oz: '',
          isDnw: false,
        };
      }
      return cleared;
    });
  }

  // Match an angler name against all 58 slots (exact -> nickname -> unique surname/typo)
  const matchAnglerSlot = useCallback(
    (
      rawName: string
    ): { slotKey: string; regularName: string; isFuzzy: boolean } | null => {
      const slots = Object.entries(entryRows).map(([slotKey, row]) => ({
        slotKey,
        name: row.defaultAnglerName,
        norm: normalizeText(row.defaultAnglerName),
      }));

      const targetNorm = normalizeText(rawName);
      if (!targetNorm) return null;

      // 1. Exact normalized match
      const exact = slots.find((s) => s.norm === targetNorm);
      if (exact) {
        return { slotKey: exact.slotKey, regularName: exact.name, isFuzzy: false };
      }

      const targetParts = targetNorm.split(' ');
      const targetFirst = targetParts[0] ?? '';
      const targetLast = targetParts.slice(1).join(' ');

      // 2. Nickname + surname match (e.g. Rich Wilson -> Richard Wilson)
      if (targetLast) {
        const nickMatches = slots.filter((s) => {
          const sp = s.norm.split(' ');
          const sFirst = sp[0] ?? '';
          const sLast = sp.slice(1).join(' ');
          const lastClose =
            sLast === targetLast ||
            (sLast.length >= 4 && targetLast.length >= 4 && editDistance(sLast, targetLast) <= 1);
          return lastClose && areFirstNamesEquivalent(targetFirst, sFirst);
        });
        if (nickMatches.length === 1) {
          return {
            slotKey: nickMatches[0].slotKey,
            regularName: nickMatches[0].name,
            isFuzzy: true,
          };
        }

        // 3. Same first initial + exact surname if unique
        const initialMatches = slots.filter((s) => {
          const sp = s.norm.split(' ');
          const sFirst = sp[0] ?? '';
          const sLast = sp.slice(1).join(' ');
          return sLast === targetLast && sFirst[0] === targetFirst[0];
        });
        if (initialMatches.length === 1) {
          return {
            slotKey: initialMatches[0].slotKey,
            regularName: initialMatches[0].name,
            isFuzzy: true,
          };
        }
      }

      // 4. Small typo tolerance (<= 2 edits on full name) if unique
      const typoMatches = slots.filter(
        (s) => targetNorm.length >= 6 && editDistance(s.norm, targetNorm) <= 2
      );
      if (typoMatches.length === 1) {
        return {
          slotKey: typoMatches[0].slotKey,
          regularName: typoMatches[0].name,
          isFuzzy: true,
        };
      }

      return null;
    },
    [entryRows]
  );

  // Match lake + peg number against `pegs`
  const matchPeg = useCallback(
    (rawLake: string, rawPeg: string): Peg | null => {
      const lakeNorm = rawLake.toLowerCase().trim();
      const pegNumNorm = normalizePegNumber(rawPeg);
      if (!pegNumNorm) return null;

      const matchingNum = pegs.filter((p) => normalizePegNumber(p.peg_number) === pegNumNorm);
      if (matchingNum.length === 0) return null;

      if (lakeNorm.includes('croft') || lakeNorm === 'cr') {
        return matchingNum.find((p) => p.lake === 'Croft') ?? null;
      }
      if (lakeNorm.includes('bridge') || lakeNorm === 'bo' || lakeNorm === 'br') {
        return matchingNum.find((p) => p.lake.toLowerCase().includes('bridge')) ?? null;
      }
      if (lakeNorm.includes('island') || lakeNorm === 'mi') {
        return matchingNum.find((p) => p.lake === 'Moat (Island)') ?? null;
      }
      if (lakeNorm.includes('moat') || lakeNorm === 'mo') {
        if (lakeNorm.includes('outer') || lakeNorm === 'mo') {
          return matchingNum.find((p) => p.lake === 'Moat (Outer)') ?? null;
        }
        const moatCandidates = matchingNum.filter((p) =>
          p.lake.toLowerCase().includes('moat')
        );
        if (moatCandidates.length === 1) return moatCandidates[0];
        return (
          moatCandidates.find((p) => Boolean(seasonPegSections[p.id])) ??
          moatCandidates.find((p) => p.lake === 'Moat (Outer)') ??
          moatCandidates[0] ??
          null
        );
      }

      return null;
    },
    [pegs, seasonPegSections]
  );

  // Live Bulk Paste Parser & Validator
  const bulkPreview = useMemo<PasteParseResult>(() => {
    const entries: ParsedPasteEntry[] = [];
    const errors: string[] = [];
    const warnings: string[] = [];
    const seenSlots = new Map<string, number>();

    if (!bulkText.trim()) {
      return { entries, errors, warnings, totalOz: 0, subCount: 0, dnwCount: 0 };
    }

    const lines = bulkText.split(/\r?\n/);
    lines.forEach((rawLine, idx) => {
      const lineNumber = idx + 1;
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) return;

      const cols = (trimmed.includes('|') ? trimmed.split('|') : trimmed.split('\t')).map((c) =>
        c.trim()
      );

      // Skip header lines like "Angler | Lake | Peg | Weight"
      if (
        idx === 0 &&
        cols[0]?.toLowerCase().includes('angler') &&
        cols.some((c) => c.toLowerCase().includes('weight'))
      ) {
        return;
      }

      let anglerCol = '';
      let lakeCol = '';
      let pegCol = '';
      let weightCol = '';
      let sectionCol = '';

      if (cols.length >= 4) {
        [anglerCol, lakeCol, pegCol, weightCol] = cols;
        sectionCol = cols[4] ?? '';
      } else if (cols.length === 3) {
        // Support 3-column shorthand: "Angler | Bridge 26 | 14lb 6oz"
        anglerCol = cols[0];
        weightCol = cols[2];
        const lpMatch = cols[1].match(/^(.+?)\s+(?:peg\s*)?#?(\d+[a-z]?)$/i);
        if (lpMatch) {
          lakeCol = lpMatch[1];
          pegCol = lpMatch[2];
        } else {
          errors.push(`Line ${lineNumber}: Could not split lake & peg from "${cols[1]}"`);
          return;
        }
      } else {
        errors.push(
          `Line ${lineNumber}: Expected "Angler | Lake | Peg | Weight" — got "${trimmed}"`
        );
        return;
      }

      const anglerSpec = parseAnglerSpec(anglerCol);
      const slotMatch = matchAnglerSlot(anglerSpec.regularName);
      if (!slotMatch) {
        errors.push(`Line ${lineNumber}: Angler "${anglerSpec.regularName}" not found in pairs`);
        return;
      }

      const peg = matchPeg(lakeCol, pegCol);
      if (!peg) {
        errors.push(`Line ${lineNumber}: Peg "${lakeCol} ${pegCol}" not found in database`);
        return;
      }

      const weightParsed = parseWeightSpec(weightCol);
      if ('error' in weightParsed) {
        errors.push(`Line ${lineNumber} (${slotMatch.regularName}): ${weightParsed.error}`);
        return;
      }

      if (slotMatch.isFuzzy) {
        warnings.push(
          `Line ${lineNumber}: Matched "${anglerSpec.regularName}" → ${slotMatch.regularName}`
        );
      }

      const prevLine = seenSlots.get(slotMatch.slotKey);
      if (prevLine !== undefined) {
        warnings.push(
          `Line ${lineNumber}: Duplicate entry for ${slotMatch.regularName} (overwriting line ${prevLine})`
        );
      }
      seenSlots.set(slotMatch.slotKey, lineNumber);

      entries.push({
        lineNumber,
        slotKey: slotMatch.slotKey,
        matchedRegularName: slotMatch.regularName,
        inputRegularName: anglerSpec.regularName,
        isFuzzyMatch: slotMatch.isFuzzy,
        isSubstitute: anglerSpec.isSubstitute,
        subName: anglerSpec.subName,
        pegId: peg.id,
        pegLabel: `${peg.lake} — Peg ${peg.peg_number}`,
        sectionName: sectionCol || resolveSectionForPeg(peg),
        lbs: weightParsed.lbs,
        oz: weightParsed.oz,
        isDnw: weightParsed.isDnw,
      });
    });

    // Deduplicate by slotKey (keeping latest line if duplicated)
    const finalBySlot = new Map<string, ParsedPasteEntry>();
    for (const entry of entries) {
      finalBySlot.set(entry.slotKey, entry);
    }
    const deduped = Array.from(finalBySlot.values());

    const totalOz = deduped.reduce(
      (sum, e) => sum + (e.isDnw ? 0 : toTotalOz(Number(e.lbs || 0), Number(e.oz || 0))),
      0
    );
    const subCount = deduped.filter((e) => e.isSubstitute).length;
    const dnwCount = deduped.filter((e) => e.isDnw).length;

    return {
      entries: deduped,
      errors,
      warnings,
      totalOz,
      subCount,
      dnwCount,
    };
  }, [bulkText, matchAnglerSlot, matchPeg, resolveSectionForPeg]);

  function applyBulkPaste() {
    if (bulkPreview.entries.length === 0) return;

    setEntryRows((prev) => {
      const next: EntryRowMap = { ...prev };
      for (const item of bulkPreview.entries) {
        const current = next[item.slotKey];
        if (!current) continue;
        next[item.slotKey] = {
          ...current,
          isSubstitute: item.isSubstitute,
          subName: item.isSubstitute ? item.subName : '',
          pegId: item.pegId,
          sectionName: item.sectionName,
          lbs: item.lbs,
          oz: item.oz,
          isDnw: item.isDnw,
        };
      }
      return next;
    });

    setShowBulkPaste(false);
    setFeedback({
      type: 'success',
      text: `Pre-filled ${bulkPreview.entries.length} anglers (${formatWeight(
        bulkPreview.totalOz
      )} total). Check pair totals below, then click Save All.`,
    });
  }

  // Track filled vs missing anglers in the active Weigh-In Sheet
  const sheetAudit = useMemo(() => {
    const rows = Object.values(entryRows);
    const totalSlots = rows.length;
    const missingNames: string[] = [];
    let filledCount = 0;
    let totalOz = 0;

    for (const r of rows) {
      const hasWeight = r.lbs.trim() !== '' || r.oz.trim() !== '';
      const isFilled = r.pegId !== '' && (hasWeight || r.isDnw);
      if (isFilled) {
        filledCount++;
        totalOz += r.isDnw ? 0 : toTotalOz(Number(r.lbs || 0), Number(r.oz || 0));
      } else {
        missingNames.push(r.defaultAnglerName);
      }
    }

    return { totalSlots, filledCount, missingNames, totalOz };
  }, [entryRows]);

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

    await loadSeasonData();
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
          <div className="sticky top-14 z-20 bg-slate-900 text-white rounded-2xl p-3.5 shadow-md space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-sm sm:text-base">
                  Weigh-In Sheet — {selectedMatch.title ?? `Round ${selectedMatch.round_number}`}
                </h2>
                <p className="text-[11px] text-slate-300">
                  Filled:{' '}
                  <strong className="text-white">
                    {sheetAudit.filledCount} / {sheetAudit.totalSlots}
                  </strong>{' '}
                  anglers • Total:{' '}
                  <strong className="text-amber-300">{formatWeight(sheetAudit.totalOz)}</strong>
                </p>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowBulkPaste(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-500 text-white text-xs font-bold hover:bg-indigo-400 transition"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Bulk Paste
                </button>
                <button
                  type="button"
                  onClick={clearAllEntryRows}
                  title="Clear all rows on this sheet"
                  className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-rose-300 hover:bg-slate-700 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-xs font-semibold hover:bg-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveEntries()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 text-slate-950 text-xs font-bold hover:bg-amber-300 disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Saving...' : 'Save All'}
                </button>
              </div>
            </div>

            {sheetAudit.filledCount > 0 && sheetAudit.missingNames.length > 0 && (
              <div className="text-[11px] bg-slate-800/90 border border-slate-700 rounded-xl px-2.5 py-1.5 text-amber-200">
                <strong className="text-amber-300">
                  Missing ({sheetAudit.missingNames.length}):
                </strong>{' '}
                {sheetAudit.missingNames.slice(0, 10).join(', ')}
                {sheetAudit.missingNames.length > 10
                  ? ` +${sheetAudit.missingNames.length - 10} more`
                  : ''}
              </div>
            )}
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

                      {/* Peg Dropdown + Editable Section Pill */}
                      <div className="sm:col-span-4 space-y-1">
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
                        {row.pegId && (
                          <input
                            type="text"
                            value={row.sectionName}
                            onChange={(e) => updateEntryRow(key, { sectionName: e.target.value })}
                            placeholder="Section name..."
                            className="w-full px-2 py-0.5 text-[10.5px] text-slate-600 bg-white/80 border border-slate-200 rounded-md"
                          />
                        )}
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

            <div className="flex items-center gap-2 flex-wrap">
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
                <>
                  <button
                    type="button"
                    onClick={() => openDataEntry(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-500"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Bulk Paste
                  </button>
                  <button
                    type="button"
                    onClick={() => openDataEntry(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Enter Weights
                  </button>
                </>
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
                                    - {r.peg.lake} {r.peg.peg_number}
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
                    <span className="text-amber-400">{sec.rows.length} pegs</span>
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

      {/* Bulk Paste Pre-Fill Modal */}
      {showBulkPaste && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowBulkPaste(false)}
        >
          <div
            className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl h-[88vh] sm:h-auto sm:max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-slate-900 text-white flex items-start justify-between gap-3 shrink-0">
              <div>
                <h3 className="text-base sm:text-lg font-bold">
                  Bulk Paste — {selectedMatch?.title ?? 'Round'}
                </h3>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  One angler per line: <code>Angler | Lake | Peg | Weight</code> (use{' '}
                  <code>Regular -&gt; Sub Name</code> for stand-ins)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkPaste(false)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 p-4 overflow-y-auto space-y-3">
              <textarea
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                rows={10}
                placeholder={`Dan Taylor | Moat (Outer) | 24 | 17lb 09oz\nKeith Clifton -> Jake Dye | Bridge (Outer) | 26 | 10lb 14oz\nAndy Oldham | Croft | 6 | DNW`}
                className="w-full p-3 text-xs font-mono bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900"
              />

              {bulkText.trim().length > 0 && (
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between flex-wrap gap-2 bg-slate-100 border border-slate-200 rounded-xl px-3 py-2">
                    <span className="font-bold text-slate-900">
                      Matched: {bulkPreview.entries.length} anglers
                      {bulkPreview.subCount > 0 ? ` • ${bulkPreview.subCount} subs` : ''}
                      {bulkPreview.dnwCount > 0 ? ` • ${bulkPreview.dnwCount} DNW` : ''}
                    </span>
                    <span className="font-bold text-emerald-700 tabular-nums">
                      Total: {formatWeight(bulkPreview.totalOz)}
                    </span>
                  </div>

                  {bulkPreview.errors.length > 0 && (
                    <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-3 space-y-1">
                      <div className="font-bold">
                        Unmatched / Errors ({bulkPreview.errors.length}):
                      </div>
                      <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                        {bulkPreview.errors.map((err, i) => (
                          <li key={i}>{err}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {bulkPreview.warnings.length > 0 && (
                    <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3 space-y-1">
                      <div className="font-bold">
                        Auto-Matched Notes ({bulkPreview.warnings.length}):
                      </div>
                      <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                        {bulkPreview.warnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setBulkText('')}
                className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200/70"
              >
                Clear Text
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowBulkPaste(false)}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={bulkPreview.entries.length === 0}
                  onClick={applyBulkPaste}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40"
                >
                  Apply {bulkPreview.entries.length} Rows to Sheet
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Round Modal */}
      {showAddRound && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
        >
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
