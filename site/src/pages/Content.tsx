import * as React from "react";
import { ArrowRight, Ban, CheckCircle2, FileWarning, Wrench } from "lucide-react";
import { reviewContent, SAMPLE_COPY, type Audience, type Severity } from "@/lib/engines/contentCompliance";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/input";
import { EngineBadge, PageHeader, Section } from "@/components/shared";
import { cn } from "@/lib/utils";

const SEV: Record<Severity, { label: string; cls: string; icon: typeof Ban }> = {
  block: { label: "Must remove", cls: "border-danger/30 bg-danger/5 text-danger", icon: Ban },
  fix: { label: "Must fix", cls: "border-warning/30 bg-warning/5 text-warning", icon: Wrench },
  warn: { label: "Check", cls: "border-border bg-muted text-muted-foreground", icon: FileWarning },
};

export default function ContentPage() {
  const [text, setText] = React.useState(SAMPLE_COPY.risky);
  const [audience, setAudience] = React.useState<Audience>("retail");
  const review = React.useMemo(() => reviewContent(text, audience), [text, audience]);
  const statusMeta = {
    blocked: { label: "Blocked before review", cls: "text-danger" },
    needs_changes: { label: "Needs changes", cls: "text-warning" },
    ready_for_review: { label: "Ready for human approval", cls: "text-success" },
  }[review.status];

  return (
    <div>
      <PageHeader eyebrow="Sales enablement & marketing" title="Pre-review fund marketing before it reaches compliance"
        description={<>Screens draft copy for promissory language, return forecasts, missing disclosures, <b>performance figures that don't match published data</b>, and <b>third-party ratings the firm isn't licensed to distribute</b>. Mechanical errors are caught before the compliance principal reviews. Final approval always stays human.</>}>
        <EngineBadge kind="deterministic" />
      </PageHeader>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Draft copy" right={
          <div className="flex gap-1.5">
            <Button size="sm" variant="outline" onClick={() => setText(SAMPLE_COPY.risky)}>Risky sample</Button>
            <Button size="sm" variant="outline" onClick={() => setText(SAMPLE_COPY.clean)}>Clean sample</Button>
          </div>}>
          <Textarea aria-label="Draft marketing copy" rows={9} value={text} onChange={(e) => setText(e.target.value)} className="text-[14px]" />
          <div className="mt-3 flex items-center gap-2 text-xs">
            <span className="text-muted-foreground">Audience</span>
            {(["retail", "institutional"] as Audience[]).map((a) => (
              <button key={a} onClick={() => setAudience(a)} aria-pressed={audience === a} className={cn("rounded-md border px-2.5 py-1 capitalize", audience === a && "border-foreground bg-primary text-primary-foreground")}>{a}</button>
            ))}
            <span className="ml-auto text-muted-foreground">Checks update as you type</span>
          </div>
        </Section>

        <Section title="Pre-review result" right={<span className={cn("text-[13px] font-semibold", statusMeta.cls)}>{statusMeta.label}</span>}>
          {review.findings.length ? (
            <ul className="space-y-2">
              {review.findings.map((f, i) => {
                const S = SEV[f.severity];
                return (
                  <li key={i} className={cn("rounded-md border px-3 py-2", S.cls)}>
                    <p className="flex items-center gap-1.5 text-[13px] font-medium"><S.icon className="size-3.5" />{S.label} · <span className="font-mono text-[11px]">{f.code}</span></p>
                    <p className="mt-0.5 text-[13px] text-foreground">{f.message}</p>
                    {f.excerpt && <p className="mt-0.5 text-xs text-muted-foreground">Found: “{f.excerpt}”</p>}
                    {f.suggestion && <p className="mt-0.5 text-xs text-muted-foreground">→ {f.suggestion}</p>}
                  </li>
                );
              })}
            </ul>
          ) : <p className="flex items-center gap-2 text-[13px] text-success"><CheckCircle2 className="size-4" />No mechanical issues found. Sent to human review.</p>}
          <div className="mt-4 border-t pt-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Approval route ({audience})</p>
            <div className="mt-2 flex flex-wrap items-center gap-1 text-xs">
              {review.route.map((r, i) => <React.Fragment key={r}>{i > 0 && <ArrowRight className="size-3 text-muted-foreground" />}<Badge variant={r.includes("this check") ? "brand" : "outline"}>{r}</Badge></React.Fragment>)}
            </div>
            {review.fundsMentioned.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Funds detected: {review.fundsMentioned.join(", ")}. Figures are checked against published performance data.</p>}
          </div>
        </Section>
      </div>
    </div>
  );
}
