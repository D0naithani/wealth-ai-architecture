import { Link } from "react-router-dom";
import { ArrowUpRight, CheckCircle2, GitBranch, Network, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { FIRM } from "@/lib/data";
import { PRINCIPLES, REPO_URL, TOOLS } from "@/lib/content";

export default function Home() {
  return (
    <div>
      <section className="animate-fade-up pb-8 pt-2">
        <Badge variant="outline" className="mb-4">Architecture case study · fictional firm · working demos</Badge>
        <h1 className="max-w-4xl text-3xl font-semibold tracking-tight sm:text-4xl">AI and data architecture for an asset & wealth manager, from L2 blueprint to working controls.</h1>
        <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-muted-foreground">
          {FIRM.name} is an invented ${FIRM.aumBillions}bn manager with institutional, intermediary and private wealth businesses. Five capabilities are designed end to end below, each with a working demo, the key design decision and the option it rejected.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Link to="/architecture" className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-[13px] font-medium text-primary-foreground"><Network className="size-3.5" /> Target architecture</Link>
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[13px] font-medium hover:bg-accent"><GitBranch className="size-3.5" /> Blueprints, L4 designs & code</a>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {TOOLS.map((t, i) => (
          <Link key={t.to} to={t.to} style={{ animationDelay: `${i * 50}ms` }} className="group flex animate-fade-up flex-col rounded-xl border bg-card p-5 transition-all hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-md">
            <div className="flex items-center justify-between"><Badge variant="brand">{t.area}</Badge><span className="font-mono text-[11px] text-muted-foreground">{t.n}</span></div>
            <h2 className="mt-3 text-[15px] font-semibold tracking-tight">{t.title}</h2>
            <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{t.problem}</p>
            <div className="mt-3 space-y-1.5 border-t pt-3 text-xs">
              <p className="flex gap-1.5"><CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" /><span><b>Decision:</b> {t.decision}</span></p>
              <p className="flex gap-1.5 text-muted-foreground"><XCircle className="mt-0.5 size-3.5 shrink-0 text-danger" /><span><b>Rejected:</b> {t.rejected}</span></p>
            </div>
            <span className="mt-4 inline-flex items-center gap-1 text-[13px] font-medium text-brand">Open demo <ArrowUpRight className="size-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" /></span>
          </Link>
        ))}
      </section>

      <section className="mt-8 rounded-xl border bg-subtle p-5">
        <h2 className="text-[13px] font-semibold">Design principles</h2>
        <div className="mt-3 grid gap-3 text-[13px] sm:grid-cols-2 lg:grid-cols-3">
          {PRINCIPLES.map(([h, p]) => <div key={h}><p className="font-medium">{h}</p><p className="mt-0.5 text-muted-foreground">{p}</p></div>)}
        </div>
      </section>
    </div>
  );
}
