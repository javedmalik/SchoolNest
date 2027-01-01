"use client";
import { useEffect, useState, type ReactNode } from "react";
import { IconSchool, IconLayoutDashboard, IconChartBar, IconUsers, IconCalendarCheck, IconWallet,
  IconBook, IconListDetails, IconBus, IconSettings, IconMessageCircle, IconMenu2, IconMoon,
  IconSun, IconChevronDown, IconChevronsLeft, IconChevronsRight, IconUserCircle, IconAdjustments,
  IconBriefcase, IconFileAnalytics, IconBuilding, IconLibrary } from "@tabler/icons-react";
import { Drawer } from "./drawer";
import { ThemeControls, usePreviewTheme } from "./theme-controls";
import { Panel, StatusBadge } from "./ui";

const sections = [
  { label: "Main", items: [
    { name: "Overview", icon: IconLayoutDashboard, target: "overview", detail: "" },
    { name: "Analytics", icon: IconChartBar, target: "analytics", detail: "" },
    { name: "Admissions", icon: IconListDetails, target: "records", detail: "" },
  ] },
  { label: "School management", items: [
    { name: "Students", icon: IconSchool, target: "", detail: "Student profiles, enrolment and school records." },
    { name: "Parents & guardians", icon: IconUsers, target: "", detail: "Guardian relationships, contacts and parent access." },
    { name: "Teachers", icon: IconUsers, target: "", detail: "Teacher profiles, assignments and timetables." },
    { name: "Academics", icon: IconBook, target: "", detail: "Classes, sections, subjects, curriculum and examinations." },
    { name: "Attendance", icon: IconCalendarCheck, target: "", detail: "Daily attendance, offline capture and verified synchronization." },
    { name: "Library", icon: IconLibrary, target: "", detail: "Library catalogues, lending and returns." },
    { name: "Transport", icon: IconBus, target: "", detail: "Routes, vehicles and authorized active-trip tracking." },
  ] },
  { label: "Administration", items: [
    { name: "Human resources", icon: IconBriefcase, target: "", detail: "Staff records, leave and payroll workflows." },
    { name: "Finance & fees", icon: IconWallet, target: "", detail: "Fee schedules, payments and reconciliation." },
    { name: "Communication", icon: IconMessageCircle, target: "", detail: "Notices, messaging and notifications." },
    { name: "Reports", icon: IconFileAnalytics, target: "", detail: "School-level reporting and authorized exports." },
    { name: "School settings", icon: IconBuilding, target: "", detail: "School settings, academic years and administration." },
    { name: "Access management", icon: IconSettings, target: "", detail: "Authorized users, roles and school memberships." },
  ] },
] as const;
type MenuItem = typeof sections[number]["items"][number];

function Navigation({ selected, onSelect, mobile = false }: { selected: string; onSelect: (item: MenuItem) => void; mobile?: boolean }) {
  const [closed, setClosed] = useState<string[]>([]);
  return <nav aria-label={mobile ? "Mobile school navigation" : "School navigation"}>
    {sections.map(group => <div key={group.label} className="nav-group">
      <button type="button" className="nav-group-heading" aria-expanded={!closed.includes(group.label)}
        onClick={() => setClosed(previous => previous.includes(group.label) ? previous.filter(label => label !== group.label) : [...previous, group.label])}>
        <span>{group.label}</span><IconChevronDown size={14} aria-hidden className={closed.includes(group.label) ? "group-closed" : ""} />
      </button>
      {!closed.includes(group.label) && group.items.map(item => <button type="button" key={item.name} className="nav-link"
        aria-current={selected === item.name ? "page" : undefined} title={item.name} onClick={() => onSelect(item)}>
        <item.icon size={18} aria-hidden /><span className="nav-text">{item.name}</span>
      </button>)}
    </div>)}
  </nav>;
}
function Brand() { return <div className="brand"><span className="brand-mark"><IconSchool size={23} aria-hidden /></span><span className="brand-name">School Nest</span></div>; }

