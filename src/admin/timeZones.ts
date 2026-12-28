import { getCountryCode, rawTimeZones } from '@vvo/tzdb';

const browserZones = Intl.supportedValuesOf('timeZone');
const supportedZones = new Set(browserZones);
const offsetFormatters = new Map<string, Intl.DateTimeFormat>();

// Keep each IANA zone available. Associate major cities with one representative
// per group so a search for a city does not show every zone in that group.
const representatives = new Map(rawTimeZones.flatMap(entry => {
  const zone = [entry.name, ...entry.group]
    .find(id => supportedZones.has(id) && getCountryCode(id) === entry.countryCode);
  return zone ? [[zone, entry] as const] : [];
}));

function currentOffset(zone: string, date: Date) {
  try {
    let formatter = offsetFormatters.get(zone);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat('en', { timeZone: zone, timeZoneName: 'longOffset' });
      offsetFormatters.set(zone, formatter);
    }
    const offset = formatter.formatToParts(date).find(part => part.type === 'timeZoneName')?.value;
    return offset === 'GMT' ? 'UTC+00:00' : offset?.replace('GMT', 'UTC').replace('-', '−');
  } catch {
    // Keep an existing stored identifier selectable even on an older browser.
    return undefined;
  }
}

export function timeZoneOptions(
  locale: string, languages: readonly string[], stored: string, browserZone: string,
  date: Date, cityNames: Record<string, string>,
) {
  const countryNames = new Intl.DisplayNames(locale, { type: 'region' });
  const searchNames = [...new Set([locale, 'en', ...languages])]
    .filter(language => language !== 'cimode')
    .map(language => new Intl.DisplayNames(language, { type: 'region' }));
  const sort = new Intl.Collator(locale);
  const ids = [...new Set([...browserZones, 'UTC', browserZone, stored].filter(Boolean))];

  return ids.map(zone => {
    const data = representatives.get(zone);
    const country = getCountryCode(zone);
    const exemplar = (data?.name ?? zone).split('/').at(-1)!.replaceAll('_', ' ');
    const city = cityNames[zone] ?? exemplar;
    const countryName = country ? countryNames.of(country) : undefined;
    const place = countryName ? `${countryName}/${city}` : city;
    const offset = currentOffset(zone, date);
    return {
      value: zone,
      label: offset ? `${place} (${offset})` : place,
      searchLabel: city,
      countryName,
      searchTerms: [
        zone, exemplar,
        ...(data?.group ?? []),
        ...(data?.mainCities ?? []),
        ...(country ? searchNames.map(names => names.of(country) ?? country) : []),
      ],
    };
  }).sort((a, b) => sort.compare(a.countryName ?? '', b.countryName ?? '') || sort.compare(a.searchLabel, b.searchLabel));
}
