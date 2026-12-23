import { FormEvent, useEffect, useState } from 'react';
import { MAX_NAME_LENGTH, savePlayerName } from '../lib/playerName';

interface PlayerNameEditorProps {
  userId: string;
  name: string | null;
  onSaved: (name: string) => void;
  /** Open the form without waiting for a tap */
  startOpen?: boolean;
}

export default function PlayerNameEditor({ userId, name, onSaved, startOpen }: PlayerNameEditorProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Leaves alone anything they've already typed
  useEffect(() => {
    if (startOpen) setEditing(true);
  }, [startOpen]);

  if (!editing) {
    return (
      <button
        onClick={() => { setDraft(name ?? ''); setError(''); setEditing(true); }}
        className={name
          ? 'px-3 py-1.5 text-sm text-red-300/70 underline underline-offset-4 touch-manipulation'
          : 'px-4 py-2 text-sm font-semibold text-yellow-400 border border-yellow-400/50 rounded-lg touch-manipulation'}
      >
        {name ? 'Change name' : 'Pick your leaderboard name'}
      </button>
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const next = draft.trim();
    setSaving(true);
    setError('');
    const problem = await savePlayerName(userId, next).catch(() => "Couldn't save your name. Try again.");
    setSaving(false);
    if (problem) {
      setError(problem);
      return;
    }
    setEditing(false);
    onSaved(next);
  };

  return (
    <form onSubmit={handleSubmit} className="w-full max-w-xs mx-auto">
      <label htmlFor="player-name" className="block text-sm text-red-300/80 mb-1">
        Leaderboard name (everyone can see it)
      </label>
      <div className="flex gap-2">
        {/* 16px text stops iPhones from zooming in on the field */}
        <input
          id="player-name"
          value={draft}
          onChange={(e) => { setDraft(e.target.value); setError(''); }}
          maxLength={MAX_NAME_LENGTH}
          autoComplete="off"
          autoFocus
          aria-invalid={!!error}
          aria-describedby="player-name-error"
          className="flex-1 min-w-0 px-3 py-2 text-base bg-black text-white border-2 border-red-500/50 focus:border-red-500 rounded-lg outline-none"
        />
        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 bg-red-600 text-white font-bold rounded-lg disabled:opacity-60 touch-manipulation"
        >
          {saving ? 'Saving' : 'Save'}
        </button>
      </div>
      <p id="player-name-error" role="alert" className="text-sm text-yellow-400 mt-1">{error}</p>
      <button
        type="button"
        onClick={() => setEditing(false)}
        className="px-3 py-1 text-sm text-red-300/70 underline underline-offset-4 touch-manipulation"
      >
        Cancel
      </button>
    </form>
  );
}
