import { supabase } from './supabase';

export const MAX_NAME_LENGTH = 20;

/** The name this player chose, or null if they haven't picked one yet */
export async function getPlayerName(userId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('player_names')
    .select('name')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data?.name ?? null;
}

/** Saves a leaderboard name. Returns a message to show if it can't be used. */
export async function savePlayerName(userId: string, name: string): Promise<string | null> {
  if (name.length < 2) return 'Use at least 2 characters.';
  if (name.length > MAX_NAME_LENGTH) return `Keep it to ${MAX_NAME_LENGTH} characters.`;
  if (name.includes('@')) return "Leave out the @, so your email stays private.";

  const { error } = await supabase
    .from('player_names')
    .upsert({ user_id: userId, name });
  if (!error) return null;
  if (error.code === '23505') return 'Someone already has that name. Try another.';
  if (error.code === '23514') return "That name can't be used. Try another.";
  return "Couldn't save your name. Try again.";
}
