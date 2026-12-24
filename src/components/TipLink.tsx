import { Coffee } from 'lucide-react';

// A Stripe Payment Link, where the player picks the amount. Stripe's own page
// takes the payment, so no keys or card details ever touch the game. The link
// is public. Leave it empty to hide the tip link.
const TIP_URL = 'https://buy.stripe.com/00wfZh0sd8lC0k7b2FabK01';

/** Opens the tip page in a new tab */
export default function TipLink() {
  if (!TIP_URL) return null;
  return (
    <a
      href={TIP_URL}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-yellow-400 underline underline-offset-4 touch-manipulation"
    >
      <Coffee className="w-4 h-4" aria-hidden="true" />
      Buy us a coffee
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}
