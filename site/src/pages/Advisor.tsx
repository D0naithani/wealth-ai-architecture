import * as React from "react";
import { Ban, CheckCircle2, Filter, Lock, Mail, Sparkles, Wrench } from "lucide-react";
import { ADVISORS } from "@/lib/data";
import { buildBrief, prioritise } from "@/lib/engines/advisorIntel";
import { Badge } from "@/components/ui/badge";
import { NativeSelect } from "@/components/ui/input";
import { Avatar, EngineBadge, PageHeader, Section, TryAs, useActingUser } from "@/components/shared";
import { cn } from "@/lib/utils";

const DECISION_STYLE = {
  allowed: { icon: CheckCircle2, cls: "text-success" },
  filtered: { icon: Filter, cls: "text-warning" },
  denied: { icon: Ban, cls: "text-danger" },
} as const;

export default function AdvisorPage() {
  const { user } = useActingUser();
  const ranked = React.useMemo(() => prioritise(user), [user]);
  const [selected, setSelected] = React.useState<string | null>(null);
  React.useEffect(() => setSelected(ranked[0]?.advisor.id ?? null), [ranked]);
  const brief = selected ? buildBrief(user, selected) : null;

  return (
    <div>
      <PageHeader eyebrow="Distribution · Advisor intelligence" title="Who should a wholesaler call this week, and what should they say?"
        description={<>The agent ranks financial advisors from CRM, sales and marketing signals, then builds a meeting brief by calling narrow tools. Each tool enforces <b>territory entitlements</b> and <b>data licensing</b> before returning anything. Switch “Acting as” to Priya (Northeast), Marcus (West) or Hannah (Compliance) to see the permissions change.</>}>
        <EngineBadge kind="deterministic" /><EngineBadge kind="simulated_ai" />
      </PageHeader>
      <div className="mb-4"><TryAs ids={["u_priya", "u_marcus", "u_hannah", "u_elena"]} /></div>

      {!ranked.length ? (
        <div className="rounded-lg border border-dashed p-8 text-center text-[13px] text-muted-foreground">
          <Lock className="mx-auto mb-2 size-5" />
          {user.name} ({user.title}) has no entitlement to intermediary advisor records. Switch “Acting as” to a wholesaler or compliance.
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
          <Section title="Priority list" description={`${ranked.length} advisors visible to ${user.name}`}>
            <ol className="-m-2 space-y-1">
              {ranked.map((p, i) => (
                <li key={p.advisor.id}>
                  <button onClick={() => setSelected(p.advisor.id)} className={cn("w-full rounded-md p-2 text-left transition-colors hover:bg-accent", selected === p.advisor.id && "bg-accent")}>
                    <div className="flex items-center gap-2">
                      <span className="w-4 font-mono text-[11px] text-muted-foreground">{i + 1}</span>
                      <Avatar name={p.advisor.name} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium">{p.advisor.name}</p>
                        <p className="truncate text-[11px] text-muted-foreground">{p.advisor.firm} · {p.advisor.city}</p>
                      </div>
                      <Badge variant={p.score >= 50 ? "danger" : p.score >= 30 ? "warning" : "outline"} className="tabular">{p.score}</Badge>
                    </div>
                    <p className="mt-1.5 pl-6 text-[11px] text-muted-foreground">{p.action}</p>
                  </button>
                </li>
              ))}
            </ol>
            <p className="mt-4 border-t pt-3 text-[11px] text-muted-foreground">Score = sum of explained signals: outflows, time since last meeting, engagement, matching research, product gaps, relationship size.</p>
          </Section>

          {brief && (
            <div className="space-y-4">
              {!brief.denied && (
                <Section title={`Why ${brief.advisor.name} ranks here`}>
                  <ul className="space-y-1.5 text-[13px]">
                    {ranked.find((p) => p.advisor.id === brief.advisor.id)?.signals.map((s) => (
                      <li key={s.label} className="flex items-start gap-2"><Badge variant="outline" className="mt-0.5 w-10 justify-center font-mono">+{s.points}</Badge>{s.label}</li>
                    ))}
                  </ul>
                </Section>
              )}

              <Section title="Agent tool calls" description="What the agent asked for, and what the permission layer returned"
                right={
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">Request brief for
                    <NativeSelect aria-label="Request brief for advisor" className="h-7 w-48 text-xs" value={selected ?? ""} onChange={(e) => setSelected(e.target.value)}>
                      {ADVISORS.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.territory})</option>)}
                    </NativeSelect>
                  </label>
                }>
                <div className="overflow-x-auto">
                  <table className="w-full text-[13px]">
                    <thead><tr className="border-b text-left text-[11px] text-muted-foreground"><th className="py-1.5 pr-3 font-medium">Tool</th><th className="pr-3 font-medium">Decision</th><th className="pr-3 font-medium">Rows</th><th className="font-medium">Policy note</th></tr></thead>
                    <tbody className="divide-y">
                      {brief.trace.map((t, i) => {
                        const S = DECISION_STYLE[t.decision];
                        return (
                          <tr key={i} className="align-top">
                            <td className="py-2 pr-3 font-mono text-xs"><Wrench className="mr-1 inline size-3 text-muted-foreground" />{t.tool}</td>
                            <td className={cn("pr-3 py-2 text-xs font-medium", S.cls)}><S.icon className="mr-1 inline size-3.5" />{t.decision}</td>
                            <td className="pr-3 py-2 tabular text-xs">{t.rows}</td>
                            <td className="py-2 text-xs text-muted-foreground">{t.note}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {brief.denied && <p className="mt-3 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-xs">Denied at the tool layer, so nothing was retrieved and nothing can leak into a draft. The model never sees these records.</p>}
              </Section>

              {!brief.denied && (
                <div className="grid gap-4 xl:grid-cols-2">
                  <Section title="Internal meeting brief" description="Every line cites the records it came from" right={<Badge variant="outline">Internal</Badge>}>
                    <ul className="space-y-2 text-[13px]">
                      {brief.briefLines.map((l, i) => (
                        <li key={i} className="leading-relaxed">
                          {l.text}{" "}
                          {l.sources.map((s) => <span key={s} className="ml-0.5 rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground">{brief.facts.find((f) => f.id === s)?.source ?? s}</span>)}
                        </li>
                      ))}
                    </ul>
                  </Section>
                  <Section title="Follow-up email draft" description="Outbound: only facts cleared for external use" right={<Badge variant="warning"><Sparkles /> Draft · human sends</Badge>}>
                    <p className="text-[11px] text-muted-foreground"><Mail className="mr-1 inline size-3" />Subject: <span className="text-foreground">{brief.email!.subject}</span></p>
                    <pre className="mt-2 whitespace-pre-wrap rounded-md bg-muted p-3 font-sans text-[13px] leading-relaxed">{brief.email!.body}</pre>
                    {brief.email!.excluded.length > 0 && (
                      <div className="mt-3 rounded-md border border-warning/30 bg-warning/5 px-3 py-2">
                        <p className="text-[11px] font-medium text-warning">Withheld from the outbound draft</p>
                        <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">{brief.email!.excluded.map((x) => <li key={x}>• {x}</li>)}</ul>
                      </div>
                    )}
                  </Section>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
