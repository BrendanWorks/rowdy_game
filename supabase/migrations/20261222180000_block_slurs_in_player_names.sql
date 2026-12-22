-- Blocks slurs in leaderboard names. Ordinary swearing is allowed.
-- The word list is kept in the database only, because this repo is public.
CREATE TABLE public.blocked_name_patterns (
  pattern    text PRIMARY KEY,
  -- true: only blocked as a word of its own, for patterns found inside harmless words
  whole_word boolean NOT NULL DEFAULT true
);

-- No policies or grants: players can't read or change the list
ALTER TABLE public.blocked_name_patterns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.blocked_name_patterns FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.is_blocked_name(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH plain AS (
    -- lower case, without accents or look-alike Cyrillic letters
    SELECT translate(
      regexp_replace(lower(normalize(p_name, NFKD)), '[\u0300-\u036f]', '', 'g'),
      'аеорсхуікн', 'aeopcxyikh'
    ) AS t
  ),
  spelled AS (
    SELECT t FROM plain
    UNION
    -- numbers and symbols used as letters
    SELECT translate(t, '013456789$!|', 'oieasgtbgsii') FROM plain
  ),
  forms AS (
    SELECT regexp_replace(t, '[^a-z]+', ' ', 'g') AS words,
           regexp_replace(t, '[^a-z]+', '', 'g') AS joined
    FROM spelled
  )
  SELECT EXISTS (
    SELECT 1
    FROM forms f
    CROSS JOIN public.blocked_name_patterns b
    WHERE CASE WHEN b.whole_word
      THEN f.words ~ ('\m(' || b.pattern || ')\M') OR f.joined ~ ('^(' || b.pattern || ')$')
      ELSE f.joined ~ b.pattern
    END
  );
$$;

CREATE FUNCTION public.check_player_name()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Longer names are refused by the table's own length check
  IF char_length(NEW.name) <= 20 AND public.is_blocked_name(NEW.name) THEN
    RAISE EXCEPTION 'This name is not allowed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.is_blocked_name(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.check_player_name() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER player_names_check_words
  BEFORE INSERT OR UPDATE ON public.player_names
  FOR EACH ROW EXECUTE FUNCTION public.check_player_name();
