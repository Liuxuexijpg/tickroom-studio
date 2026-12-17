const paths: Record<string, string> = {
  family:
    'M9 4a4 4 0 1 0 0 8 4 4 0 1 0 0-8M2 21v-2c0-7 14-7 14 0v2M16 4a4 4 0 0 1 0 8m2 3q4 1 4 6',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 14q0 1 1 1h10q1 0 1-1l1-14M10 10v7m4-7v7',
  study: 'M2 9l10-5 10 5-10 5zM6 11v6q6 5 12 0v-6M22 9v7',
  gem: 'M7 3h10l5 7-10 11L2 10z M2 10h20M7 3l5 18 5-18',
  external: 'M14 3h7v7M21 3L10 14M18 13v7H4V6h7',
  edit: 'M4 16 16 4l4 4L8 20H4zM14 6l4 4',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6',
  menu: 'M3 5h18M3 12h18M3 19h18',
  alert: 'M12 3 2 21h20z M12 9v5m0 3v.3',
  pause: 'M8 5v14M16 5v14',
  glass:
    'M5 3h14M5 21h14M7 3c0 4 1 6 5 9-4 3-5 5-5 9m10-18c0 4-1 6-5 9 4 3 5 5 5 9M8 18h8M8 6h8',
  home: 'm3 10 9-7 9 7v10H3z M9 20v-7h6v7',
  folder: 'M3 7V5h6l2 3h10v12H3z',
  gantt: 'M3 4v16h18M7 7h6M10 12h6M15 17h5',
  book: 'M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1z M12 6v14',
  archive: 'M4 4h16v4H4z M6 8v12h12V8 M10 12h4',
  spark: 'm12 4 2 6 6 2-6 2-2 6-2-6-6-2 6-2z M19 2v4m-2-2h4',
  settings: 'M4 7h6m5 0h5M4 17h10m5 0h1 M10 4h5v6h-5z M14 14h5v6h-5z',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2 M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  moon: 'M19 15A8 8 0 0 1 9 4a8.5 8.5 0 1 0 10 11z',
  calendar: 'M4 6h16v15H4z M4 10h16M8 3v5m8-5v5M8 14h3m2 3h3',
  grid: 'M3 3h8v9H3z M14 3h7v6h-7z M14 12h7v9h-7z M3 15h8v6H3z',
  plus: 'M12 5v14M5 12h14',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  close: 'm6 6 12 12M18 6 6 18',
  check: 'm4 12 5 5L20 6',
  list: 'm3 6 1.5 1.5L7 4m-4 9 1.5 1.5L7 11m2-5h12M9 13h12M3 20h18',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 6v6l4 2',
  flag: 'M5 21V4q4-3 8 0t7 0v10q-4 3-8 0t-7 0',
  screen: 'M3 4h18v13H3z M9 21h6m-3-4v4',
  leaf: 'M4 19Q0 4 20 3q0 17-14 15m-2 3L16 8',
  layers: 'm3 8 9-5 9 5-9 5z M3 12l9 5 9-5M3 16l9 5 9-5',
  panel: 'M3 3h18v18H3zM15 3v18',
  chev: 'm9 5 7 7-7 7',
  play: 'm7 4 13 8-13 8z',
  cup: 'M4 7h12v7a6 6 0 0 1-12 0z M16 8h2a3 3 0 0 1 0 6h-2M3 21h16',
  pin: 'M7 3h10l-1 6 3 3H5l3-3z M12 12v9',
  copy: 'M8 8h12v13H8z M5 17H3V3h13v2',
  note: 'M5 3h10l4 4v14H5z M14 3v5h5M8 12h8m-8 4h6',
  target: 'M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 8-8m-1-2v4h4',
  time: 'M5 5h14v15H5z M8 3v4m8-4v4M8 10h8m-8 4h3',
  bars: 'M4 20V10h3v10zm6 0V4h3v16zm6 0v-8h3v8z',
  bulb: 'M9 16a7 7 0 1 1 6 0l-1 3h-4z M10 22h4',
}
paths.expand = 'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5'
export function Icon({ name }: { name: string }) {
  return (
    <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[name] || paths.note} />
    </svg>
  )
}
