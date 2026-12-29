import { Modal } from '../components/Modal';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { browserZone, focusInvalidField, MAX_ACTIVE_ROOMS, Settings, validSchedule } from './model';
import { OfficeScheduleFields } from './OfficeScheduleFields';
import { Rooms } from './Rooms';
import { Room, RoomErrors, validateRooms } from './roomDraft';

export function Setup({ initial, pendingRooms, needsSchedule, needsRoom, close, busy, error, save }: {
  initial: Settings; pendingRooms: Room[]; needsSchedule: boolean; needsRoom: boolean;
  close: () => void; busy: boolean; error?: 'stale' | 'duplicate' | 'failed' | 'hours' | 'lastRoom';
  save: (schedule: Settings, rooms: Room[]) => void;
}) {
  const { t } = useTranslation();
  const form = useRef<HTMLFormElement>(null);
  const [office, setOffice] = useState(() => ({ ...initial, timezone: initial.timezone || browserZone }));
  const [rooms, setRooms] = useState(pendingRooms);
  const [roomErrors, setRoomErrors] = useState(new Map<string, RoomErrors>());
  const [validatedSchedule, setValidatedSchedule] = useState(false);
  const invalidRoomCount = !needsSchedule && (!rooms.length || rooms.length > MAX_ACTIVE_ROOMS);
  useEffect(() => {
    setValidatedSchedule(false);
    if (form.current) form.current.scrollTop = 0;
  }, [needsSchedule]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (needsSchedule) {
      if (!validSchedule(office)) {
        setValidatedSchedule(true);
        focusInvalidField(event.currentTarget);
        return;
      }
      setValidatedSchedule(false);
      save(office, []);
      return;
    }
    if (invalidRoomCount) return;
    const errors = validateRooms(rooms);
    setRoomErrors(errors);
    if (errors.size) {
      focusInvalidField(event.currentTarget);
      return;
    }
    save(office, rooms);
  }

  return <Modal title={t('admin.calendarSetup')} heading="h1" focusHeading onClose={close}
    busy={busy} className={`panel setup-modal w-[min(94vw,540px)]${needsSchedule ? '' : ' setup-modal-rooms'}`}>
    <form ref={form} className="space-y-5" noValidate onSubmit={submit}>
      {needsSchedule ? <fieldset className="space-y-4" disabled={busy}>
        <h2>{t('admin.schedule')}</h2>
        <OfficeScheduleFields value={office} showScheduleErrors={validatedSchedule} change={setOffice} />
      </fieldset> : <Rooms rooms={rooms} busy={busy} submittedErrors={roomErrors} change={rows => {
        setRooms(rows);
        if (roomErrors.size) setRoomErrors(validateRooms(rows, undefined, roomErrors));
      }} />}
      {error && <p role="alert">{t(`admin.${error}`)}</p>}
      <div className="flex flex-wrap justify-end gap-3">
        <button className="btn primary" disabled={busy || invalidRoomCount}>{t(busy ? 'common.saving'
          : needsSchedule && needsRoom ? 'admin.saveAndContinue' : 'admin.saveAndFinish')}</button>
      </div>
    </form>
  </Modal>;
}
