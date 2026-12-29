import { FieldError } from '../components/FieldError';
import { useState, useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Dropdown } from '../components/Dropdown';
import { minutesToTime, timeToMinutes } from '../utils/timeUtils';
import { browserZone, scheduleErrors, ScheduleRequirements, Settings } from './model';
import { timeZoneOptions } from './timeZones';

const hourOptions = Array.from({ length: 24 }, (_, hour) => {
  const time = minutesToTime(hour * 60);
  return { value: time, label: time };
});
const closingHourOptions = [...hourOptions, { value: '24:00', label: '24:00' }];

export function OfficeScheduleFields({ value, change, showScheduleErrors = false, requirements }: {
  value: Settings; change: (s: Settings) => void; showScheduleErrors?: boolean; requirements?: ScheduleRequirements;
}) {
  const { t, i18n } = useTranslation();
  const daysErrorId = useId();
  const [offsetDate, setOffsetDate] = useState(() => new Date());
  const locale = i18n.resolvedLanguage ?? 'en';
  const supportedLanguages = i18n.options.supportedLngs;
  const zoneOptions = useMemo(() => timeZoneOptions(
    locale, supportedLanguages || [], value.timezone, browserZone, offsetDate,
    t('admin.timeZoneCities', { returnObjects: true }),
  ), [locale, supportedLanguages, value.timezone, offsetDate, t]);
  const update = (patch: Partial<Settings>) => change({ ...value, ...patch });
  const openingHour = value.opening_time ? Math.floor(timeToMinutes(value.opening_time) / 60) : 0;
  const suggestedClosingTime = minutesToTime(Math.max(19, openingHour + 1) * 60);
  const fmt = new Intl.DateTimeFormat(i18n.resolvedLanguage, { weekday: 'short', timeZone: 'UTC' });
  const requireComplete = requirements?.complete ?? true;
  const errors = showScheduleErrors ? scheduleErrors(value, requirements) : undefined;
  return <>
    <div className="schedule-fields">
      <Dropdown label={t('admin.zone')} required={requireComplete} className="schedule-timezone"
        value={value.timezone} placeholder={t('admin.choose')}
        error={errors?.timezone && t(errors.timezone)}
        options={zoneOptions}
        search={{
          label: t('admin.timeZoneSearch'), empty: t('admin.timeZoneNoResults'),
          onOpen: () => setOffsetDate(new Date()),
        }}
        onChange={timezone => update({ timezone })} />
      <Dropdown label={t('admin.open')} required={requireComplete} value={value.opening_time}
        placeholder={t('admin.choose')} options={hourOptions} suggestedValue="08:00"
        error={errors?.opening_time && t(errors.opening_time)}
        onChange={opening_time => update({ opening_time })} />
      <Dropdown label={t('admin.close')} required={requireComplete} value={value.closing_time}
        placeholder={t('admin.choose')} options={closingHourOptions} suggestedValue={suggestedClosingTime}
        error={errors?.closing_time && t(errors.closing_time)}
        onChange={closing_time => update({ closing_time })} />
    </div>
    <fieldset className="schedule-days"><legend>{t('admin.days')}</legend>
      <div className="mt-2 grid grid-cols-7 gap-1">
        {[1,2,3,4,5,6,7].map(day => {
          const selected = value.working_days.includes(day);
          return <label key={day}>
            <input type="checkbox" checked={selected}
              aria-invalid={day === 1 && errors?.working_days ? true : undefined}
              aria-describedby={errors?.working_days ? daysErrorId : undefined}
              onChange={() => update({ working_days: selected ? value.working_days.filter(d => d !== day) : [...value.working_days, day].sort() })} />
            {fmt.format(new Date(Date.UTC(2024,0,day))).replace('.', '')}
          </label>;
        })}
      </div>
      <FieldError id={daysErrorId} message={errors?.working_days && t(errors.working_days)} />
    </fieldset>
  </>;
}
