import { useEffect, useState, FormEvent } from 'react';
import { Clock3, DoorOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Company, db, fields, focusInvalidField, Settings, validSchedule } from './model';
import { Setup } from './Setup';
import { Share } from './Share';
import { OfficeScheduleFields } from './OfficeScheduleFields';
import { Rooms } from './Rooms';
import { draftRooms, invalidRooms, Room } from './roomDraft';

export function Office({ company, saved, hidden, share, closeShare }: {
  company: Company; saved: (c: Company) => void; hidden: boolean; share: boolean; closeShare: () => void;
}) {
  const { t } = useTranslation();
  const [office, setOffice] = useState(() => fields(company));
  const [original, setOriginal] = useState<Room[]>();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [validatedRooms, setValidatedRooms] = useState<string[]>([]);
  const [validatedSchedule, setValidatedSchedule] = useState(false);
  const [error, setError] = useState<'stale' | 'duplicate' | 'failed' | 'hours' | 'lastRoom'>();
  const [busy, setBusy] = useState(false);
  const [attempt, retry] = useState(0);
  const [prompt, setPrompt] = useState(true);
  const [setupError, setSetupError] = useState<typeof error>();
  useEffect(() => {
    const controller = new AbortController();
    void db.from('rooms').select('id,name,capacity,position,status,updated_at')
      .eq('client_id', company.id).order('position').abortSignal(controller.signal)
      .then(({ data, error }) => {
        if (controller.signal.aborted) return;
        if (error) return setError('failed');
        const rows = draftRooms(data);
        setRooms(rows);
        setOriginal(rows);
        setError(undefined);
      });
    return () => controller.abort();
  }, [company.id, attempt]);

  const changes = rooms.filter(room => {
    const old = original?.find(r => r.id === room.id);
    return !old || old.name !== room.name || old.capacity !== room.capacity ||
      old.status !== room.status || old.position !== room.position;
  });
  const initial = fields(company);
  const needsSchedule = company.timezone === null;
  const needsRoom = !original?.some(room => room.status === 'active');
  const incomplete = needsSchedule || needsRoom;
  const scheduleChanged = office.timezone !== initial.timezone ||
    office.opening_time !== initial.opening_time || office.closing_time !== initial.closing_time ||
    office.working_days.join() !== initial.working_days.join();
  const invalidSchedule = scheduleChanged && !validSchedule(office);
  const dirty = scheduleChanged || changes.length > 0;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function persist(schedule: Settings, roomChanges: Room[], report: typeof setError, fromSetup = false) {
    if (busy) return;
    report(undefined);
    setBusy(true);
    try {
      const { timezone, opening_time, closing_time, working_days } = schedule;
      const values = validSchedule(schedule)
        ? { timezone, opening_time, closing_time, working_days }
        : { timezone: null, opening_time: null, closing_time: null, working_days: null };
      const { data, error } = await db.rpc('save_office', {
        p_client_id: company.id, p_expected_updated_at: company.updated_at, p_timezone: values.timezone,
        p_opening_time: values.opening_time, p_closing_time: values.closing_time, p_working_days: values.working_days,
        p_changes: roomChanges.map(room => ({
          id: room.updated_at ? room.id : null,
          name: room.name.trim(),
          capacity: Number(room.capacity),
          position: room.position,
          status: room.status,
          updated_at: room.updated_at,
        })),
      });
      if (error) {
        report(error.code === 'PT409' ? 'stale' : error.code === '23505' ? 'duplicate'
          : error.code === 'PT422' ? 'lastRoom' : 'failed');
        return;
      }
      const rows = draftRooms(data.rooms);
      setOriginal(rows);
      if (!fromSetup || roomChanges.length) setRooms(rows);
      if (!fromSetup || needsSchedule) setOffice(schedule);
      setPrompt(false);
      saved({ ...company, ...values, updated_at: data.updated_at });
    } catch { report('failed'); }
    finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dirty || !original || busy) return;
    if (invalidSchedule || invalidRooms(rooms, original)) {
      setValidatedSchedule(invalidSchedule);
      setValidatedRooms(rooms.map(room => room.id));
      setError(undefined);
      focusInvalidField(event.currentTarget);
      return;
    }
    setValidatedSchedule(false);
    setValidatedRooms([]);
    void persist(office, changes, setError);
  }

  function dismiss() {
    setPrompt(false);
    closeShare();
    setSetupError(undefined);
  }

  return <>
    <div hidden={hidden}>
      <form className="space-y-5" id="office-form" noValidate onSubmit={submit}>
        <section className="panel">
          <fieldset disabled={busy || !original} className="space-y-5">
            <h2><Clock3 />{t('admin.schedule')}</h2>
            <OfficeScheduleFields value={office}
              showScheduleErrors={validatedSchedule && invalidSchedule} change={s => { setOffice(s); setError(undefined); }} />
          </fieldset>
        </section>
        {original ? <section className="panel space-y-4">
          <h2><DoorOpen />{t('admin.rooms')}</h2>
          <Rooms rooms={rooms} original={original} validatedRooms={validatedRooms} keepOne={!needsRoom} busy={busy}
            change={rows => { setRooms(rows); setError(undefined); }} />
        </section>
          : error ? <p role="alert">{t('admin.failed')} <button type="button" className="link" onClick={() => retry(attempt+1)}>{t('common.retry')}</button></p>
          : <p role="status">{t('admin.loading')}</p>}
      </form>
      {dirty && <div className="save-bar">
        <div>
          {error ? <p role="alert">{t(`admin.${error}`)}</p> : <span>{t('admin.pending')}</span>}
          <button className="btn ml-auto" disabled={busy} onClick={() => {
            setRooms(original ?? []); setOffice(initial); setError(undefined); setValidatedRooms([]); setValidatedSchedule(false);
          }}>{t('common.cancel')}</button>
          <button className="btn primary" form="office-form" disabled={busy}>{t(busy ? 'common.saving' : 'common.save')}</button>
        </div>
      </div>}
    </div>
    {original && (share || (prompt && incomplete)) && (incomplete
      ? <Setup initial={needsSchedule ? office : initial} pendingRooms={rooms.filter(row => !row.updated_at)}
          needsSchedule={needsSchedule} needsRoom={needsRoom} close={dismiss}
          busy={busy} error={setupError} save={(schedule, entries) => {
            const firstPosition = (original.at(-1)?.position ?? -1) + 1;
            const roomChanges: Room[] = entries.map((room, index) => ({
              ...room, position: firstPosition + index,
            }));
            void persist(schedule, roomChanges, setSetupError, true);
          }} />
      : <Share company={company} close={dismiss} />)}
  </>;
}
