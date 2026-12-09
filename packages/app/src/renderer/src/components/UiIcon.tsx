import type { SVGProps } from 'react';
import brandMarkUrl from '../../../../resources/icon.svg?url';

/**
 * The interface icon set.
 *
 * One hand-drawn family on a 24-unit grid, 1.75 stroke, round caps and joins,
 * drawn in `currentColor` so every icon follows the theme and the button it
 * sits in. Inline rather than a font or a package: the CSP allows no remote
 * assets, and a few dozen paths are smaller than any icon library.
 */

const paths = {
  add: <path d="M12 5v14M5 12h14" />,
  edit: (
    <>
      <path d="m4 16-.8 4 4-.8L18 5.5 14.5 2 4 16Z" />
      <path d="m12.8 3.8 3.4 3.4" />
    </>
  ),
  preview: (
    <>
      <path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z" />
      <circle cx="12" cy="12" r="2.7" />
    </>
  ),
  export: (
    <>
      <path d="M12 15V3m0 0 4 4m-4-4L8 7" />
      <path d="M5 13v7h14v-7" />
    </>
  ),
  select: <path d="m5 3 11 10-5 .5-2.5 4.5L5 3Z" />,
  rectangle: <rect x="4" y="5" width="16" height="14" rx="1.5" />,
  ellipse: <ellipse cx="12" cy="12" rx="8" ry="6.5" />,
  polygon: <path d="m12 3 8 6-3 10H7L4 9l8-6Z" />,
  star: <path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z" />,
  line: <path d="M5 19 19 5" />,
  draw: (
    <>
      <path d="M4 19c3-5 5-8 8-8 2 0 2 3 4 3 1.4 0 2.5-1 4-3" />
      <path d="m15 4 5 5" />
    </>
  ),
  text: <path d="M5 5h14M12 5v14M8.5 19h7" />,
  undo: (
    <>
      <path d="m9 7-5 5 5 5" />
      <path d="M5 12h8a6 6 0 0 1 6 6" />
    </>
  ),
  redo: (
    <>
      <path d="m15 7 5 5-5 5" />
      <path d="M19 12h-8a6 6 0 0 0-6 6" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3 9 5-9 5-9-5 9-5Z" />
      <path d="m3 12 9 5 9-5M3 16l9 5 9-5" />
    </>
  ),
  settings: (
    <>
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
    </>
  ),
  shapes: (
    <>
      <circle cx="8" cy="8" r="4" />
      <path d="M12 13h8v8h-8z" />
      <path d="m6 14 4 7H2l4-7Z" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9" r="1.6" />
      <path d="m4 18 5-5 4 4 2-2 5 5" />
    </>
  ),
  package: (
    <>
      <path d="m4 7 8-4 8 4-8 4-8-4Z" />
      <path d="M4 7v10l8 4 8-4V7M12 11v10" />
    </>
  ),
  hoop: (
    <>
      <circle cx="12" cy="13" r="8" />
      <circle cx="12" cy="13" r="5.5" />
      <path d="M10 5V3h4v2" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
    </>
  ),
  moon: <path d="M20 15.5A8 8 0 0 1 8.5 4 8 8 0 1 0 20 15.5Z" />,
  save: (
    <>
      <path d="M5 3h12l3 3v15H4V3h1Z" />
      <path d="M8 3v6h8V3M8 21v-8h8v8" />
    </>
  ),
  folder: <path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z" />,
  file: (
    <>
      <path d="M6 3h8l4 4v14H6V3Z" />
      <path d="M14 3v4h4" />
    </>
  ),
  upload: (
    <>
      <path d="M12 16V4m0 0-4 4m4-4 4 4" />
      <path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z" />
      <circle cx="12" cy="12" r="2.7" />
    </>
  ),
  'eye-off': (
    <>
      <path d="M4 4l16 16" />
      <path d="M9.9 6.3A9.7 9.7 0 0 1 12 6c6.1 0 9.5 6 9.5 6a16 16 0 0 1-2.6 3.3M6.3 7.6C3.9 9.3 2.5 12 2.5 12s3.4 6 9.5 6a9.4 9.4 0 0 0 4.2-1" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  unlock: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 7.5-1.9" />
    </>
  ),
  duplicate: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16M10 11v6M14 11v6" />
      <path d="M6 7l1 13h10l1-13M9 7V4h6v3" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  more: (
    <>
      <circle cx="5" cy="12" r="1.2" />
      <circle cx="12" cy="12" r="1.2" />
      <circle cx="19" cy="12" r="1.2" />
    </>
  ),
  chevron: <path d="m9 6 6 6-6 6" />,
  'chevron-down': <path d="m6 9 6 6 6-6" />,
  up: <path d="M12 19V5m0 0-6 6m6-6 6 6" />,
  down: <path d="M12 5v14m0 0-6-6m6 6 6-6" />,
  'zoom-in': (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4M11 8v6M8 11h6" />
    </>
  ),
  'zoom-out': (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4M8 11h6" />
    </>
  ),
  fit: (
    <>
      <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
      <rect x="8" y="8" width="8" height="8" rx="1" />
    </>
  ),
  grid: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M9 3v18M15 3v18M3 9h18M3 15h18" />
    </>
  ),
  play: <path d="M7 4.5v15l12-7.5-12-7.5Z" />,
  pause: <path d="M8 5v14M16 5v14" />,
  rewind: <path d="M11 6 4 12l7 6V6ZM20 6l-7 6 7 6V6Z" />,
  group: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" strokeDasharray="3 3" />
      <rect x="7" y="7" width="6" height="6" rx="1" />
      <circle cx="15.5" cy="15.5" r="2.5" />
    </>
  ),
  ungroup: (
    <>
      <rect x="3" y="3" width="8" height="8" rx="1" />
      <circle cx="16.5" cy="16.5" r="4.5" />
    </>
  ),
  weld: (
    <>
      <circle cx="9" cy="12" r="6" />
      <circle cx="15" cy="12" r="6" />
    </>
  ),
  subtract: (
    <>
      <path d="M12.8 7.2A6 6 0 1 0 12.8 16.8" />
      <circle cx="15" cy="12" r="6" strokeDasharray="2.5 2.5" />
    </>
  ),
  font: (
    <>
      <path d="m4 20 6-16h1l6 16" />
      <path d="M6.5 14h8" />
      <path d="M17 11c1.5-1 4-1 4 1.5V20M21 16c-1.5-1-4.5-1-4.5 1.5S20 21 21 18.5" />
    </>
  ),
  warning: (
    <>
      <path d="M12 3 2 20h20L12 3Z" />
      <path d="M12 10v4M12 17.2v.1" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5v.1" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7" />,
  'check-circle': (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.5 3 3 5-6" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17.2v.1" />
    </>
  ),
  machine: (
    <>
      <path d="M3 20h18M5 20V8a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v3h-6v9" />
      <path d="M17 11v4M15.5 15h3" />
    </>
  ),
  needle: (
    <>
      <path d="M19 5 7 17l-2 2" />
      <path d="M17 4.5a2 2 0 0 1 2.5 2.5" />
      <path d="M8 13c-3 0-5 2-4 4.5" />
    </>
  ),
  thread: (
    <>
      <rect x="7" y="3" width="10" height="4" rx="1" />
      <rect x="7" y="17" width="10" height="4" rx="1" />
      <path d="M8 7v10M16 7v10M8 10l8 2M8 13l8 2" />
    </>
  ),
  stitches: (
    <>
      <path d="M4 18 8 6M9 18l4-12M14 18l4-12" />
      <path d="M3 20h18" strokeDasharray="2 2" />
    </>
  ),
  home: (
    <>
      <path d="M3 11 12 4l9 7" />
      <path d="M5 10v10h14V10" />
    </>
  ),
  keyboard: (
    <>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <path d="M6 10h0M10 10h0M14 10h0M18 10h0M7 14h10" />
    </>
  ),
  rotate: (
    <>
      <path d="M20 12a8 8 0 1 1-2.3-5.7" />
      <path d="M20 4v4h-4" />
    </>
  ),
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  sparkle: (
    <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z" />
  ),
} satisfies Record<string, JSX.Element>;

export type UiIconName = keyof typeof paths;

export function UiIcon({
  name,
  size = 20,
  ...props
}: { name: UiIconName; size?: number } & SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {paths[name]}
    </svg>
  );
}

/** The app mark, drawn from the same SVG the desktop icon is rendered from. */
export function BrandMark({ size = 32 }: { size?: number }): JSX.Element {
  return <img src={brandMarkUrl} width={size} height={size} alt="" className="brand-mark" />;
}
