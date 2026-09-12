import type { SVGProps } from 'react';

export type UiIconName =
  | 'add'
  | 'edit'
  | 'preview'
  | 'export'
  | 'select'
  | 'rectangle'
  | 'ellipse'
  | 'polygon'
  | 'star'
  | 'line'
  | 'draw'
  | 'text'
  | 'undo'
  | 'redo'
  | 'layers'
  | 'settings'
  | 'shapes'
  | 'image'
  | 'package'
  | 'hoop'
  | 'sun'
  | 'moon'
  | 'save';

const paths: Record<UiIconName, JSX.Element> = {
  add: (
    <>
      <path d="M12 5v14M5 12h14" />
    </>
  ),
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
      <path d="M12 3v12m0-12 4 4m-4-4L8 7" />
      <path d="M5 13v7h14v-7" />
    </>
  ),
  select: (
    <>
      <path d="m5 3 11 10-5 .5-2.5 4.5L5 3Z" />
    </>
  ),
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
  text: (
    <>
      <path d="M5 5h14M12 5v14M8.5 19h7" />
    </>
  ),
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
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3A1.7 1.7 0 0 0 10 3V2.8h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z" />
    </>
  ),
  shapes: (
    <>
      <circle cx="8" cy="8" r="4" />
      <path d="M12 13h8v8h-8z" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8" cy="9" r="1.5" />
      <path d="m4 17 5-5 4 4 2-2 5 5" />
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
      <ellipse cx="12" cy="13" rx="8" ry="7.5" />
      <path d="M9 4V2h6v2M10 2h4" />
      <path d="M8 13c2-3 6-3 8 0-2 3-6 3-8 0Z" />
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
};

export function UiIcon({
  name,
  ...props
}: { name: UiIconName } & SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {paths[name]}
    </svg>
  );
}

export function BrandMark(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg viewBox="0 0 44 44" width="34" height="34" aria-hidden="true" {...props}>
      <circle cx="22" cy="23" r="15" fill="#fffaf3" stroke="#214842" strokeWidth="3" />
      <path
        d="M16 8V4h12v4M18 4h8"
        fill="none"
        stroke="#214842"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path
        d="M22 16c2.5-5 8-3.5 7 1.2-.7 3-4.2 4.2-7 6.2-2.8-2-6.3-3.2-7-6.2-1-4.7 4.5-6.2 7-1.2Z"
        fill="#d97968"
        stroke="#214842"
        strokeWidth="1.8"
      />
      <path
        d="M22 23.5v8M22 27c-3.8-3.2-6.5-.4-5.4 2.1 1 2.2 3.8 2 5.4 2M22 27c3.8-3.2 6.5-.4 5.4 2.1-1 2.2-3.8 2-5.4 2"
        fill="none"
        stroke="#378b79"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
