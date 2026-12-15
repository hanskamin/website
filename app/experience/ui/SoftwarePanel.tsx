"use client";

import { Button, GlassLink } from "./Controls";
import { useEffect, useRef } from "react";
import { SOFTWARE_LINKS, STACK, TIMELINE } from "../content";

export default function SoftwarePanel({
  selected,
  onSelect,
}: {
  selected: number;
  onSelect: (i: number) => void;
}) {
  const rows = useRef<(HTMLLIElement | null)[]>([]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    rows.current[selected]?.scrollIntoView({
      block: "nearest",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }, [selected]);

  const groups = ["FRONT", "BACK", "INFRA"];

  return (
    <>
      <p className="lede">
        I&apos;m a fullstack engineer at Reflex in Austin. I mainly use React, React Native, Node, and Python.
      </p>

      <section aria-label="Career">
        <h2 className="section-title">Career</h2>
        <ol className="career">
          {TIMELINE.map((t, i) => (
            <li
              key={t.year + t.co}
              ref={(el) => {
                rows.current[i] = el;
              }}
              className="career-row"
              aria-current={i === selected ? "true" : undefined}
              onClick={() => onSelect(i)}
            >
              <Button
                className="career-year"
                size="sm"
                pull={false}
                aria-pressed={i === selected}
                aria-label={`Show ${t.co} on the computer`}
              >
                {t.year}
              </Button>
              <div>
                <h3>
                  {t.role} <span>at</span>{" "}
                  <GlassLink
                    className="inline-link"
                    size="sm"
                    pull={false}
                    href={t.link}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t.co}
                  </GlassLink>
                </h3>
                <p>{t.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-label="Stack">
        <h2 className="section-title">Stack</h2>
        <dl className="stack">
          {groups.map((g) => (
            <div key={g}>
              <dt>{g}</dt>
              <dd>
                {STACK.filter((s) => s.tag === g).map((s) => (
                  <span key={s.label} className="tag">
                    {s.label}
                  </span>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-label="Links">
        <h2 className="section-title">Links</h2>
        <ul className="links">
          {SOFTWARE_LINKS.map((l) => (
            <li key={l.href}>
              <GlassLink pull={false} href={l.href} target="_blank" rel="noreferrer">
                <span className="tag">{l.tag}</span>
                <span>{l.label}</span>
                <span aria-hidden="true">▸</span>
              </GlassLink>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
