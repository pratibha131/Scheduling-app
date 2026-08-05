'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarClock, LoaderCircle, Plus, Search, Trash2, UsersRound, X } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { useState } from 'react';
import { z } from 'zod';
import { ApiError, api } from '../lib/api';

const formSchema = z.object({
  title: z.string().min(3, 'Use a descriptive meeting title').max(255),
  date: z.string().min(1, 'Select a date'),
  startTime: z.string().min(1, 'Select a start time'),
  endTime: z.string().optional(),
  durationMinutes: z.coerce.number().refine((value) => [30, 45, 60].includes(value), 'Choose 30, 45, or 60 minutes'),
  agenda: z.string().max(10_000).optional(),
  objective: z.string().max(10_000).optional(),
  problemToDiscuss: z.string().max(10_000).optional(),
  description: z.string().max(20_000).optional(),
  notes: z.string().max(10_000).optional(),
  projectId: z.string().optional(),
  recurrence: z.enum(['none', 'weekly', 'monthly', 'custom']),
  participants: z.array(z.object({ email: z.string().email(), displayName: z.string().optional(), attendeeType: z.enum(['REQUIRED', 'OPTIONAL']) })),
});

type FormValues = z.infer<typeof formSchema>;
type Person = { id: string; displayName: string; mail?: string; userPrincipalName: string; department?: string; jobTitle?: string };

