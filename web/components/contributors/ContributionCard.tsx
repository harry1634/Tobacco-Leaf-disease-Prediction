"use client";

import { useEffect, useState } from "react";
import { CONTRIBUTORS } from "@/lib/contributors";
import { fetchContributions, type LiveContribution } from "@/lib/contributions";

type Row = { name: string; role?: string; images: number };

// Shows each team member's share of the training images: a baseline split plus live contributions
// (from the `contributions` collection), matched to a member by email. New contributors who aren't in
// the baseline appear as extra rows. Numbers come from web/lib/contributors.ts and live submissions.
export function ContributionCard() {
  const [live, setLive] = useState<LiveContribution[]>([]);
  useEffect(() => {
    fetchContributions().then(setLive).catch(() => undefined);
  }, []);

  const usedUids = new Set<string>();
  const rows: Row[] = CONTRIBUTORS.map((c) => {
    const match = c.email
      ? live.find((l) => l.email && l.email.toLowerCase() === c.email!.toLowerCase())
      : undefined;
    if (match) usedUids.add(match.uid);
    return { name: c.name, role: c.role, images: Math.max(0, c.images) + (match?.added ?? 0) };
  });
  // Contributors not in the baseline list show as their own rows.
  for (const l of live) {
    if (usedUids.has(l.uid) || l.added <= 0) continue;
    rows.push({ name: l.name || l.email || "New contributor", role: "Contributor", images: l.added });
  }

  const total = rows.reduce((s, r) => s + r.images, 0);
  if (rows.length === 0 || total === 0) return null;
  const max = Math.max(...rows.map((r) => r.images));

  return (
    <section aria-labelledby="contrib" className="rounded-lg border border-border bg-surface p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="contrib" className="text-lg font-semibold">Dataset contribution by member</h2>
        <span className="text-sm text-muted">{total.toLocaleString()} images in total</span>
      </div>

      <ul className="mt-4 space-y-3">
        {rows.map((r) => (
          <li key={r.name}>
            <div className="flex items-baseline justify-between gap-4 text-sm">
              <span className="font-medium">
                {r.name}
                {r.role && <span className="ml-2 text-xs font-normal text-muted">{r.role}</span>}
              </span>
              <span className="shrink-0 tabular-nums text-muted">
                {r.images.toLocaleString()} images · {((r.images / total) * 100).toFixed(1)}%
              </span>
            </div>
            <span className="mt-1 block h-2 w-full overflow-hidden rounded-full bg-primary-soft" aria-hidden>
              <span className="block h-full rounded-full bg-primary" style={{ width: `${max > 0 ? (r.images / max) * 100 : 0}%` }} />
            </span>
          </li>
        ))}
      </ul>

      <p className="mt-4 text-xs text-muted">
        Images collected and labelled by the team, then used to train the model. In the federated setup each member&apos;s
        share maps to a client that trains on its own images. Counts grow as members add images.
      </p>
    </section>
  );
}
