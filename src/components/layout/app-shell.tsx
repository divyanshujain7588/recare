"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarDays,
  ClipboardList,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Pill,
  Settings,
  Users,
  CalendarClock,
  CalendarCheck2,
  Receipt,
  Stethoscope,
  MessageSquare,
  BarChart3,
  Bell,
  Plus,
  UserPlus,
  CalendarPlus,
  ListPlus,
  Home,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { initials } from "@/lib/format";
import { logoutAction } from "@/server/actions/auth";
import { Logo } from "./logo";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const ICONS = {
  dashboard: LayoutDashboard,
  patients: Users,
  appointments: CalendarDays,
  queue: ListOrdered,
  settings: Settings,
  prescriptions: Pill,
  availability: CalendarClock,
  records: ClipboardList,
  billing: Receipt,
  followups: CalendarCheck2,
  consult: Stethoscope,
  inbox: MessageSquare,
  reports: BarChart3,
  notifications: Bell,
  home: Home,
  addPatient: UserPlus,
  book: CalendarPlus,
  walkIn: ListPlus,
} satisfies Record<string, LucideIcon>;

export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; badge?: string };
/** Phone bottom bar: the 3–4 places used all day. Everything else stays in the ☰ menu. */
export type MobileTab = { href: string; label: string; icon: keyof typeof ICONS };
/** Actions behind the round "+" button in the phone bottom bar. */
export type QuickAction = { href: string; label: string; description: string; icon: keyof typeof ICONS };

type Props = {
  nav: NavItem[];
  mobileTabs?: MobileTab[];
  quickActions?: QuickAction[];
  panelLabel: string;
  user: { name: string; email: string; roleLabel: string; clinicName: string };
  children: React.ReactNode;
};

const STORAGE_KEY = "recare.sidebar.collapsed";

function NavLinks({ nav, collapsed, onNavigate }: { nav: NavItem[]; collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-0.5" aria-label="Main">
      {nav.map((item) => {
        const Icon = ICONS[item.icon];
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        const link = (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-9 items-center gap-3 rounded-md px-2.5 text-sm font-medium text-sidebar-foreground transition-colors hover:bg-muted",
              active && "bg-sidebar-accent text-sidebar-accent-foreground hover:bg-sidebar-accent",
              collapsed && "justify-center px-0",
            )}
          >
            <Icon className="size-4 shrink-0" />
            {collapsed ? <span className="sr-only">{item.label}</span> : <span className="flex-1 truncate">{item.label}</span>}
            {!collapsed && item.badge ? (
              <span className="min-w-5 rounded-full bg-primary px-1.5 py-0.5 text-center text-[10px] font-semibold text-primary-foreground tabular-nums">
                {item.badge}
              </span>
            ) : null}
          </Link>
        );
        return collapsed ? (
          <Tooltip key={item.href}>
            <TooltipTrigger asChild>{link}</TooltipTrigger>
            <TooltipContent side="right">{item.label}</TooltipContent>
          </Tooltip>
        ) : (
          link
        );
      })}
    </nav>
  );
}

