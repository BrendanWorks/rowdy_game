/** Links to the privacy policy and terms, which are plain pages outside the game. */
export default function LegalLinks() {
  const link = 'px-3 py-2 text-xs text-white/60 hover:text-white underline underline-offset-2 transition-colors touch-manipulation';
  return (
    <nav aria-label="Legal" className="flex items-center justify-center">
      <a href="/privacy" className={link}>Privacy</a>
      <a href="/terms" className={link}>Terms</a>
    </nav>
  );
}
