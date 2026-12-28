import { Modal } from '../components/Modal';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { focusInvalidField, MAX_ACTIVE_ROOMS, Settings, validSchedule } from './model';
import { OfficeScheduleFields } from './OfficeScheduleFields';
import { Rooms } from './Rooms';
import { blankRoom, invalidRooms, Room } from './roomDraft';

export function Setup({ initial, pendingRooms, needsSchedule, needsRoom, close, busy, error, save }: {
  initial: Settings; pendingRooms: Room[]; needsSchedule: boolean; needsRoom: boolean;
  close: () => void; busy: boolean; error?: 'stale' | 'duplicate' | 'failed' | 'hours' | 'lastRoom';
  save: (schedule: Settings, rooms: Room[]) => void;
}) {
  const { t } = useTranslation();
  const form = useRef<HTMLFormElement>(null);
  const [office, setOffice] = useState(initial);
  const [rooms, setRooms] = useState<Room[]>(() => pendingRooms.length ? pendingRooms : [blankRoom(0)]);
  const [validatedRooms, setValidatedRooms] = useState<string[]>([]);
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
    if (invalidRooms(rooms)) {
      setValidatedRooms(rooms.map(room => room.id));
      focusInvalidField(event.currentTarget);
      return;
    }
    setValidatedRooms([]);
    save(office, rooms);
  }

  return <Modal title={t('admin.calendarSetup')} heading="h1" onClose={close} busy={busy} className="panel setup-modal w-[min(94vw,540px)]">
    <form ref={form} className="space-y-5" noValidate onSubmit={submit}>
      {needsSchedule ? <fieldset className="space-y-4" disabled={busy}>
        <h2>{t('admin.schedule')}</h2>
        <OfficeScheduleFields value={office} showScheduleErrors={validatedSchedule} change={setOffice} />
      </fieldset> : <fieldset className="space-y-4" disabled={busy}>
        <h2>{t('admin.rooms')}</h2>
        <Rooms rooms={rooms} change={setRooms} validatedRooms={validatedRooms} keepOne busy={busy} />
      </fieldset>}
      {error && <p role="alert">{t(`admin.${error}`)}</p>}
      <div className="flex flex-wrap justify-end gap-3">
        <button className="btn primary" disabled={busy || invalidRoomCount}>{t(busy ? 'common.saving'
          : needsSchedule && needsRoom ? 'admin.saveAndContinue' : 'admin.saveAndFinish')}</button>
      </div>
    </form>
  </Modal>;
}
