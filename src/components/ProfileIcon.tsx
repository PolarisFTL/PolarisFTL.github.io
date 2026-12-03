const glyphs = {
  email: (
    <g fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
      <rect x="1.25" y="3.25" width="13.5" height="9.5" rx="1.2" />
      <path d="m1.75 4.1 6.25 5 6.25-5" />
    </g>
  ),
  scholar: (
    <path fill="currentColor" d="M.65 6.2 8 2.15l7.35 4.05L8 10.25.65 6.2Zm3.4 3.07L8 11.45l3.95-2.18v2.8A6.36 6.36 0 0 1 8 13.75a6.36 6.36 0 0 1-3.95-1.68v-2.8Zm9.12-.65 1.18-.65v4.25h-1.18V8.62Z" />
  ),
  github: (
    <path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38l-.01-1.49c-2.23.48-2.7-.95-2.7-.95-.36-.92-.89-1.17-.89-1.17-.73-.5.06-.49.06-.49.8.06 1.22.82 1.22.82.72 1.22 1.87.87 2.32.66.07-.51.28-.87.51-1.07-1.78-.2-3.65-.89-3.65-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.13 0 0 .67-.22 2.2.82a7.65 7.65 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.11.16 1.93.08 2.13.51.56.82 1.28.82 2.15 0 3.07-1.87 3.74-3.66 3.94.29.25.55.74.55 1.49l-.01 2.12c0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
  ),
  orcid: (
    <>
      <circle cx="8" cy="8" r="7.65" fill="currentColor" />
      <circle cx="4.65" cy="4.75" r=".64" fill="white" />
      <path d="M4.65 6.55v4.73m2.45 0V6.28h2.03a2.5 2.5 0 0 1 0 5H7.1Z" fill="none" stroke="white" strokeWidth="1.12" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
};

export function ProfileIcon({ name }: { name: keyof typeof glyphs }) {
  return (
    <svg className={`profile-icon profile-icon--${name}`} width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {glyphs[name]}
    </svg>
  );
}
