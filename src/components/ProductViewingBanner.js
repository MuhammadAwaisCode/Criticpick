import { FiEye } from 'react-icons/fi';

// Visual preview only. Never report simulated traffic as measured activity.
// Set to null to hide this demo banner.
const DEMO_VIEWERS = 20;

export default function ProductViewingBanner() {
  if (DEMO_VIEWERS === null) return null;
  return (
    <div className="flex items-center gap-2 rounded-lg bg-purple-100 px-3 py-2.5 text-sm text-purple-950">
      <FiEye className="shrink-0 text-xl text-purple-800" aria-hidden="true" />
      <span><strong>{DEMO_VIEWERS} people</strong> are viewing this product right now </span>
    </div>
  );
}
