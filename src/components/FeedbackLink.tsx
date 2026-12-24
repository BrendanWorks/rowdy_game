/** Opens an email to Rowdy's public address */
export default function FeedbackLink() {
  return (
    <a
      href="mailto:rowdyforareason@gmail.com?subject=Rowdy%20feedback"
      className="px-3 py-2 text-xs text-white/80 hover:text-white underline decoration-white/40 underline-offset-2 transition-colors touch-manipulation"
    >
      Send feedback
    </a>
  );
}