export function ApplicationShell({ children }: { children: ReactNode }) {
  const { theme, update, effectiveMode } = usePreviewTheme();
  const [drawer, setDrawer] = useState<"navigation" | "theme" | null>(null);
  const [selected, setSelected] = useState<MenuItem>(sections[0].items[0]);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 901px)");
    const onResize = (event: MediaQueryListEvent) => { if (event.matches) setDrawer(value => value === "navigation" ? null : value); };
    media.addEventListener("change", onResize);
    return () => media.removeEventListener("change", onResize);
  }, []);
  useEffect(() => {
    if (!selected.target) {
      document.getElementById("module-title")?.focus();
    } else {
      document.getElementById(selected.target)?.scrollIntoView({ block: "start" });
    }
  }, [selected]);
  function select(item: MenuItem) { setSelected(item); setDrawer(null); if (item.name === selected.name && item.target) document.getElementById(item.target)?.scrollIntoView({ block: "start" }); }
  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    <div className="shell">
      <aside className="sidebar desktop-sidebar">
        <div className="sidebar-brand"><Brand /></div>
        <div className="school-label"><IconSchool size={18} aria-hidden /><span className="nav-text">Demo School</span></div>
        <Navigation selected={selected.name} onSelect={select} /><a className="nav-link" href="/components"><IconAdjustments size={18}/><span className="nav-text">UI library</span></a>
      </aside>
      <div className="shell-content">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button desktop-toggle" type="button" aria-label={theme.mini ? "Expand sidebar" : "Collapse sidebar"} aria-pressed={theme.mini} onClick={() => update({ mini: !theme.mini })}>
              {theme.mini ? <IconChevronsRight size={20} aria-hidden /> : <IconChevronsLeft size={20} aria-hidden />}
            </button>
            <button className="icon-button mobile-toggle" type="button" aria-label="Open navigation" aria-haspopup="dialog" aria-expanded={drawer === "navigation"} aria-controls="navigation-drawer" onClick={() => setDrawer("navigation")}><IconMenu2 size={21} aria-hidden /></button>
            <div className="mobile-brand"><Brand /></div>
            <span className="header-context">School administration</span>
          </div>
          <div className="topbar-right">
            <span className="academic-year">Academic year 2026–27</span>
            <button className="icon-button" type="button" aria-label={effectiveMode === "dark" ? "Switch to light mode" : "Switch to dark mode"} onClick={() => update({ mode: effectiveMode === "dark" ? "light" : "dark" })}>
              {effectiveMode === "dark" ? <IconSun size={19} aria-hidden /> : <IconMoon size={19} aria-hidden />}
            </button>
            <button className="icon-button" type="button" aria-label="Theme settings" aria-haspopup="dialog" aria-controls="theme-drawer" aria-expanded={drawer === "theme"} onClick={() => setDrawer("theme")}><IconAdjustments size={20} aria-hidden /></button>
            <a className="nav-link" href="/sign-in" style={{width:"auto"}}>Sign in (test)</a><span className="preview-user" title="Synthetic preview, not authenticated"><IconUserCircle size={25} aria-hidden /><span>Preview</span></span>
          </div>
        </header>
        <main id="main" tabIndex={-1}>
          {selected.target ? children : <Panel>
            <div className="flex flex-wrap justify-between items-center gap-2 mb-4"><h1 id="module-title" tabIndex={-1} className="text-xl font-bold">{selected.name}</h1><StatusBadge tone="info">Not connected to API</StatusBadge></div>
            <p className="mb-3">{selected.detail}</p><p className="text-muted mb-5">This navigation entry is reserved for a future authorized module. No live records or operations are available in this preview.</p>
            <button type="button" className="primary-button" onClick={() => select(sections[0].items[0])}>Back to overview</button>
          </Panel>}
        </main>
      </div>
    </div>
    <Drawer id="navigation-drawer" open={drawer === "navigation"} title="School Nest" edge="left" onClose={() => setDrawer(value => value === "navigation" ? null : value)}>
      <div className="mobile-nav"><div className="school-label"><IconSchool size={18} aria-hidden />Demo School</div><Navigation selected={selected.name} onSelect={select} mobile /></div>
    </Drawer>
    <Drawer id="theme-drawer" open={drawer === "theme"} title="Theme settings" edge="right" onClose={() => setDrawer(value => value === "theme" ? null : value)}>
      <ThemeControls theme={theme} update={update} />
    </Drawer>
  </>;
}
