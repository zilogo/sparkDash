import { KARMABOX_LOGO_PATH, KARMABOX_LOGO_PATH_SIMPLE, KARMABOX_LOGO_VIEWBOX } from "./karmaboxLogoPaths";

/** The KarmaBox logo in `currentColor`; `simple` drops the small holes for tiny sizes. */
export function KarmaBoxLogo({ className = "", simple = false }: { className?: string; simple?: boolean }) {
  return (
    <svg className={className} viewBox={KARMABOX_LOGO_VIEWBOX} fill="currentColor" aria-hidden="true" focusable="false">
      <path fillRule="evenodd" d={simple ? KARMABOX_LOGO_PATH_SIMPLE : KARMABOX_LOGO_PATH} />
    </svg>
  );
}
