import Link from "next/link";
import { CONTACT_LINKS } from "../content";

const channels = [
  {
    href: "/music",
    name: "Music",
    icon: (
      <>
        <path d="M9 17V6l11-3v12M9 10l11-3" />
        <ellipse cx="6" cy="18" rx="3" ry="2.6" />
        <ellipse cx="17" cy="16" rx="3" ry="2.6" />
      </>
    ),
  },
  { href: "/software", name: "Software", icon: <path d="m7 7-5 5 5 5m10-10 5 5-5 5m-3-14-4 18" /> },
  {
    href: "/volunteering",
    name: "Volunteering",
    icon: <path d="M12 20.5 4.1 13C-2 6.4 6.3.1 12 6.6 17.7.1 26 6.4 19.9 13Z" />,
  },
];

function Arrow({ diagonal = false }: { diagonal?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" className={diagonal ? "diagonal" : ""}>
      <path d="M3 12h17m-7-7 7 7-7 7" />
    </svg>
  );
}

export function Crest() {
  return (
    <svg className="crest" aria-label="HK" role="img" viewBox="0 0 86 66">
      <text x="41.5" y="43" textAnchor="middle">
        HK
      </text>
      {[1, -1].map((side) => (
        <g key={side} transform={side === 1 ? "" : "translate(86) scale(-1 1)"}>
          <path d="M46 62Q2 55 14 17" fill="none" stroke="currentColor" strokeWidth="1.2" />
          {[
            [13, 22, 21],
            [11, 29, -17],
            [12, 37, -35],
            [16, 45, -47],
            [22, 51, -60],
            [30, 56, -72],
            [39, 59, -77],
          ].map(([x, y, a], i) => (
            <g key={i} transform={`translate(${x} ${y}) rotate(${a})`}>
              <path d="M0 0Q-5-4 0-12Q4-5 0 0" />
              {i > 0 && <path d="M0 0Q1-6 9-8Q7-2 0 0" />}
            </g>
          ))}
        </g>
      ))}
      <circle cx="43" cy="8" r="5.5" />
      <path fill="none" stroke="var(--paper)" strokeWidth="1.1" d="M37 8q6 0 6-6m0 12q0-6 6-6" />
    </svg>
  );
}

export function HomeTools({
  muted,
  toggle,
  failed,
}: {
  muted: boolean;
  toggle: () => void;
  failed: boolean;
}) {
  return (
    <>
      <button
        hidden={failed}
        className="sound"
        type="button"
        onClick={toggle}
        aria-pressed={!muted}
        aria-label="Court sound"
      >
        <span aria-hidden="true">
          {[7, 14, 9, 19, 11, 6].map((h) => (
            <i key={h} style={{ height: h }} />
          ))}
        </span>
        Sound {muted ? "off" : "on"}
      </button>
      <a className="email" href={CONTACT_LINKS[3].href}>
        Get in touch <Arrow diagonal />
      </a>
    </>
  );
}

export default function HomeHud({ reset, failed }: { reset: () => void; failed: boolean }) {
  return (
    <main className="home">
      <div className="identity">
        <h1>
          Hans <br />
          Kamin
        </h1>
        <p>
          Software engineer, musician
          <br className="break" /> &amp; tennis player.
        </p>
      </div>
      <nav className="channels" aria-label="Sections">
        {channels.map((c) => (
          <Link key={c.href} href={c.href} className="channel">
            <svg viewBox="0 0 24 24" width="23" height="23" aria-hidden="true">
              {c.icon}
            </svg>
            {c.name}
            <Arrow />
          </Link>
        ))}
        <Link href="/play" className="play">
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <circle cx="12" cy="12" r="10.8" fill="#d6f675" stroke="none" />
            <path d="M.8 13Q12 13 11 1m2 22Q12 11 23 11" stroke="var(--forest)" strokeWidth="1.45" />
          </svg>
          Play match <Arrow />
        </Link>
      </nav>
      <nav className="socials" aria-label="Find me online">
        {CONTACT_LINKS.slice(0, 3).map((l) => (
          <a key={l.href} href={l.href} target="_blank" rel="noreferrer">
            {l.label}
            <Arrow diagonal />
          </a>
        ))}
      </nav>
      {!failed && (
        <div className="orbit">
          <svg width="29" height="24" viewBox="0 0 32 24" aria-hidden="true">
            <path d="M14 17C-4 16-2 6 16 6s20 10 4 11m4-4-4 4 4 3" />
            <circle cx="16" cy="11.5" r="2" fill="currentColor" stroke="none" />
          </svg>
          Drag to rotate
          <button onClick={reset} aria-label="Reset camera" title="Reset camera">
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 10a8.2 8.2 0 1 1 1 7m-1-13v6h6" />
            </svg>
          </button>
        </div>
      )}
    </main>
  );
}