export function MeetingDialog({ kind, onClose, onCreated }: { kind: 'INDIVIDUAL' | 'TEAM'; onClose: () => void; onCreated: () => void }) {
  const [personSearch, setPersonSearch] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [attendeeType, setAttendeeType] = useState<'REQUIRED' | 'OPTIONAL'>('REQUIRED');
  const [availableSlots, setAvailableSlots] = useState<string[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setSubmitting] = useState(false);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const form = useForm<FormValues>({ resolver: zodResolver(formSchema), defaultValues: { title: '', date: dateString(new Date()), startTime: '09:00', endTime: '10:00', durationMinutes: 30, agenda: '', objective: '', problemToDiscuss: '', description: '', notes: '', projectId: '', recurrence: 'none', participants: [] } });
  const fields = useFieldArray({ control: form.control, name: 'participants' });
  const people = useQuery({ queryKey: ['people', personSearch], queryFn: () => api<Person[]>(`/organization/people?q=${encodeURIComponent(personSearch)}`), enabled: personSearch.trim().length >= 2 });
  const values = form.watch();
  const canRequestSlots = kind === 'INDIVIDUAL' && values.date && values.participants.every((p) => p.email);

  function addPerson(person: { email: string; displayName?: string }) {
    if (fields.fields.some((field) => field.email.toLowerCase() === person.email.toLowerCase())) return;
    fields.append({ email: person.email, displayName: person.displayName || '', attendeeType });
    setManualEmail(''); setPersonSearch('');
  }

  async function findSlots() {
    const parsed = formSchema.safeParse(form.getValues());
    if (!parsed.success) { await form.trigger(['date', 'durationMinutes', 'participants']); return; }
    setSubmitError(null);
    try {
      const slots = await api<string[]>('/meetings/individual-slots', { method: 'POST', body: JSON.stringify({ date: parsed.data.date, durationMinutes: parsed.data.durationMinutes, timeZone, participants: parsed.data.participants }) });
      setAvailableSlots(slots);
    } catch (error) { setSubmitError(error instanceof globalThis.Error ? error.message : 'Unable to calculate available slots'); }
  }

  async function submit(data: FormValues) {
    if (kind === 'TEAM' && new Date(`${data.date}T12:00:00`).getDay() !== 2) { form.setError('date', { message: 'Team Meetings are only allowed on Tuesdays.' }); return; }
    if (kind === 'TEAM' && !data.endTime) { form.setError('endTime', { message: 'An end time is required.' }); return; }
    setSubmitting(true); setSubmitError(null);
    const startsAt = new Date(`${data.date}T${data.startTime}:00`).toISOString();
    const recurrence = kind === 'TEAM' && data.recurrence !== 'none' ? recurrencePayload(data.recurrence, data.date) : undefined;
    const payload = {
      kind, title: data.title, agenda: emptyToUndefined(data.agenda), objective: emptyToUndefined(data.objective), problemToDiscuss: emptyToUndefined(data.problemToDiscuss), description: emptyToUndefined(data.description), notes: emptyToUndefined(data.notes), projectId: emptyToUndefined(data.projectId), startsAt, timeZone, participants: data.participants,
      ...(kind === 'TEAM' ? { endsAt: new Date(`${data.date}T${data.endTime}:00`).toISOString(), recurrence } : { durationMinutes: data.durationMinutes }),
      idempotencyKey: crypto.randomUUID(),
    };
    try { await api('/meetings', { method: 'POST', body: JSON.stringify(payload) }); onCreated(); }
    catch (error) { setSubmitError(readConflict(error)); }
    finally { setSubmitting(false); }
  }

  return <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/45 p-4" role="dialog" aria-modal="true" aria-label={`Create ${kind === 'TEAM' ? 'Team' : 'Individual'} Meeting`}><form onSubmit={form.handleSubmit(submit)} className="my-8 w-full max-w-4xl overflow-hidden rounded-xl bg-white shadow-2xl dark:bg-slate-900"><header className="flex items-start justify-between border-b border-slate-200 p-5 dark:border-slate-800"><div><div className={`mb-2 inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-xs font-medium ${kind === 'TEAM' ? 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-200' : 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-200'}`}><UsersRound size={14} /> {kind === 'TEAM' ? 'Team Meeting' : 'Individual Meeting'}</div><h2 className="text-xl font-semibold">{kind === 'TEAM' ? 'Schedule team discussion' : 'Book an available meeting'}</h2><p className="mt-1 text-sm text-slate-500">{kind === 'TEAM' ? 'Team meetings are scheduled on Tuesdays and use a start and end time.' : 'Only conflict-free 30, 45, and 60-minute slots can be booked.'}</p></div><button type="button" onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close"><X /></button></header><div className="grid gap-6 p-5 lg:grid-cols-[1fr_310px]"><section className="space-y-5"><label className="block text-sm font-medium">Meeting title<input className="field mt-1" placeholder="Quarterly delivery review" {...form.register('title')} /></label>{form.formState.errors.title && <Error text={form.formState.errors.title.message} />}<div className="grid gap-4 sm:grid-cols-3"><label className="text-sm font-medium">Date<input type="date" className="field mt-1" {...form.register('date')} /></label><label className="text-sm font-medium">Start time<input type="time" className="field mt-1" {...form.register('startTime')} /></label>{kind === 'TEAM' ? <label className="text-sm font-medium">End time<input type="time" className="field mt-1" {...form.register('endTime')} /></label> : <label className="text-sm font-medium">Duration<select className="field mt-1" {...form.register('durationMinutes', { valueAsNumber: true })}><option value={30}>30 minutes</option><option value={45}>45 minutes</option><option value={60}>60 minutes</option></select></label>}</div>{form.formState.errors.date && <Error text={form.formState.errors.date.message} />}{kind === 'TEAM' && <div className="rounded-md border border-violet-200 bg-violet-50 p-3 text-sm text-violet-800 dark:border-violet-900 dark:bg-violet-950/50 dark:text-violet-200"><CalendarClock className="mr-2 inline" size={17} /> Only Tuesdays are eligible. The server validates this in your selected time zone.</div>}{kind === 'TEAM' && <label className="block text-sm font-medium">Recurrence<select className="field mt-1" {...form.register('recurrence')}><option value="none">One-time</option><option value="weekly">Weekly Tuesday</option><option value="monthly">Monthly</option><option value="custom">Custom (monthly weekday)</option></select></label>}<Details form={form} /><section><div className="mb-2 flex items-center justify-between"><div><p className="text-sm font-medium">Participants</p><p className="text-xs text-slate-500">Required and optional attendees are sent in the Outlook invitation.</p></div><select value={attendeeType} onChange={(event) => setAttendeeType(event.target.value as 'REQUIRED' | 'OPTIONAL')} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-600 dark:bg-slate-800"><option value="REQUIRED">Required</option><option value="OPTIONAL">Optional</option></select></div><div className="relative"><div className="flex gap-2"><input value={personSearch || manualEmail} onChange={(event) => { setPersonSearch(event.target.value); setManualEmail(event.target.value); }} className="field" placeholder="Search your organization or enter an email" /><button type="button" onClick={() => manualEmail && addPerson({ email: manualEmail })} className="rounded-md border border-slate-300 px-3 text-sm font-medium dark:border-slate-600"><Plus size={17} /></button></div>{people.data && personSearch && <div className="absolute z-10 mt-1 w-full rounded-md border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">{people.data.map((person) => <button key={person.id} type="button" onClick={() => addPerson({ email: person.mail || person.userPrincipalName, displayName: person.displayName })} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800"><span className="grid h-7 w-7 place-items-center rounded-full bg-blue-100 text-xs font-semibold text-blue-700">{person.displayName[0]}</span><span><strong className="block">{person.displayName}</strong><span className="text-xs text-slate-500">{person.mail || person.userPrincipalName}{person.department ? ` · ${person.department}` : ''}</span></span></button>)}</div>}</div><div className="mt-3 space-y-2">{fields.fields.map((field, index) => <div key={field.id} className="flex items-center gap-3 rounded-md border border-slate-200 p-2 text-sm dark:border-slate-700"><span className="grid h-7 w-7 place-items-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600 dark:bg-slate-800">{field.email[0]?.toUpperCase()}</span><div className="min-w-0 flex-1"><p className="truncate font-medium">{field.displayName || field.email}</p><p className="truncate text-xs text-slate-500">{field.email}</p></div><select className="rounded border border-slate-300 bg-white px-1 py-1 text-xs dark:border-slate-600 dark:bg-slate-800" {...form.register(`participants.${index}.attendeeType`)}><option value="REQUIRED">Required</option><option value="OPTIONAL">Optional</option></select><button type="button" onClick={() => fields.remove(index)} className="text-slate-400 hover:text-rose-600" aria-label="Remove participant"><Trash2 size={16} /></button></div>)}</div></section>{kind === 'INDIVIDUAL' && <section className="rounded-lg border border-blue-200 bg-blue-50 p-4 dark:border-blue-900 dark:bg-blue-950/30"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-medium text-blue-900 dark:text-blue-100">Find conflict-free slots</p><p className="text-xs text-blue-700 dark:text-blue-300">Availability excludes busy, tentative, out-of-office, and scheduler-held meetings.</p></div><button type="button" disabled={!canRequestSlots} onClick={() => void findSlots()} className="rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">Calculate slots</button></div>{availableSlots.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{availableSlots.slice(0, 12).map((slot) => <button type="button" key={slot} onClick={() => { const date = new Date(slot); form.setValue('date', dateString(date)); form.setValue('startTime', date.toTimeString().slice(0, 5)); }} className="rounded-md border border-blue-300 bg-white px-2 py-1 text-xs text-blue-700 hover:bg-blue-100 dark:bg-slate-900">{new Date(slot).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</button>)}</div>}{availableSlots.length === 0 && <p className="mt-3 text-xs text-blue-700 dark:text-blue-300">{canRequestSlots ? 'Select “Calculate slots” to query Microsoft 365 free/busy data.' : 'Add attendees to calculate shared availability.'}</p>}</section>}</section><aside className="rounded-lg bg-slate-50 p-4 dark:bg-slate-800/60"><h3 className="font-medium">Scheduling safeguards</h3><ul className="mt-3 space-y-3 text-sm text-slate-600 dark:text-slate-300"><li><Search className="mr-2 inline text-blue-600" size={16} />Graph free/busy check before creation</li><li><UsersRound className="mr-2 inline text-blue-600" size={16} />Required and optional attendee roles</li><li><CalendarClock className="mr-2 inline text-blue-600" size={16} />Outlook event + Teams join link</li><li><AlertTriangle className="mr-2 inline text-blue-600" size={16} />Conflicts are never silently scheduled</li></ul><p className="mt-5 border-t border-slate-200 pt-4 text-xs text-slate-500 dark:border-slate-700">Time zone: {timeZone}</p></aside></div>{submitError && <div className="mx-5 mb-4 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{submitError}</div>}<footer className="flex justify-end gap-3 border-t border-slate-200 p-5 dark:border-slate-800"><button type="button" onClick={onClose} className="rounded-md px-4 py-2 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800">Cancel</button><button disabled={isSubmitting} className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{isSubmitting && <LoaderCircle className="animate-spin" size={16} />}{kind === 'TEAM' ? 'Create Teams meeting' : 'Schedule meeting'}</button></footer></form></div>;
}

