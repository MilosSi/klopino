/**
 * Admin-panel icons — inline SVGs copied from the admin design
 * (19×19 default, viewBox 0 0 24 24, currentColor stroke, 1.9 width,
 * round caps). They are fixed-design markup, not a general icon set — the
 * venue area keeps Phosphor.
 */

interface IconProps {
  size?: number;
  strokeWidth?: number;
  className?: string;
  /** When set the icon is exposed to AT (role img); otherwise aria-hidden. */
  label?: string;
}

function a11yProps(label?: string) {
  return label
    ? ({ role: 'img', 'aria-label': label } as const)
    : ({ 'aria-hidden': true } as const);
}

export function OverviewIcon({ size = 19, strokeWidth = 1.9, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      className={className}
      {...a11yProps(label)}
    >
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.6" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.6" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.6" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.6" />
    </svg>
  );
}

export function DisputesIcon({ size = 19, strokeWidth = 1.9, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      className={className}
      {...a11yProps(label)}
    >
      <path d="M12 3l8 3.5v5.2c0 4.8-3.4 7.8-8 9.3-4.6-1.5-8-4.5-8-9.3V6.5L12 3z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <circle cx="12" cy="16" r="0.7" fill="currentColor" />
    </svg>
  );
}

export function VenuesIcon({ size = 19, strokeWidth = 1.9, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      {...a11yProps(label)}
    >
      <path d="M4 9l1.4-4.5h13.2L20 9" />
      <path d="M5 9v11h14V9" />
      <path d="M10 20v-6h4v6" />
    </svg>
  );
}

export function BuyersIcon({ size = 19, strokeWidth = 1.9, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      className={className}
      {...a11yProps(label)}
    >
      <circle cx="12" cy="8" r="3.4" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </svg>
  );
}

export function InvoicesIcon({ size = 19, strokeWidth = 1.9, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      className={className}
      {...a11yProps(label)}
    >
      <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
      <line x1="3" y1="9.5" x2="21" y2="9.5" />
      <line x1="7" y1="14" x2="12" y2="14" />
    </svg>
  );
}

export function StaffIcon({ size = 19, strokeWidth = 1.9, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      className={className}
      {...a11yProps(label)}
    >
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 20a5.5 5.5 0 0 1 11 0" />
      <line x1="18" y1="8" x2="18" y2="14" />
      <line x1="15" y1="11" x2="21" y2="11" />
    </svg>
  );
}

export function LogoutIcon({ size = 16, strokeWidth = 2, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      {...a11yProps(label)}
    >
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}

export function SearchIcon({ size = 16, strokeWidth = 2, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      className={className}
      {...a11yProps(label)}
    >
      <circle cx="11" cy="11" r="7" />
      <line x1="16.5" y1="16.5" x2="21" y2="21" />
    </svg>
  );
}

export function FlagIcon({ size = 16, strokeWidth = 2.2, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      className={className}
      {...a11yProps(label)}
    >
      <path d="M5 21V4" />
      <path d="M5 5h11l-1.5 4L16 13H5" />
    </svg>
  );
}

export function WarnTriangleIcon({ size = 20, strokeWidth = 2, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      className={className}
      {...a11yProps(label)}
    >
      <path d="M10.3 3.3 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.3a2 2 0 0 0-3.4 0z" />
      <line x1="12" y1="9" x2="12" y2="14" />
      <circle cx="12" cy="17.4" r="0.7" fill="currentColor" />
    </svg>
  );
}

export function ChevronRightIcon({ size = 17, strokeWidth = 2.2, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      className={className}
      {...a11yProps(label)}
    >
      <polyline points="9 6 15 12 9 18" />
    </svg>
  );
}

export function ChevronLeftIcon({ size = 15, strokeWidth = 2.2, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      className={className}
      {...a11yProps(label)}
    >
      <polyline points="14 6 8 12 14 18" />
    </svg>
  );
}

export function CheckIcon({ size = 17, strokeWidth = 2.4, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      {...a11yProps(label)}
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

export function ClockIcon({ size = 15, strokeWidth = 2.2, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      className={className}
      {...a11yProps(label)}
    >
      <circle cx="12" cy="12" r="8.5" />
      <polyline points="12 7.5 12 12 15 14" />
    </svg>
  );
}

export function ZoomInIcon({ size = 16, strokeWidth = 2, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      className={className}
      {...a11yProps(label)}
    >
      <circle cx="11" cy="11" r="7" />
      <line x1="16.5" y1="16.5" x2="21" y2="21" />
      <line x1="8.5" y1="11" x2="13.5" y2="11" />
      <line x1="11" y1="8.5" x2="11" y2="13.5" />
    </svg>
  );
}

export function PauseIcon({ size = 15, strokeWidth = 2, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      className={className}
      {...a11yProps(label)}
    >
      <rect x="7" y="5" width="3.4" height="14" rx="1" />
      <rect x="13.6" y="5" width="3.4" height="14" rx="1" />
    </svg>
  );
}

export function PlayIcon({ size = 15, strokeWidth = 2, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      {...a11yProps(label)}
    >
      <polygon points="7 4.5 19 12 7 19.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function CircleXIcon({ size = 15, strokeWidth = 2, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      className={className}
      {...a11yProps(label)}
    >
      <circle cx="12" cy="12" r="8.5" />
      <line x1="9" y1="9" x2="15" y2="15" />
      <line x1="15" y1="9" x2="9" y2="15" />
    </svg>
  );
}

/** The „Ukloni strajk" glyph — a single horizontal line. */
export function MinusIcon({ size = 15, strokeWidth = 2, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      className={className}
      {...a11yProps(label)}
    >
      <line x1="6" y1="12" x2="18" y2="12" />
    </svg>
  );
}

/** The „Izdaj fakturu" glyph — an arrow out of the draft. */
export function ArrowRightIcon({ size = 15, strokeWidth = 2, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      {...a11yProps(label)}
    >
      <path d="M5 12h14" />
      <polyline points="13 6 19 12 13 18" />
    </svg>
  );
}

export function InfoIcon({ size = 14, strokeWidth = 2, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      className={className}
      {...a11yProps(label)}
    >
      <circle cx="12" cy="12" r="9" />
      <line x1="12" y1="11" x2="12" y2="16" />
      <circle cx="12" cy="8" r="0.7" fill="currentColor" />
    </svg>
  );
}

export function PlusIcon({ size = 17, strokeWidth = 2.2, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      className={className}
      {...a11yProps(label)}
    >
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

/** Envelope glyph for „Pošalji pozivnicu ponovo" (staff table row action). */
export function MailIcon({ size = 15, strokeWidth = 2, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      {...a11yProps(label)}
    >
      <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
      <polyline points="4.5 7.5 12 13 19.5 7.5" />
    </svg>
  );
}
