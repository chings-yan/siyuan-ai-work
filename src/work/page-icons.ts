// Fixed line drawings for the workspace chrome. The adjacent text owns the name.
const paths = {
  home:'M3 10 12 3l9 7v10H15v-7H9v7H3z',
  tag:'M4 4h9l8 8-9 9-8-8ZM9 9a.8.8 0 1 0 0-1.6A.8.8 0 0 0 9 9Z',
  layers:'m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
  all:'M5 4h4q1 0 1 1v4q0 1-1 1H5q-1 0-1-1V5q0-1 1-1Zm10 0h4q1 0 1 1v4q0 1-1 1h-4q-1 0-1-1V5q0-1 1-1ZM5 14h4q1 0 1 1v4q0 1-1 1H5q-1 0-1-1v-4q0-1 1-1Zm10 0h4q1 0 1 1v4q0 1-1 1h-4q-1 0-1-1v-4q0-1 1-1Z',
  active:'M21 12a9 9 0 1 1-9-9m4 1 .2.1M20 8l-.15-.3M10 8l6 4-6 4Z',
  planned:'M6 5h12q2 0 2 2v11q0 2-2 2H6q-2 0-2-2V7q0-2 2-2ZM8 3v4m8-4v4M4 10h16m-12 4h3m-3 3h6',
  paused:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM10 9v6m4-6v6',
  completed:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Zm-13 0 3 3 5-6',
  closed:'M3 4h18v5H3zM5 9v10q0 1 1 1h12q1 0 1-1V9m-10 4h6',
  checklist:'m3 6 2 2 4-5M12 6h9M3 16l2 2 4-5m3 3h9',
  todos:'M3 12l3-7h12l3 7v6q0 1-1 1H4q-1 0-1-1zM3 12h5l2 3h4l2-3h5',
  sidebar:'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM14 4v16M17 8h1m-1 4h1',
  shortcuts:'M9 9H6a3 3 0 1 1 3-3v12a3 3 0 1 1-3-3h12a3 3 0 1 1-3 3V6a3 3 0 1 1 3 3Z',
  settings:'M3 7h4m6 0h8M3 17h8m6 0h4M13 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm4 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  refresh:'M20 10a8 8 0 1 0-.6 5M20 4v6h-6',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Zm-2 5.5 5 5',
  down:'m6 9 6 6 6-6',
  chart:'M4 4v16h16M9 15v-4m5 4V5m5 10V8',
  expand:'M14 4h6v6m0-6-7 7M10 20H4v-6m0 6 7-7',
  create:'M12 5v14M5 12h14',
  back:'m15 5-7 7 7 7',
  next:'m9 5 7 7-7 7',
  document:'M14 2H6q-2 0-2 2v16q0 2 2 2h12q2 0 2-2V8Zm0 0v6h6M8 12h8m-8 4h6',
  book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
};
export type PageIcon=keyof typeof paths;
export const pageIcon=(name:PageIcon)=>
  `<svg class="sac-page-icon" aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
