import type { ComparisonMode } from "./travel-mode-display";

export function TravelModeIcon({ mode }: { mode: ComparisonMode | "rail" | "transfer" }) {
  let shape;
  switch (mode) {
    case "walk":
      shape = <><circle cx="14" cy="4" r="1.6" /><path d="m6 13 3-1 3-5 3 1 2 4 3 1m-8-4-2 6 4 3 1 4m-5-7-3 7" /></>;
      break;
    case "bike":
    case "ddareungi":
      shape = <><circle cx="5" cy="16.5" r="3.4" /><circle cx="19" cy="16.5" r="3.4" />
        <path d="m5 16.5 4-7 4 7H5m8 0 4-7H9m-2-3h3m5-2h2l2 12" />
        {mode === "ddareungi" && <path d="M18 6h4l-1 4h-3" />}</>;
      break;
    case "bus":
      shape = <><rect x="4" y="3" width="16" height="16" rx="3" /><path d="M4 12h16M7 19v2m10-2v2M7 16h1m8 0h1M5 7h14" /></>;
      break;
    case "car":
    case "car-only":
      shape = <><path d="m4 11 2.5-6h11l2.5 6M4 11h16l1 2v5H3v-5zM5 18v2m14-2v2M6 14h2m8 0h2" /></>;
      break;
    case "rail":
      shape = <><rect x="5" y="2.5" width="14" height="16" rx="4" /><path d="M5 11h14m-7-8v8M8 15h1m6 0h1m-8 3-3 4m11-4 3 4m-12-2h10" /></>;
      break;
    case "transfer":
      shape = <path d="M3 8h17l-4-4m5 12H4l4 4" />;
      break;
    case "transit":
      shape = <><rect x="3" y="4" width="11" height="14" rx="3" /><path d="M3 11h11M6 15h.5M10.5 15h.5M6 18l-1.5 2.5M11 18l1.5 2.5" />
        <path d="M16 7h4a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-4M16 12h5M18.5 16v2" /></>;
      break;
    case "auto":
      shape = <><circle cx="5" cy="18" r="2.5" /><circle cx="19" cy="6" r="2.5" />
        <path d="M5 15.5V10a4 4 0 0 1 4-4h3m-4.5 12H14a5 5 0 0 0 5-5V8.5" /></>;
  }
  return <svg className="travel-mode-icon" data-mode={mode} aria-hidden="true" focusable="false"
    viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round">{shape}</svg>;
}
