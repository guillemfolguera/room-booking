import type { User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type { Office } from '../types/booking';

export const db = supabase!;
export const MAX_ACTIVE_ROOMS = 10;
export const baseUrl = location.origin + location.pathname;
export const passwordChangedToastKey = 'room-booking:password-changed';
export type Settings = Omit<Office, 'logo_path'>;
type Schedule = Pick<Office, 'timezone' | 'opening_time' | 'closing_time' | 'working_days'>;
export type Company = Omit<Office, keyof Schedule> & { [K in keyof Schedule]: Schedule[K] | null } & { id: string; booking_token: string; updated_at: string; status: string };
export const columns = 'id,company_name,opening_time,closing_time,working_days,timezone,language_code,logo_path,booking_token,updated_at,status';
export const logos = db.storage.from('company-logos');
export const logoUrl = (path: string) => logos.getPublicUrl(path).data.publicUrl;
export const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';

export function fields(source?: Settings | Company): Settings {
  return {
    company_name: source?.company_name.trim() ?? '',
    language_code: source?.language_code ?? 'en',
    timezone: source?.timezone ?? '',
    working_days: source?.working_days ?? [],
    opening_time: source?.opening_time?.slice(0, 5) ?? '',
    closing_time: source?.closing_time?.slice(0, 5) ?? '',
  };
}

export function profile({ company_name, language_code }: Settings) {
  return { company_name: company_name.trim(), language_code };
}

export type ScheduleRequirements = { complete?: boolean; workingDays?: boolean };

export function scheduleErrors(s: Settings, { complete = true, workingDays = complete }: ScheduleRequirements = {}) {
  const invalidOrder = s.opening_time && s.closing_time && s.opening_time >= s.closing_time;
  return {
    timezone: complete && !s.timezone ? 'admin.timeZoneRequired' : undefined,
    opening_time: complete && !s.opening_time ? 'admin.openingRequired' : undefined,
    closing_time: complete && !s.closing_time ? 'admin.closingRequired' : invalidOrder ? 'admin.closingAfterOpening' : undefined,
    working_days: workingDays && !s.working_days.length ? 'admin.workingDayRequired' : undefined,
  } as const;
}

export function validSchedule(s: Settings, requirements?: ScheduleRequirements) {
  return !Object.values(scheduleErrors(s, requirements)).some(Boolean);
}

export function focusInvalidField(form: HTMLFormElement) {
  // Wait for React to render the error and associate it with the field.
  requestAnimationFrame(() => {
    const field = form.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)');
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: 'center', inline: 'nearest' });
  });
}

export async function loadCompany(user: User, signal: AbortSignal) {
  const read = () => db.from('clients').select(columns).eq('auth_user_id', user.id).abortSignal(signal).maybeSingle();
  let result = await read();
  if (result.error) throw result.error;
  // Confirmation can finish on a different device. Only copy editable fields.
  if (!result.data && user.user_metadata.office && !signal.aborted) {
    const office = profile(fields(user.user_metadata.office));
    if (!office.company_name || !office.language_code) return null;
    const insert = await db.from('clients').insert(office).select(columns).single();
    if (insert.error?.code === '23505') result = await read();
    else if (insert.error?.code === '23514' || insert.error?.code === '23503') return null;
    else if (insert.error) throw insert.error;
    else return insert.data as Company;
  }
  if (result.error) throw result.error;
  return result.data as Company | null;
}
