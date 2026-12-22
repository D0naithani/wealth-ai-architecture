import * as React from "react";
import { Cpu, FlaskConical } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { USERS, type User } from "@/lib/data";

// ---------- acting-as user ----------
const UserCtx = React.createContext<{ user: User; setUserId: (id: string) => void }>({ user: USERS[0], setUserId: () => {} });
export const useActingUser = () => React.useContext(UserCtx);
export function UserProvider({ children }: { children: React.ReactNode }) {
  const [id, setId] = React.useState(USERS[0].id);
  const user = USERS.find((u) => u.id === id)!;
  return <UserCtx.Provider value={{ user, setUserId: setId }}>{children}</UserCtx.Provider>;
}

// ---------- toasts ----------
const ToastCtx = React.createContext<(t: string) => void>(() => {});
export const useToast = () => React.useContext(ToastCtx);
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<{ id: number; text: string }[]>([]);
  const push = React.useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setItems((t) => [...t, { id, text }]);
    setTimeout(() => setItems((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex flex-col gap-2" aria-live="polite">
        {items.map((t) => <div key={t.id} role="status" className="animate-fade-up rounded-lg border bg-popover px-3.5 py-2.5 text-[13px] shadow-lg">{t.text}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------- layout bits ----------
export function PageHeader({ eyebrow, title, description, children }: { eyebrow: string; title: string; description: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-6 animate-fade-up">
      <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-brand">{eyebrow}</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight">{title}</h1>
      <div className="mt-1.5 max-w-3xl text-[13px] leading-relaxed text-muted-foreground">{description}</div>
      {children && <div className="mt-3 flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function EngineBadge({ kind }: { kind: "deterministic" | "simulated_ai" }) {
  return kind === "deterministic"
    ? <Badge variant="outline"><Cpu /> Deterministic rules · no AI model in this decision</Badge>
    : <Badge variant="warning"><FlaskConical /> Simulated AI drafting · template over retrieved facts</Badge>;
}

export function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: string; tone?: "danger" | "warning" | "success" }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-xl font-semibold tabular tracking-tight", tone === "danger" && "text-danger", tone === "warning" && "text-warning", tone === "success" && "text-success")}>{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function Avatar({ name, size = 22, hue }: { name: string; size?: number; hue?: number }) {
  const initials = name.replace(/\(.*\)|Dr\.\s/g, "").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const h = hue ?? [...name].reduce((s, c) => s + c.charCodeAt(0), 0) % 360;
  return <span className="inline-flex shrink-0 items-center justify-center rounded-full text-[9px] font-semibold text-white" style={{ width: size, height: size, background: `hsl(${h} 42% 50%)` }}>{initials}</span>;
}

export function Section({ title, description, right, children, className }: { title: string; description?: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-lg border bg-card", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b px-5 py-3">
        <div><h2 className="text-[13px] font-semibold tracking-tight">{title}</h2>{description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}</div>
        {right}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

export const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** One-click persona switch, so demos don't depend on finding the header dropdown. */
export function TryAs({ ids, label = "Try as" }: { ids: string[]; label?: string }) {
  const { user, setUserId } = useActingUser();
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="text-muted-foreground">{label}:</span>
      {ids.map((id) => {
        const u = USERS.find((x) => x.id === id)!;
        return (
          <button key={id} onClick={() => setUserId(id)} aria-pressed={user.id === id}
            className={cn("flex items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-2.5 transition-colors hover:bg-accent", user.id === id && "border-brand bg-brand-soft text-brand")}>
            <Avatar name={u.name} size={18} />{u.name.split(" ")[0]} · {u.title.replace(/, .*/, "")}
          </button>
        );
      })}
    </div>
  );
}
export const money2 = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
