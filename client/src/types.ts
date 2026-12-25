export type UserRole = 'fan' | 'admin';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export type ExtraType = 'WD' | 'NB' | 'B' | 'LB';
export type WicketType = 'bowled' | 'caught' | 'lbw' | 'run_out' | 'stumped';

export interface BallRecord {
  id?: number | string;
  match_id: string;
  seq: number;
  cycle: number;
  innings: number;
  over_number: number;
  ball_in_over: number;
  is_legal: boolean;
  batter: string;
  non_striker: string;
  bowler: string;
  runs_batter: number;
  runs_extras: number;
  extra_type: ExtraType | null;
  is_wicket: boolean;
  wicket_type: WicketType | null;
  player_out: string | null;
  commentary?: string | null;
  created_at?: string;
}

export interface InningsState {
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: number;
  isAllOut: boolean;
  isComplete: boolean;
}

export interface MatchScoreboard {
  matchId: string;
  teamA: string;
  teamB: string;
  status: 'live' | 'completed';
  cycle: number;
  currentInnings: number;
  currentOver: number;
  lastSeq: number;
  oversLimit: number;
  target: number | null;
  innings: InningsState[];
  striker: string;
  nonStriker: string;
  bowler: string;
  freeHit: boolean;
}

export interface MatchApiItem {
  id: string;
  team_a: string;
  team_b: string;
  status: 'live' | 'completed';
  cycle: number;
  current_innings: number;
  current_over: number;
  last_seq: number;
  overs_limit: number;
  scoreboard: MatchScoreboard;
}

export interface LeaderboardEntry {
  user_id: string;
  name: string;
  points: number;
  scored_predictions: number;
  total_predictions: number;
}

export interface ChatMessage {
  id: string;
  match_id: string;
  user_id: string;
  user_name: string;
  text: string;
  created_at: string;
}

export interface InningsSummary {
  innings: number;
  highlights: string[];
}

export type WsConnectionStatus =
  | 'connecting'
  | 'live'
  | 'reconnecting'
  | 'offline';
