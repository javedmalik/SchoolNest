import { IconSchool, IconUsers, IconCalendarCheck, IconWallet } from "@tabler/icons-react";
import { ApplicationShell } from "../components/application-shell";
import { Panel, StatusBadge } from "../components/ui";
import { StudentPreview } from "../components/student-preview";

const stats = [
  { label: "Students", value: "2,450", note: "2,421 active", icon: IconSchool, color: "var(--sn-primary-ink)", background: "var(--sn-primary-soft)" },
  { label: "Teachers", value: "128", note: "124 active", icon: IconUsers, color: "var(--sn-info)", background: "var(--sn-info-soft)" },
  { label: "Attendance", value: "96.4%", note: "Today", icon: IconCalendarCheck, color: "var(--sn-success-text)", background: "var(--sn-success-soft)" },
  { label: "Fees collected", value: "₹18.5L", note: "This month", icon: IconWallet, color: "var(--sn-warning-text)", background: "var(--sn-warning-soft)" },
];

export default function Home() {
  return (
    <ApplicationShell>
            <div id="overview" className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div><h1 className="text-xl font-bold">Admin dashboard</h1><p className="mt-1 text-muted">Design preview · synthetic data only</p></div>
              <StatusBadge tone="info">Not connected to API</StatusBadge>
            </div>
            <section className="mb-4 rounded-md welcome-banner px-5 py-5 text-white">
              <h2 className="text-lg font-semibold">Welcome to School Nest</h2>
              <p className="mt-1 text-[#dde4f8]">School operations overview</p>
            </section>
            <div className="card-grid mb-4">
              {stats.map(({ label, value, note, icon: Icon, color, background }) => (
                <Panel key={label}>
                  <div className="flex items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md" style={{background,color}}><Icon size={23} aria-hidden /></span>
                    <div className="min-w-0"><p className="text-muted">{label}</p><p className="text-2xl font-bold tabular-nums">{value}</p></div>
                  </div>
                  <p className="mt-3 border-t border-line pt-2 text-muted">{note}</p>
                </Panel>
              ))}
            </div>
            <div id="analytics" className="content-grid mb-4">
              <Panel>
                <h2 className="mb-4 text-sm font-semibold">Fee collection</h2>
                <div className="grid h-44 grid-cols-6 items-end gap-3" aria-label="Illustrative fee collection, July to December" role="img">
                  {([["Jul",52],["Aug",63],["Sep",57],["Oct",91],["Nov",72],["Dec",83]] as const).map(([month,percent]) => (
                    <div key={month} className="flex h-full flex-col justify-end gap-2 text-center">
                      <div className="mx-auto w-3/5 rounded-t-sm bg-primary" style={{height: percent + "%"}} />
                      <span className="text-muted">{month}</span>
                    </div>
                  ))}
                </div>
              </Panel>
              <Panel>
                <h2 className="text-sm font-semibold">Today's attendance</h2>
                <div className="my-4 flex flex-wrap items-center justify-center gap-6">
                  <div className="grid h-32 w-32 place-items-center rounded-full" style={{background:"conic-gradient(var(--sn-success) 0% 96.4%, var(--sn-border) 96.4% 100%)"}} role="img" aria-label="96.4 percent present">
                    <div className="grid h-25 w-25 place-items-center rounded-full bg-surface"><span className="text-xl font-bold">96.4%</span></div>
                  </div>
                  <div className="grid gap-2"><span><span className="mr-2 inline-block h-2 w-2 rounded-full bg-[#1abe17]" />Present 2,362</span><span><span className="mr-2 inline-block h-2 w-2 rounded-full bg-line" />Absent 88</span></div>
                </div>
              </Panel>
            </div>
            <div className="content-grid mb-4">
              <Panel>
                <div className="flex justify-between items-center gap-2 mb-3"><h2 className="text-sm font-semibold">Upcoming schedule</h2><span className="text-muted">Demo · Jan 2027</span></div>
                <div className="grid gap-3">
                  {([["04", "Mon", "Staff planning meeting", "09:00 AM · Staff room"], ["08", "Fri", "Parent–teacher meeting", "10:00 AM · School hall"], ["12", "Tue", "Inter-house activities", "11:00 AM · Playground"]] as const).map(([day, weekday, title, detail]) => <div key={day} className="flex items-center gap-3 border-b border-line pb-3 last:border-b-0 last:pb-0">
                    <div className="grid min-w-12 text-center rounded-md bg-page p-2"><b className="text-lg">{day}</b><span className="text-muted">{weekday}</span></div>
                    <div><p className="font-semibold">{title}</p><p className="text-muted">{detail}</p></div>
                  </div>)}
                </div>
              </Panel>
              <Panel>
                <h2 className="text-sm font-semibold mb-3">Leave requests</h2>
                {([["Demo Teacher A", "04 Jan · Casual leave", "Pending", "warning"], ["Demo Staff B", "05 Jan · Personal leave", "Approved", "success"], ["Demo Teacher C", "08 Jan · Casual leave", "Pending", "warning"]] as const).map(([name, detail, status, tone]) => <div key={name} className="flex justify-between items-center gap-3 border-b border-line py-3 last:border-b-0">
                  <div><p className="font-semibold">{name}</p><p className="text-muted">{detail}</p></div><StatusBadge tone={tone}>{status}</StatusBadge>
                </div>)}
              </Panel>
            </div>
            <StudentPreview />
            <Panel className="mt-4">
              <h2 className="text-sm font-semibold mb-3">Notice board</h2>
              <div className="grid gap-3">
                <div className="border-b border-line pb-3"><p className="font-semibold">January academic planning</p><p className="text-muted">Demo notice · 01 Jan 2027</p></div>
                <div><p className="font-semibold">Parent–teacher meeting reminder</p><p className="text-muted">Demo notice · 02 Jan 2027</p></div>
              </div>
            </Panel>
    </ApplicationShell>
  );
}
