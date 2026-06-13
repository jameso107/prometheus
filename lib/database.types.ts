export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      elo_history: {
        Row: {
          created_at: string
          elo_after: number
          elo_before: number
          id: number
          match_id: number | null
          reason: string | null
          team_id: number
        }
        Insert: {
          created_at?: string
          elo_after: number
          elo_before: number
          id?: never
          match_id?: number | null
          reason?: string | null
          team_id: number
        }
        Update: {
          created_at?: string
          elo_after?: number
          elo_before?: number
          id?: never
          match_id?: number | null
          reason?: string | null
          team_id?: number
        }
        Relationships: []
      }
      matches: {
        Row: {
          away_possession: number | null
          away_score: number | null
          away_score_ht: number | null
          away_team_id: number | null
          created_at: string
          fd_id: number | null
          group_name: string | null
          home_possession: number | null
          home_score: number | null
          home_score_ht: number | null
          home_team_id: number | null
          id: number
          match_date: string | null
          matchday: number | null
          raw: Json | null
          stage: string | null
          status: string
          updated_at: string
          utc_date: string
          venue: string | null
          winner: string | null
        }
        Insert: {
          away_possession?: number | null
          away_score?: number | null
          away_score_ht?: number | null
          away_team_id?: number | null
          created_at?: string
          fd_id?: number | null
          group_name?: string | null
          home_possession?: number | null
          home_score?: number | null
          home_score_ht?: number | null
          home_team_id?: number | null
          id?: never
          match_date?: string | null
          matchday?: number | null
          raw?: Json | null
          stage?: string | null
          status?: string
          updated_at?: string
          utc_date: string
          venue?: string | null
          winner?: string | null
        }
        Update: {
          away_possession?: number | null
          away_score?: number | null
          away_score_ht?: number | null
          away_team_id?: number | null
          created_at?: string
          fd_id?: number | null
          group_name?: string | null
          home_possession?: number | null
          home_score?: number | null
          home_score_ht?: number | null
          home_team_id?: number | null
          id?: never
          match_date?: string | null
          matchday?: number | null
          raw?: Json | null
          stage?: string | null
          status?: string
          updated_at?: string
          utc_date?: string
          venue?: string | null
          winner?: string | null
        }
        Relationships: []
      }
      news_items: {
        Row: {
          fetched_at: string
          id: number
          published_at: string | null
          snippet: string | null
          source: string | null
          team_id: number | null
          title: string
          url: string
        }
        Insert: {
          fetched_at?: string
          id?: never
          published_at?: string | null
          snippet?: string | null
          source?: string | null
          team_id?: number | null
          title: string
          url: string
        }
        Update: {
          fetched_at?: string
          id?: never
          published_at?: string | null
          snippet?: string | null
          source?: string | null
          team_id?: number | null
          title?: string
          url?: string
        }
        Relationships: []
      }
      prediction_accuracy: {
        Row: {
          brier_score: number | null
          created_at: string
          exact_score: boolean | null
          id: number
          match_id: number
          outcome_correct: boolean | null
          possession_abs_error: number | null
          prediction_id: number
          score_abs_error: number | null
        }
        Insert: {
          brier_score?: number | null
          created_at?: string
          exact_score?: boolean | null
          id?: never
          match_id: number
          outcome_correct?: boolean | null
          possession_abs_error?: number | null
          prediction_id: number
          score_abs_error?: number | null
        }
        Update: {
          brier_score?: number | null
          created_at?: string
          exact_score?: boolean | null
          id?: never
          match_id?: number
          outcome_correct?: boolean | null
          possession_abs_error?: number | null
          prediction_id?: number
          score_abs_error?: number | null
        }
        Relationships: []
      }
      predictions: {
        Row: {
          analysis_md: string | null
          away_win_prob: number | null
          confidence: number | null
          created_at: string
          draw_prob: number | null
          expected_goals_away: number | null
          expected_goals_home: number | null
          home_win_prob: number | null
          id: number
          is_latest: boolean
          match_id: number
          model_version: string
          news_summary: string | null
          pred_away_possession: number | null
          pred_away_score: number | null
          pred_away_score_mode: number | null
          pred_home_possession: number | null
          pred_home_score: number | null
          pred_home_score_mode: number | null
          scoreline_probs: Json | null
          used_llm: boolean
        }
        Insert: {
          analysis_md?: string | null
          away_win_prob?: number | null
          confidence?: number | null
          created_at?: string
          draw_prob?: number | null
          expected_goals_away?: number | null
          expected_goals_home?: number | null
          home_win_prob?: number | null
          id?: never
          is_latest?: boolean
          match_id: number
          model_version?: string
          news_summary?: string | null
          pred_away_possession?: number | null
          pred_away_score?: number | null
          pred_away_score_mode?: number | null
          pred_home_possession?: number | null
          pred_home_score?: number | null
          pred_home_score_mode?: number | null
          scoreline_probs?: Json | null
          used_llm?: boolean
        }
        Update: {
          analysis_md?: string | null
          away_win_prob?: number | null
          confidence?: number | null
          created_at?: string
          draw_prob?: number | null
          expected_goals_away?: number | null
          expected_goals_home?: number | null
          home_win_prob?: number | null
          id?: never
          is_latest?: boolean
          match_id?: number
          model_version?: string
          news_summary?: string | null
          pred_away_possession?: number | null
          pred_away_score?: number | null
          pred_away_score_mode?: number | null
          pred_home_possession?: number | null
          pred_home_score?: number | null
          pred_home_score_mode?: number | null
          scoreline_probs?: Json | null
          used_llm?: boolean
        }
        Relationships: []
      }
      sync_log: {
        Row: {
          created_at: string
          detail: string | null
          id: number
          kind: string
          ok: boolean
        }
        Insert: {
          created_at?: string
          detail?: string | null
          id?: never
          kind: string
          ok?: boolean
        }
        Update: {
          created_at?: string
          detail?: string | null
          id?: never
          kind?: string
          ok?: boolean
        }
        Relationships: []
      }
      teams: {
        Row: {
          created_at: string
          crest: string | null
          elo: number
          fd_id: number | null
          group_name: string | null
          id: number
          name: string
          short_name: string | null
          tla: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          crest?: string | null
          elo?: number
          fd_id?: number | null
          group_name?: string | null
          id?: never
          name: string
          short_name?: string | null
          tla?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          crest?: string | null
          elo?: number
          fd_id?: number | null
          group_name?: string | null
          id?: never
          name?: string
          short_name?: string | null
          tla?: string | null
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: { [_ in never]: never }
    Functions: { [_ in never]: never }
    Enums: { [_ in never]: never }
    CompositeTypes: { [_ in never]: never }
  }
}

type PublicSchema = Database["public"]
export type Tables<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Row"]
export type TablesInsert<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Insert"]
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Update"]
