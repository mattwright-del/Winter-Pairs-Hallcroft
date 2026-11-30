export interface Season {
  id: string;
  name: string;
  is_active: boolean;
  created_at: string;
}

export interface Angler {
  id: string;
  name: string;
  is_guest: boolean;
  created_at: string;
}

export interface Peg {
  id: string;
  lake: string;
  zone: string;
  peg_number: string;
  sort_order: number;
}

export interface Pair {
  id: string;
  season_id: string;
  pair_name: string;
  angler_1_id: string;
  angler_2_id: string;
  created_at: string;
  angler_1?: Angler;
  angler_2?: Angler;
}

export interface Match {
  id: string;
  season_id: string;
  round_number: number;
  match_date: string;
  title: string | null;
  is_completed: boolean;
  created_at: string;
}

export interface MatchResult {
  id: string;
  match_id: string;
  pair_id: string | null;
  angler_id: string;
  peg_id: string | null;
  is_substitute: boolean;
  section_name: string | null;
  weight_lbs: number;
  weight_oz: number;
  total_weight_oz: number;
  is_dnw: boolean;
  created_at: string;
  angler?: Angler;
  pair?: Pair;
  peg?: Peg;
  match?: Match;
}

export type SeasonFilter = string | 'ALL';
