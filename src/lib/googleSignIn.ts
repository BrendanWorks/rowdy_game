import { supabase } from './supabase';

// Going to Google from our own address, not through Supabase, makes Google show
// rowdy.games to players. Google sends an ID token back in the URL's hash, and
// Supabase checks it and signs the player in.

// Public by design: it's in the address of every Google sign-in page
const GOOGLE_CLIENT_ID = '685700263163-o93o4n2pl469u5rgce6fqvr2umoakgcq.apps.googleusercontent.com';
const STORAGE_KEY = 'rowdy_google_sign_in';

// Google only returns to addresses listed in its settings. Others, such as
// deploy previews, still go through Supabase.
const canReturnHere = ['rowdy.games', 'localhost'].includes(window.location.hostname);

export type GoogleSignInResult = 'signed-in' | 'cancelled' | 'failed';

const randomHex = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');

const sha256Hex = async (text: string) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))),
    b => b.toString(16).padStart(2, '0')
  ).join('');

// Read Google's answer as soon as the page loads, and take the token out of the
// address bar before anything else can see it
const answer = (() => {
  const params = new URLSearchParams(window.location.hash.slice(1));
  if (!params.has('state') || !(params.has('id_token') || params.has('error'))) return null;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return params;
})();

export async function startGoogleSignIn(): Promise<void> {
  if (canReturnHere) {
    const state = randomHex();
    const nonce = randomHex();
    let saved = false;
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ state, nonce }));
      saved = true;
    } catch {
      // storage unavailable: use the Supabase route below
    }
    if (saved) {
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.search = new URLSearchParams({
        client_id: GOOGLE_CLIENT_ID,
        redirect_uri: window.location.origin,
        response_type: 'id_token',
        scope: 'openid email profile',
        prompt: 'select_account',
        state,
        nonce: await sha256Hex(nonce),
      }).toString();
      window.location.assign(url);
      return;
    }
  }

  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin },
  });
  if (error) throw error;
}

async function finish(params: URLSearchParams): Promise<GoogleSignInResult> {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null');
    sessionStorage.removeItem(STORAGE_KEY);
    // Only accept an answer to a sign-in this tab started
    if (!saved || saved.state !== params.get('state')) return 'failed';

    const token = params.get('id_token');
    if (!token) return params.get('error') === 'access_denied' ? 'cancelled' : 'failed';

    const { error } = await supabase.auth.signInWithIdToken({
      provider: 'google',
      token,
      nonce: saved.nonce,
    });
    return error ? 'failed' : 'signed-in';
  } catch {
    return 'failed';
  }
}

let result: Promise<GoogleSignInResult> | null = null;

/** Finishes a sign-in if the player just came back from Google, otherwise null */
export function finishGoogleSignIn(): Promise<GoogleSignInResult> | null {
  if (answer && !result) result = finish(answer);
  return result;
}
