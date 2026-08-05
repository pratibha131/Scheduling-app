'use client';

import { useQuery } from '@tanstack/react-query';
import { CalendarDays, CheckCircle2, ChevronDown, Clock3, LayoutDashboard, LogOut, Menu, Plus, Search, Settings, ShieldCheck, UsersRound, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api, devLogin, microsoftLogin } from '../lib/api';
import { MeetingDialog } from './meeting-dialog';
import { MeetingsCalendar, MeetingEvent } from './meetings-calendar';

type Session = { sub: string; email: string; role: 'USER' | 'ADMIN'; aad: string };
type View = 'week' | 'day' | 'month' | 'agenda';

function rangeForWeek() {
  const now = new Date();
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  monday.setHours(0, 0, 0, 0);
  const end = new Date(monday); end.setDate(end.getDate() + 7);
  return { from: monday.toISOString(), to: end.toISOString() };
}

export function SchedulerShell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialogKind, setDialogKind] = useState<'INDIVIDUAL' | 'TEAM' | null>(null);
  const [view, setView] = useState<View>('week');
  const range = useMemo(rangeForWeek, []);
  const session = useQuery({ queryKey: ['session'], queryFn: () => api<Session>('/auth/me'), retry: false });
  const meetings = useQuery({ queryKey: ['calendar', range], queryFn: () => api<MeetingEvent[]>(`/calendar?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`), enabled: Boolean(session.data) });

  if (session.isLoading) return <div className="grid min-h-screen place-items-center text-sm text-slate-500">Opening your scheduler…</div>;
  if (!session.data) return <SignIn />;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <aside className={`fixed inset-y-0 left-0 z-30 w-72 border-r border-slate-200 bg-white p-5 transition-transform dark:border-slate-800 dark:bg-slate-900 md:translate-x-0 ${menuOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="mb-9 flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-lg bg-blue-600 text-xl font-bold text-white">S</div><div><p className="font-semibold">Scheduler</p><p className="text-xs text-slate-500">Microsoft 365 workspace</p></div><button className="ml-auto md:hidden" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X size={20} /></button></div>
        <nav className="space-y-1 text-sm">
          <Nav icon={<LayoutDashboard size={18} />} label="Dashboard" active />
          <Nav icon={<CalendarDays size={18} />} label="Calendar" />
          <Nav icon={<UsersRound size={18} />} label="Individual meetings" onClick={() => setDialogKind('INDIVIDUAL')} />
          <Nav icon={<UsersRound size={18} />} label="Team meetings" onClick={() => setDialogKind('TEAM')} />
          {session.data.role === 'ADMIN' && <Nav icon={<ShieldCheck size={18} />} label="Administration" />}
          <Nav icon={<Settings size={18} />} label="Settings" />
        </nav>
        <div className="absolute inset-x-5 bottom-5 rounded-lg bg-slate-50 p-3 text-xs text-slate-500 dark:bg-slate-800">Calendar changes are synchronized with Outlook and Microsoft Teams.</div>
      </aside>
      {menuOpen && <button className="fixed inset-0 z-20 bg-slate-950/30 md:hidden" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}
      <main className="md:ml-72">
        <header className="flex h-16 items-center gap-3 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900 md:px-8">
          <button className="md:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu"><Menu size={21} /></button>
          <div className="hidden max-w-md flex-1 items-center gap-2 rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-500 dark:bg-slate-800 sm:flex"><Search size={17} /><input className="w-full bg-transparent outline-none" placeholder="Search title, agenda, project, participant" /></div>
          <div className="ml-auto flex items-center gap-3"><span className="hidden text-right text-sm sm:block"><span className="block font-medium text-slate-700 dark:text-slate-200">{session.data.email}</span><span className="text-xs text-slate-500">{session.data.role === 'ADMIN' ? 'Administrator' : 'Scheduler'}</span></span><div className="grid h-9 w-9 place-items-center rounded-full bg-blue-100 font-semibold text-blue-700">{session.data.email[0]?.toUpperCase()}</div></div>
        </header>
        <section className="mx-auto max-w-[1600px] p-4 md:p-8">
          <div className="mb-7 flex flex-wrap items-start justify-between gap-4"><div><p className="mb-1 text-sm text-slate-500">Overview</p><h1 className="text-2xl font-semibold tracking-tight">Your meeting schedule</h1><p className="mt-1 text-sm text-slate-500">Check availability, create Teams meetings, and keep every calendar in sync.</p></div><div className="flex flex-wrap gap-2"><button onClick={() => setDialogKind('INDIVIDUAL')} className="focus-ring inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium shadow-sm dark:border-slate-700 dark:bg-slate-900"><Plus size={16} /> Individual</button><button onClick={() => setDialogKind('TEAM')} className="focus-ring inline-flex items-center gap-2 rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white shadow-sm hover:bg-blue-700"><Plus size={16} /> Team meeting</button></div></div>
          <section className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><Metric title="This week" value={String(meetings.data?.length || 0)} icon={<CalendarDays size={20} />} tint="blue" /><Metric title="Available time" value="12h 30m" icon={<Clock3 size={20} />} tint="emerald" /><Metric title="Confirmed" value={String(meetings.data?.filter((m) => m.status === 'SCHEDULED').length || 0)} icon={<CheckCircle2 size={20} />} tint="violet" /><Metric title="Pending responses" value={String(meetings.data?.flatMap((m) => m.participants || []).filter((p) => p.responseStatus === 'NOT_RESPONDED').length || 0)} icon={<UsersRound size={20} />} tint="amber" /></section>
          <section className="card overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800"><div className="flex items-center gap-2"><CalendarDays className="text-blue-600" size={20} /><h2 className="font-semibold">Calendar</h2></div><div className="flex rounded-md bg-slate-100 p-1 text-sm dark:bg-slate-800">{(['day', 'week', 'month', 'agenda'] as View[]).map((choice) => <button key={choice} onClick={() => setView(choice)} className={`rounded px-3 py-1.5 capitalize ${view === choice ? 'bg-white font-medium shadow-sm dark:bg-slate-700' : 'text-slate-500'}`}>{choice}</button>)}</div></div><MeetingsCalendar view={view} events={meetings.data || []} loading={meetings.isLoading} /></section>
        </section>
      </main>
      {dialogKind && <MeetingDialog kind={dialogKind} onClose={() => setDialogKind(null)} onCreated={() => { setDialogKind(null); void meetings.refetch(); }} />}
    </div>
  );
}

function SignIn() { return <main className="grid min-h-screen place-items-center bg-gradient-to-br from-blue-50 via-white to-indigo-50 p-6 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900"><section className="card w-full max-w-md p-8 text-center"><div className="mx-auto mb-6 grid h-14 w-14 place-items-center rounded-xl bg-blue-600 text-2xl font-bold text-white">S</div><h1 className="text-2xl font-semibold">Enterprise Scheduler</h1><p className="mt-3 text-sm leading-6 text-slate-500">Plan Teams meetings around real Microsoft 365 availability—with Outlook invitations and calendar synchronization built in.</p><div className="mt-7 space-y-3"><button onClick={microsoftLogin} className="focus-ring inline-flex w-full items-center justify-center gap-3 rounded-md bg-blue-600 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-700"><span className="grid h-5 w-5 place-items-center rounded-sm bg-white text-[10px] font-bold text-blue-600">M</span> Continue with Microsoft</button><button onClick={devLogin} className="focus-ring inline-flex w-full items-center justify-center gap-3 rounded-md border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">🚀 Developer / Local Test Login</button></div><p className="mt-5 text-xs text-slate-400">Use Microsoft 365 or 1-click Local Test mode.</p></section></main>; }
function Nav({ icon, label, active, onClick }: { icon: React.ReactNode; label: string; active?: boolean; onClick?: () => void }) { return <button onClick={onClick} className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left ${active ? 'bg-blue-50 font-medium text-blue-700 dark:bg-blue-950/50 dark:text-blue-300' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}>{icon}{label}</button>; }
function Metric({ title, value, icon, tint }: { title: string; value: string; icon: React.ReactNode; tint: 'blue' | 'emerald' | 'violet' | 'amber' }) { const colors = { blue: 'bg-blue-50 text-blue-600 dark:bg-blue-950/40', emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40', violet: 'bg-violet-50 text-violet-600 dark:bg-violet-950/40', amber: 'bg-amber-50 text-amber-600 dark:bg-amber-950/40' }; return <div className="card flex items-center gap-4 p-4"><div className={`grid h-10 w-10 place-items-center rounded-lg ${colors[tint]}`}>{icon}</div><div><p className="text-sm text-slate-500">{title}</p><p className="text-xl font-semibold">{value}</p></div></div>; }
