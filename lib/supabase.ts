import { createClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key =
  process.env.SUPABASE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !key) {
  throw new Error(
    "Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_KEY in environment."
  );
}

/**
 * Single shared client. This is a personal, local-only tool with RLS disabled,
 * so the publishable key has full read/write access — no per-request auth needed.
 */
export const supabase = createClient<Database>(url, key, {
  auth: { persistSession: false },
});
