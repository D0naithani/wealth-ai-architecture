import * as React from "react";
import { NavLink, Route, Routes, Link } from "react-router-dom";
import { Boxes, Users, ShieldCheck, FileSearch, FileBarChart, Moon, Sun, Network, UserCheck } from "lucide-react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { NativeSelect } from "@/components/ui/input";
import { ToastProvider, UserProvider, useActingUser } from "@/components/shared";
import { USERS } from "@/lib/data";
import { cn } from "@/lib/utils";
import Home from "@/pages/Home";
import AdvisorPage from "@/pages/Advisor";
import SentinelPage from "@/pages/Sentinel";
import RiskPage from "@/pages/Risk";
import ContentPage from "@/pages/Content";
import ReportingPage from "@/pages/Reporting";
import ArchitecturePage from "@/pages/Architecture";

export const NAV = [
  { to: "/advisor", label: "Advisor Intelligence", short: "Advisor", icon: Users },
  { to: "/sentinel", label: "Sentinel Pre-Trade", short: "Sentinel", icon: ShieldCheck },
  { to: "/risk", label: "Client Risk & Cases", short: "Risk & Cases", icon: UserCheck },
  { to: "/content", label: "Content Compliance", short: "Content", icon: FileSearch },
  { to: "/reporting", label: "Client Reporting", short: "Reporting", icon: FileBarChart },
  { to: "/architecture", label: "Architecture", short: "Architecture", icon: Network },
];

function ActingAs() {
  const { user, setUserId } = useActingUser();
  return (
    <label className="flex items-center gap-2 text-xs text-muted-foreground">
      <span className="hidden lg:inline">Acting as</span>
      <NativeSelect aria-label="Acting as" className="h-7 w-[220px] text-xs" value={user.id} onChange={(e) => setUserId(e.target.value)}>
        {USERS.map((u) => <option key={u.id} value={u.id}>{u.name} · {u.title}</option>)}
      </NativeSelect>
    </label>
  );
}

function ThemeToggle() {
  const [dark, setDark] = React.useState(() => document.documentElement.classList.contains("dark"));
  return (
    <button aria-label="Toggle theme" className="rounded-md p-1.5 text-muted-foreground hover:bg-accent" onClick={() => {
      const next = !dark; setDark(next); document.documentElement.classList.toggle("dark", next);
      try { localStorage.setItem("theme", next ? "dark" : "light"); } catch { /* storage unavailable */ }
    }}>{dark ? <Sun className="size-4" /> : <Moon className="size-4" />}</button>
  );
}

export default function App() {
  return (
    <TooltipProvider>
      <ToastProvider>
        <UserProvider>
          <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur-md">
            <div className="mx-auto flex h-12 max-w-7xl items-center gap-3 px-4 sm:px-6">
              <Link to="/" className="flex shrink-0 items-center gap-2 text-[13px] font-semibold tracking-tight">
                <span className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground"><Boxes className="size-3.5" /></span>
                <span className="hidden sm:inline">Larkspur · AI Architecture</span>
              </Link>
              <div className="flex-1" />
              <ActingAs />
              <ThemeToggle />
            </div>
            <nav className="mx-auto flex max-w-7xl gap-0.5 overflow-x-auto px-3 pb-2 sm:px-5">
              {NAV.map((n) => (
                <NavLink key={n.to} to={n.to} className={({ isActive }) => cn("flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-[13px] text-muted-foreground hover:bg-accent hover:text-foreground", isActive && "bg-accent font-medium text-foreground")}>
                  <n.icon className="size-3.5" /> {n.label}
                </NavLink>
              ))}
            </nav>
          </header>
          <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/advisor" element={<AdvisorPage />} />
              <Route path="/sentinel" element={<SentinelPage />} />
              <Route path="/risk" element={<RiskPage />} />
              <Route path="/content" element={<ContentPage />} />
              <Route path="/reporting" element={<ReportingPage />} />
              <Route path="/architecture" element={<ArchitecturePage />} />
              <Route path="*" element={<Home />} />
            </Routes>
          </main>
          <footer className="mx-auto max-w-7xl px-4 pb-8 text-[11px] text-muted-foreground sm:px-6">
            Larkspur Investment Partners and every person, client, fund and figure on this site are fictional. Demos run entirely in your browser.
          </footer>
        </UserProvider>
      </ToastProvider>
    </TooltipProvider>
  );
}