function UserMenu({ user }: { user: Props["user"] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 gap-2 px-1.5">
          <span className="flex size-7 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground">
            {initials(user.name)}
          </span>
          <span className="hidden text-left sm:block">
            <span className="block text-sm leading-tight font-medium">{user.name}</span>
            <span className="block text-xs leading-tight text-muted-foreground">{user.roleLabel}</span>
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="font-normal">
          <p className="text-sm font-medium text-foreground">{user.name}</p>
          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <form action={logoutAction}>
          <DropdownMenuItem asChild>
            <button type="submit" className="w-full">
              <LogOut />
              Sign out
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}


function MobileTabBar({ tabs, actions }: { tabs: MobileTab[]; actions: QuickAction[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const tab = (t: MobileTab) => {
    const Icon = ICONS[t.icon];
    const active = isActive(t.href);
    return (
      <Link
        key={t.href}
        href={t.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium text-muted-foreground transition-colors",
          active && "text-primary",
        )}
      >
        <Icon className={cn("size-5", active && "stroke-[2.25]")} />
        <span className="max-w-full truncate">{t.label}</span>
      </Link>
    );
  };
  const half = Math.ceil(tabs.length / 2);
  return (
    <>
      <nav
        aria-label="Quick navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-card/85 md:hidden"
      >
        <div
          className="mx-auto grid max-w-md items-end"
          style={{ gridTemplateColumns: `repeat(${tabs.length + (actions.length ? 1 : 0)}, minmax(0, 1fr))` }}
        >
          {actions.length ? tabs.slice(0, half).map(tab) : tabs.map(tab)}
          {actions.length ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setOpen(true)}
                aria-label="New"
                className="-mt-5 mb-1.5 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-4 ring-card transition-transform active:scale-95"
              >
                <Plus className="size-6" />
              </button>
            </div>
          ) : null}
          {actions.length ? tabs.slice(half).map(tab) : null}
        </div>
      </nav>
      {actions.length ? (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="bottom" className="rounded-t-2xl px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <SheetTitle className="px-1 pt-3 text-base">New</SheetTitle>
            <div className="grid gap-2 pt-2">
              {actions.map((a) => {
                const Icon = ICONS[a.icon];
                return (
                  <Link
                    key={a.href}
                    href={a.href}
                    onClick={() => setOpen(false)}
                    className="flex items-center gap-3 rounded-xl border p-3 transition-colors hover:bg-accent active:bg-accent"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-primary">
                      <Icon className="size-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{a.label}</span>
                      <span className="block text-xs text-muted-foreground">{a.description}</span>
                    </span>
                  </Link>
                );
              })}
            </div>
          </SheetContent>
        </Sheet>
      ) : null}
    </>
  );
}

export function AppShell({ nav, mobileTabs = [], quickActions = [], panelLabel, user, children }: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore a per-device preference after hydration
      setCollapsed(window.localStorage.getItem(STORAGE_KEY) === "1");
    } catch {
      /* storage unavailable: keep default */
    }
  }, []);

  const toggle = () => {
    setCollapsed((c) => {
      try {
        window.localStorage.setItem(STORAGE_KEY, c ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !c;
    });
  };

  return (
    <div className="flex min-h-screen">
      {/* Desktop and tablet sidebar */}
      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 flex-col border-r bg-sidebar transition-[width] duration-200 md:flex",
          collapsed ? "w-16" : "w-60",
        )}
      >
        <div className={cn("flex h-14 items-center border-b px-4", collapsed && "justify-center px-0")}>
          <Logo compact={collapsed} />
        </div>
        {!collapsed ? (
          <div className="px-4 pt-4 pb-2">
            <p className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">{panelLabel}</p>
            <p className="truncate text-sm font-medium">{user.clinicName}</p>
          </div>
        ) : null}
        <div className={cn("flex-1 overflow-y-auto px-3 py-2", collapsed && "px-2 pt-4")}>
          <NavLinks nav={nav} collapsed={collapsed} />
        </div>
        <div className={cn("border-t p-3", collapsed && "flex justify-center px-2")}>
          <Button
            variant="ghost"
            size={collapsed ? "icon" : "default"}
            className={cn(!collapsed && "w-full justify-start gap-3 px-2.5 text-muted-foreground")}
            onClick={toggle}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            {collapsed ? null : "Collapse"}
          </Button>
        </div>
      </aside>

      {/* Mobile sidebar */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 p-0">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <div className="flex h-14 items-center border-b px-4">
            <Logo />
          </div>
          <div className="px-4 pt-4 pb-2">
            <p className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">{panelLabel}</p>
            <p className="truncate text-sm font-medium">{user.clinicName}</p>
          </div>
          <div className="px-3 py-2">
            <NavLinks nav={nav} collapsed={false} onNavigate={() => setMobileOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-card/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-card/80 md:px-6">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <Menu />
          </Button>
          <div className="md:hidden">
            <Logo compact />
          </div>
          <div className="hidden min-w-0 md:block">
            <p className="truncate text-sm text-muted-foreground">{user.clinicName}</p>
          </div>
          <div className="ml-auto">
            <UserMenu user={user} />
          </div>
        </header>
        <main className={cn("mx-auto w-full max-w-[1400px] flex-1 px-4 py-5 md:px-6 md:py-6 lg:px-8", mobileTabs.length && "pb-28 md:pb-6")}>
          {children}
        </main>
      </div>
      {mobileTabs.length ? <MobileTabBar tabs={mobileTabs} actions={quickActions} /> : null}
    </div>
  );
}
