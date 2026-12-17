export function ContaMark() {
  return (
    <svg width="40" height="40" viewBox="17.2 17.2 65.6 65.6" fill="none" aria-hidden="true">
      <defs>
        <mask id="conta-brand-key" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
          <rect width="100" height="100" fill="white" />
          <circle cx="50" cy="39.9" r="9.8" fill="black" />
          <path d="M45.3 46.9H54.7L60.1 83.5H39.9Z" fill="black" />
        </mask>
      </defs>
      <circle cx="50" cy="50" r="32.8" fill="currentColor" mask="url(#conta-brand-key)" />
    </svg>
  );
}

const tokenLogos = {
  cBRL: new URL("../assets/tokens/cbrl.svg", import.meta.url).href,
  BRS: new URL("../assets/tokens/brs.svg", import.meta.url).href,
  BRLA: new URL("../assets/tokens/brla.png", import.meta.url).href,
  USDC: new URL("../assets/tokens/usdc.svg", import.meta.url).href,
} as const;

export function TokenMark({ symbol }: { symbol: "cBRL" | "BRS" | "BRLA" | "USDC" }) {
  return (
    <img
      className="token"
      src={tokenLogos[symbol]}
      alt=""
      width="29"
      height="29"
      decoding="async"
      aria-hidden="true"
    />
  );
}

const icons = {
  external: "M5 19 19 5M6 5h13v13",
  chevron: "m5 9 7 7 7-7",
  wallet: "M20 7H5a2 2 0 0 1-.3-4H18v4M3 5v13a2 2 0 0 0 2 2h15v-5m0-4V7m1 4h-5a2 2 0 0 0 0 4h5Z",
  key: "M13 14a6 6 0 1 0-3-3l-8 8v3h4v-3h3v-2Zm4-7h.1",
  pix: "M4 7h2.6q.8 0 1.4.6l3.4 3.4q.6.6 1.2 0L16 7.6q.6-.6 1.4-.6H20M4 17h2.6q.8 0 1.4-.6l3.4-3.4q.6-.6 1.2 0l3.4 3.4q.6.6 1.4.6H20M2 10.5l8.5-8.5q1.5-1.5 3 0l8.5 8.5q1.5 1.5 0 3L13.5 22q-1.5 1.5-3 0L2 13.5q-1.5-1.5 0-3Z",
};

export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      className={`icon ${name}-icon`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={icons[name]} />
    </svg>
  );
}
