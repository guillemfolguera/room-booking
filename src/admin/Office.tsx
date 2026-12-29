import { useEffect, useLayoutEffect, useRef, useState, FormEvent } from 'react';
import { Clock3 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Company, db, fields, focusInvalidField, Settings, validSchedule } from './model';
import { Setup } from './Setup';
import { Share } from './Share';
import { OfficeScheduleFields } from './OfficeScheduleFields';
import { RoomDeletionError, Rooms } from './Rooms';
import { draftRooms, Room, RoomErrors, validateRooms } from './roomDraft';

function saveOffice(company: Company, schedule: Pick<Company, 'timezone' | 'opening_time' | 'closing_time' | 'working_days'>, rooms: Room[]) {
  return db.rpc('save_office', {
    p_client_id: company.id, p_expected_updated_at: company.updated_at, p_timezone: schedule.timezone,
    p_opening_time: schedule.opening_time, p_closing_time: schedule.closing_time, p_working_days: schedule.working_days,
    p_changes: rooms.map(room => ({
      id: room.updated_at ? room.id : null,
      name: room.name.trim(),
      capacity: Number(room.capacity),
      position: room.position,
      status: room.status,
      updated_at: room.updated_at,
    })),
  });
}

export function Office({ company, saved, onOfficeSaved, hidden, share, closeShare }: {
  company: Company; saved: (c: Company) => void; onOfficeSaved: () => void;
  hidden: boolean; share: boolean; closeShare: () => void;
}) {
  const { t } = useTranslation();
  const [office, setOffice] = useState(() => fields(company));
  const [original, setOriginal] = useState<Room[]>();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [roomErrors, setRoomErrors] = useState(new Map<string, RoomErrors>());
  const [validatedSchedule, setValidatedSchedule] = useState(false);
  const [error, setError] = useState<'stale' | 'duplicate' | 'failed' | 'hours' | 'lastRoom'>();
  const [busy, setBusy] = useState(false);
  const [attempt, retry] = useState(0);
  const [prompt, setPrompt] = useState(true);
  const [setupError, setSetupError] = useState<typeof error>();
  const saveBarRef = useRef<HTMLDivElement>(null);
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
  const needsSchedule = !validSchedule(initial);
  const needsRoom = !original?.some(room => room.status === 'active');
  const incomplete = needsSchedule || needsRoom;
  const scheduleChanged = office.timezone !== initial.timezone ||
    office.opening_time !== initial.opening_time || office.closing_time !== initial.closing_time ||
    office.working_days.join() !== initial.working_days.join();
  const scheduleRequirements = { complete: false, workingDays: initial.working_days.length > 0 };
  const invalidSchedule = scheduleChanged && !validSchedule(office, scheduleRequirements);
  const dirty = scheduleChanged || changes.length > 0;
  const showSaveBar = dirty && !hidden;

  useLayoutEffect(() => {
    const bar = saveBarRef.current;
    const officeContent = bar?.parentElement;
    if (!bar || !officeContent) return;

    const reserveSpace = () => {
      officeContent.style.setProperty('--save-bar-height', `${bar.getBoundingClientRect().height}px`);
    };
    reserveSpace();
    const observer = new ResizeObserver(reserveSpace);
    observer.observe(bar, { box: 'border-box' });
    return () => {
      observer.disconnect();
      officeContent.style.removeProperty('--save-bar-height');
    };
  }, [showSaveBar]);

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
      const { timezone, opening_time, closing_time, working_days } =
        (fromSetup ? needsSchedule : scheduleChanged) ? schedule : company;
      const values = {
        timezone: timezone || null,
        opening_time: opening_time || null,
        closing_time: closing_time || null,
        working_days: working_days?.length ? working_days : null,
      };
      const { data, error } = await saveOffice(company, values, roomChanges);
      if (error) {
        report(error.code === 'PT409' ? 'stale' : error.code === '23505' ? 'duplicate'
          : error.code === 'PT422' ? 'lastRoom' : 'failed');
        return;
      }
      const rows = draftRooms(data.rooms);
      setOriginal(rows);
      if (!fromSetup || roomChanges.length) {
        setRooms(rows);
        setRoomErrors(new Map());
      }
      if (!fromSetup || needsSchedule) setOffice(schedule);
      setPrompt(false);
      saved({ ...company, ...values, updated_at: data.updated_at });
      onOfficeSaved();
    } catch { report('failed'); }
    finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dirty || !original || busy) return;
    const errors = validateRooms(rooms, original);
    setValidatedSchedule(invalidSchedule);
    setRoomErrors(errors);
    if (invalidSchedule || errors.size) {
      setError(undefined);
      focusInvalidField(event.currentTarget);
      return;
    }
    void persist(office, changes, setError);
  }

  function changeRooms(rows: Room[]) {
    setRooms(rows);
    setError(undefined);
    if (roomErrors.size) setRoomErrors(validateRooms(rows, original, roomErrors));
  }

  async function archiveRoom(room: Room): Promise<RoomDeletionError | undefined> {
    setBusy(true);
    try {
      const { data, error } = await saveOffice(company, company, [{ ...room, status: 'archived' }]);
      if (error) return error.code === 'PT409' ? 'stale' : error.code === 'PT422' ? 'lastRoom' : 'deleteRoomFailed';

      const savedRooms = draftRooms(data.rooms);
      const activePositions = savedRooms.filter(row => row.status === 'active').map(row => row.position);
      const archivedRooms = savedRooms.filter(row => row.status === 'archived');
      const firstNewPosition = (savedRooms.at(-1)?.position ?? -1) + 1;
      // Reassign the draft order to active slots so the archived room keeps its saved position.
      const activeDrafts = rooms.filter(row => row.status === 'active' && row.id !== room.id)
        .map((row, index) => ({ ...row, position: activePositions[index] ?? firstNewPosition + index - activePositions.length }));
      changeRooms([...activeDrafts, ...archivedRooms].sort((a, b) => a.position - b.position));
      setOriginal(savedRooms);
      saved({ ...company, updated_at: data.updated_at });
    } catch { return 'deleteRoomFailed'; }
    finally { setBusy(false); }
  }

  function dismiss() {
    setPrompt(false);
    closeShare();
    setSetupError(undefined);
  }

  return <>
    <div className="office-content" hidden={hidden}>
      <form className="space-y-5" id="office-form" noValidate onSubmit={submit}>
        <section className="panel">
          <fieldset disabled={busy || !original} className="space-y-5">
            <h2><Clock3 />{t('admin.schedule')}</h2>
            <OfficeScheduleFields value={office} requirements={scheduleRequirements}
              showScheduleErrors={validatedSchedule && invalidSchedule} change={s => { setOffice(s); setError(undefined); }} />
          </fieldset>
        </section>
        {original ? <section className="panel">
          <Rooms rooms={rooms} original={original} submittedErrors={roomErrors} busy={busy}
            change={changeRooms} archive={archiveRoom} />
        </section>
          : error ? <p role="alert">{t('admin.failed')} <button type="button" className="link" onClick={() => retry(attempt+1)}>{t('common.retry')}</button></p>
          : <p role="status">{t('admin.loading')}</p>}
      </form>
      {showSaveBar && <div className="save-bar" ref={saveBarRef}>
        <div>
          {error ? <p role="alert">{t(`admin.${error}`)}</p> : <span>{t('admin.pending')}</span>}
          <button className="btn ml-auto" disabled={busy} onClick={() => {
            setRooms(original ?? []); setOffice(initial); setError(undefined); setRoomErrors(new Map()); setValidatedSchedule(false);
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
