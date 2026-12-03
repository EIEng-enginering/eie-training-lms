"use client";

import { useMemo, useState } from "react";

type Tag = { name: string; count: number; group: string };

/** Each tag cycles: not used, include (the book must have it), exclude (the book must not have it). Sends tag=... and xtag=... with the form. */
export function TagFilter({ tags, include, exclude }: { tags: Tag[]; include: string[]; exclude: string[] }) {
  const [on, setOn] = useState<string[]>(include);
  const [off, setOff] = useState<string[]>(exclude);
  const [needle, setNeedle] = useState("");
  const [all, setAll] = useState(false);
  const byGroup = useMemo(() => {
    const text = needle.trim().toLowerCase();
    const shown = tags.filter((tag) => (!text || tag.name.toLowerCase().includes(text)) && (all || text || on.includes(tag.name) || off.includes(tag.name) || tag.count >= 2));
    const groups = new Map<string, Tag[]>();
    for (const tag of shown) groups.set(tag.group, [...(groups.get(tag.group) ?? []), tag]);
    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [tags, needle, all, on, off]);

  const cycle = (name: string) => {
    if (on.includes(name)) { setOn(on.filter((item) => item !== name)); setOff([...off, name]); }
    else if (off.includes(name)) setOff(off.filter((item) => item !== name));
    else setOn([...on, name]);
  };

  return (
    <div className="fiction-tag-filter">
      <input type="search" value={needle} onChange={(event) => setNeedle(event.target.value)} placeholder="Search tags" aria-label="Search tags" />
      <p className="fiction-muted">Click a tag once to require it, twice to leave it out.</p>
      {on.map((name) => <input key={`i-${name}`} type="hidden" name="tag" value={name} />)}
      {off.map((name) => <input key={`x-${name}`} type="hidden" name="xtag" value={name} />)}
      {byGroup.map(([group, items]) => (
        <details key={group} open={!!needle || items.some((tag) => on.includes(tag.name) || off.includes(tag.name))}>
          <summary>{group} <span className="fiction-muted">({items.length})</span></summary>
          <div className="fiction-tag-chips">
            {items.map((tag) => {
              const state = on.includes(tag.name) ? "include" : off.includes(tag.name) ? "exclude" : "";
              return (
                <button key={tag.name} type="button" className={`fiction-chip pick ${state}`} onClick={() => cycle(tag.name)} aria-pressed={state !== ""}
                  title={state === "include" ? "Required. Click to leave it out." : state === "exclude" ? "Left out. Click to clear." : "Click to require this tag."}>
                  {state === "include" ? "+ " : state === "exclude" ? "− " : ""}{tag.name} <small>{tag.count}</small>
                </button>
              );
            })}
          </div>
        </details>
      ))}
      {!byGroup.length && <p className="fiction-muted">No tags match.</p>}
      {!needle && <button type="button" className="fiction-text-link" onClick={() => setAll(!all)}>{all ? "Show common tags only" : "Show every tag"}</button>}
    </div>
  );
}