function Details({ form }: { form: ReturnType<typeof useForm<FormValues>> }) { return <div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm font-medium">Agenda<textarea className="field mt-1 min-h-20" placeholder="What will be covered?" {...form.register('agenda')} /></label><label className="block text-sm font-medium">Objective<textarea className="field mt-1 min-h-20" placeholder="What should this meeting achieve?" {...form.register('objective')} /></label><label className="block text-sm font-medium">Problem to be discussed<textarea className="field mt-1 min-h-20" {...form.register('problemToDiscuss')} /></label><label className="block text-sm font-medium">Project ID <span className="font-normal text-slate-400">(VCP/DMB project)</span><input className="field mt-1" placeholder="Optional project ID" {...form.register('projectId')} /></label><label className="block text-sm font-medium sm:col-span-2">Description<textarea className="field mt-1 min-h-20" {...form.register('description')} /></label></div>; }
function Error({ text }: { text?: string }) { return text ? <p className="mt-1 text-xs text-rose-600">{text}</p> : null; }
function dateString(date: Date) { const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000); return local.toISOString().slice(0, 10); }
function emptyToUndefined(value?: string) { return value?.trim() || undefined; }
function recurrencePayload(recurrence: FormValues['recurrence'], date: string) { const startDate = date; if (recurrence === 'weekly') return { pattern: { type: 'weekly', interval: 1, daysOfWeek: ['tuesday'] }, range: { type: 'noEnd', startDate, recurrenceTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } }; if (recurrence === 'monthly') return { pattern: { type: 'absoluteMonthly', interval: 1, dayOfMonth: Number(date.slice(-2)) }, range: { type: 'noEnd', startDate, recurrenceTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } }; return { pattern: { type: 'relativeMonthly', interval: 1, daysOfWeek: ['tuesday'], index: 'first' }, range: { type: 'noEnd', startDate, recurrenceTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } }; }
function readConflict(error: unknown) { if (error instanceof ApiError && typeof error.payload === 'object' && error.payload && 'message' in error.payload) { const payload = error.payload as { message: unknown; suggestedSlots?: string[] }; const base = Array.isArray(payload.message) ? payload.message.join(', ') : String(payload.message); return `${base}${payload.suggestedSlots?.length ? ` Suggested times: ${payload.suggestedSlots.map((time) => new Date(time).toLocaleString()).join(', ')}` : ''}`; } return error instanceof globalThis.Error ? error.message : 'Unable to create the meeting'; }
