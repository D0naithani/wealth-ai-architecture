import { ExternalLink } from "lucide-react";
import { ArchitectureMap } from "@/components/ArchitectureMap";
import { Badge } from "@/components/ui/badge";
import { PageHeader, Section } from "@/components/shared";
import { REPO_URL, TOOLS } from "@/lib/content";

const DOCS = [
  ["Current state & gap analysis", "docs/01-current-state-and-gap-analysis.md"],
  ["L2 target architecture", "docs/02-l2-target-architecture.md"],
  ["L4 · Advisor intelligence", "docs/03-l4-advisor-intelligence.md"],
  ["L4 · Sentinel pre-trade market abuse controls", "docs/04-l4-sentinel-pre-trade.md"],
  ["L4 · Client risk rating & cases", "docs/05-l4-client-risk-and-cases.md"],
  ["Roadmap, resources & cost", "docs/06-roadmap-and-cost.md"],
  ["Risk register", "docs/07-risk-register.md"],
  ["Decision records", "docs/decisions/"],
];

const SOURCING = [
  ["CRM, case queues, approvals", "Configure", "Salesforce Financial Services Cloud (already licensed)"],
  ["Analytics data & governed views", "Reuse", "Snowflake; new secure views per tool"],
  ["Internal assistant surface", "Configure", "Copilot Studio in Teams over the same MCP tools"],
  ["Foundation model", "Buy", "Claude via AWS Bedrock (region pinning, no training on data)"],
  ["Tool gateway & entitlements", "Build", "Small MCP service; the firm's differentiating control layer"],
  ["Pre-trade checks (Sentinel)", "Build", "Firm-specific abuse, PAD and mandate logic needing live control-room data; broker limits stay authoritative"],
  ["Marketing review workflow", "Configure", "Existing Marketo/Adobe approvals; pre-review rules added as a step"],
  ["Attribution", "Reuse / build", "Existing performance system feeds; thin verifier service added"],
];

export default function ArchitecturePage() {
  return (
    <div>
      <PageHeader eyebrow="L2 target architecture" title="How the five capabilities fit one platform"
        description="Experience stays where people already work (Salesforce, Teams, the OMS). A thin AI layer calls tools through an MCP gateway that enforces entitlements, licensing and audit. Decisions that must be certain run in deterministic services. Data stays governed in Snowflake.">
        <a href={`${REPO_URL}/tree/main/docs`} target="_blank" rel="noreferrer"><Badge variant="brand"><ExternalLink /> Full blueprint & L4 designs on GitHub</Badge></a>
      </PageHeader>

      <Section title="Logical view" description="Each component is coloured by sourcing decision">
        <ArchitectureMap />
      </Section>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Section title="Reuse, configure, buy or build">
          <table className="w-full text-[13px]">
            <tbody className="divide-y">
              {SOURCING.map(([cap, how, why]) => (
                <tr key={cap} className="align-top"><td className="py-2 pr-3 font-medium">{cap}</td><td className="py-2 pr-3"><Badge variant={how === "Build" ? "brand" : how === "Buy" ? "warning" : "outline"}>{how}</Badge></td><td className="py-2 text-xs text-muted-foreground">{why}</td></tr>
              ))}
            </tbody>
          </table>
        </Section>
        <Section title="Key decisions and the options rejected">
          <ul className="space-y-3 text-[13px]">
            {TOOLS.map((t) => (
              <li key={t.to}><p className="font-medium">{t.title}</p><p className="text-muted-foreground"><b className="text-foreground">Chose:</b> {t.decision}</p><p className="text-muted-foreground"><b className="text-foreground">Rejected:</b> {t.rejected}</p></li>
            ))}
          </ul>
        </Section>
      </div>

      <Section title="Documents" className="mt-4">
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {DOCS.map(([label, path]) => (
            <li key={path}><a href={`${REPO_URL}/blob/main/${path}`} target="_blank" rel="noreferrer" className="flex items-center justify-between rounded-md border px-3 py-2 text-[13px] hover:bg-accent">{label}<ExternalLink className="size-3.5 text-muted-foreground" /></a></li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
