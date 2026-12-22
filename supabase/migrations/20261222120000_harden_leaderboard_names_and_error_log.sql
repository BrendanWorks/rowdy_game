-- Rowdy security fixes: leaderboard, player names and error log.
-- All or nothing: if anything here fails, nothing is changed.
BEGIN;

DO $check$
BEGIN
  IF to_regclass('public.player_names') IS NOT NULL
     OR (SELECT md5(regexp_replace(prosrc, '\s', '', 'g')) FROM pg_proc WHERE oid = 'public.validate_leaderboard_score()'::regprocedure) <> '48c38b27a483d94e0f8663be2e313d21'
     OR (SELECT md5(regexp_replace(prosrc, '\s', '', 'g')) FROM pg_proc WHERE oid = 'public.check_leaderboard_rate_limit()'::regprocedure) <> '2d50026e0ee9b0d8383cf4055d94a57e'
  THEN
    RAISE EXCEPTION 'Nothing was changed: the current database rules are not what this script expected.';
  END IF;
END
$check$;

-- ── Player names ──────────────────────────────────────────────────────────
-- Chosen names live in their own table, readable only by their owner. The
-- leaderboard copies them, and never takes a name from the player's browser.

CREATE FUNCTION public.default_player_name(p_user_id uuid)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT 'Player ' || (1000 + abs(hashtext(p_user_id::text)::bigint) % 9000)::text;
$$;

CREATE TABLE public.player_names (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name       text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT player_names_name_check CHECK (
    char_length(name) BETWEEN 2 AND 20
    AND name = btrim(name)
    -- no emails, control or invisible characters
    AND name !~ '[@[:cntrl:]\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]'
    -- the default names are reserved
    AND name !~* '^player\s*[0-9]+$'
  )
);

CREATE UNIQUE INDEX player_names_name_key ON public.player_names (lower(name));

ALTER TABLE public.player_names ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.player_names FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.player_names TO authenticated;

CREATE POLICY "Players can view own name"
  ON public.player_names FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Players can choose own name"
  ON public.player_names FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Players can change own name"
  ON public.player_names FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- A new name also replaces the old one on scores already saved
CREATE FUNCTION public.apply_player_name()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.leaderboard_entries SET display_name = NEW.name WHERE user_id = NEW.user_id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER player_names_apply
  AFTER INSERT OR UPDATE ON public.player_names
  FOR EACH ROW EXECUTE FUNCTION public.apply_player_name();

-- Replace names that were taken from email addresses
UPDATE public.leaderboard_entries le
SET display_name = public.default_player_name(le.user_id)
FROM auth.users u
WHERE u.id = le.user_id
  AND lower(le.display_name) = lower(split_part(u.email, '@', 1))
  AND le.user_id::text NOT LIKE 'aaaaaaaa-00__-4000-8000-%';

-- ── Leaderboard scores ────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.validate_leaderboard_score()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'score_validation: user_id does not match authenticated user';
  END IF;

  IF NEW.score < 0 THEN
    RAISE EXCEPTION 'score_validation: score cannot be negative';
  END IF;

  -- A level is five rounds of at most 250 points. The round count comes from
  -- the player's browser, so it can lower the limit but never raise it.
  IF NEW.round_count IS NULL OR NEW.round_count NOT BETWEEN 1 AND 5 THEN
    NEW.round_count := 5;
  END IF;
  NEW.score := LEAST(NEW.score, NEW.round_count * 250);

  -- Never trust these from the browser
  NEW.created_at := now();
  NEW.display_name := COALESCE(
    (SELECT pn.name FROM public.player_names pn WHERE pn.user_id = NEW.user_id),
    public.default_player_name(NEW.user_id)
  );
  NEW.badge_eagle_eye := false;
  NEW.badge_trivia := false;
  NEW.badge_wordsmith := false;
  NEW.badge_zeitgeist := false;
  NEW.badge_arcade_king := false;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.check_leaderboard_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  _last_minute integer;
  _last_hour   integer;
BEGIN
  SELECT COUNT(*) FILTER (WHERE created_at >= now() - interval '1 minute'), COUNT(*)
    INTO _last_minute, _last_hour
    FROM public.leaderboard_entries
   WHERE user_id = auth.uid()
     AND created_at >= now() - interval '1 hour';

  IF _last_minute >= 10 OR _last_hour >= 60 THEN
    RAISE EXCEPTION 'rate_limit: too many score submissions';
  END IF;

  RETURN NEW;
END;
$$;

-- One huge total can no longer make the whole leaderboard fail to load
CREATE OR REPLACE VIEW leaderboard_lifetime AS
SELECT
  user_id,
  LEAST(SUM(score), 2147483647)::integer AS lifetime_score,
  (
    SELECT display_name
    FROM leaderboard_entries le2
    WHERE le2.user_id = le.user_id
    ORDER BY le2.created_at DESC
    LIMIT 1
  ) AS display_name,
  BOOL_OR(badge_eagle_eye)    AS badge_eagle_eye,
  BOOL_OR(badge_trivia)       AS badge_trivia,
  BOOL_OR(badge_wordsmith)    AS badge_wordsmith,
  BOOL_OR(badge_zeitgeist)    AS badge_zeitgeist,
  BOOL_OR(badge_arcade_king)  AS badge_arcade_king,
  MAX(created_at)             AS last_played_at,
  COUNT(*)::integer           AS session_count
FROM leaderboard_entries le
GROUP BY user_id;

-- ── Error log ─────────────────────────────────────────────────────────────
-- Anyone can add to it, so keep entries small and drop them past a limit.

CREATE FUNCTION public.limit_client_errors()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT count(*) FROM public.client_errors WHERE created_at >= now() - interval '1 minute') >= 30
     OR (SELECT count(*) FROM public.client_errors WHERE created_at >= now() - interval '1 day') >= 1000
  THEN
    RETURN NULL;
  END IF;

  NEW.created_at := now();
  NEW.error_message := left(NEW.error_message, 1000);
  NEW.error_stack := left(NEW.error_stack, 5000);
  NEW.component_stack := left(NEW.component_stack, 5000);
  NEW.url := left(NEW.url, 500);
  NEW.user_agent := left(NEW.user_agent, 500);
  IF length(NEW.context::text) > 4000 THEN
    NEW.context := '{"dropped": "too large"}'::jsonb;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER client_errors_limit
  BEFORE INSERT ON public.client_errors
  FOR EACH ROW EXECUTE FUNCTION public.limit_client_errors();

COMMIT;
