import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { loadEnv, preview } from 'vite';
import { createClient } from '@supabase/supabase-js';
import { DateTime } from 'luxon';
import en from '../src/i18n/locales/en.json' with { type: 'json' };
import es from '../src/i18n/locales/es.json' with { type: 'json' };

const { TEST_CALENDAR_A, TEST_CALENDAR_B } = process.env;
if (!TEST_CALENDAR_A || !TEST_CALENDAR_B || TEST_CALENDAR_A === TEST_CALENDAR_B) {
  throw new Error('Provide two distinct disposable calendars. See README.md.');
}

const env = loadEnv('production', process.cwd());
const db = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY);

async function checkLanguageCatalog() {
  const { data, error } = await db.from('languages').select('code, native_name').order('native_name');
  assert.equal(error, null);
  const files = await readdir(new URL('../src/i18n/locales/', import.meta.url));
  assert.ok(data.some(row => row.code === 'en'));
  for (const { code, native_name } of data) {
    assert.ok(native_name.trim());
    assert.ok(files.includes(code + '.json'), 'Missing dictionary for ' + code);
  }
}

await checkLanguageCatalog();
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
let browser;

// Race the RPCs directly so Realtime and the modal cannot mask a missing database check.
async function checkConcurrentWrites() {
  const start = DateTime.now().setZone('Europe/Madrid').startOf('day').set({ hour: 10 });
  const slot = {
    p_token: TEST_CALENDAR_A,
    p_starts_at: start.toISO(),
    p_ends_at: start.plus({ minutes: 15 }).toISO(),
  };
  async function snapshot() {
    const { data, error } = await db.rpc('get_calendar', {
      p_token: slot.p_token, p_from: slot.p_starts_at, p_until: slot.p_ends_at,
    });
    assert.equal(error, null);
    return data;
  }
  const initial = await snapshot();
  assert.equal(initial.office.language_code, 'en');
  const room = initial.rooms.find(item => item.name === 'Test room');
  assert.ok(room);
  assert.ok(!initial.bookings.some(item => item.room_id === room.id));
  const save = (name, version = {}) => db.rpc('save_booking', {
    ...slot, p_room_id: room.id, p_user_name: name, ...version,
  });
  const archive = version => db.rpc('archive_booking', { p_token: slot.p_token, ...version });
  const creates = await Promise.all([save('First'), save('Second')]);
  assert.equal(creates.filter(result => !result.error).length, 1);
  assert.equal(creates.find(result => result.error).error.code, '23P01');
  const id = creates.find(result => !result.error).data;
  const read = async () => (await snapshot()).bookings.find(item => item.id === id);
  const version = { p_booking_id: id, p_expected_updated_at: (await read()).updated_at };
  const edits = await Promise.all([save('Alpha', version), save('Beta', version)]);
  assert.equal(edits.filter(result => !result.error).length, 1);
  assert.equal(edits.find(result => result.error).error.code, 'PT409');
  const latest = await read();
  assert.equal(latest.user_name, edits[0].error ? 'Beta' : 'Alpha');
  assert.notEqual(latest.updated_at, version.p_expected_updated_at);
  assert.equal((await archive(version)).error.code, 'PT409');
  assert.equal((await save('Missing version', { p_booking_id: id })).error.code, 'PT409');
  const current = { p_booking_id: id, p_expected_updated_at: latest.updated_at };
  const race = await Promise.all([save('Updated', current), archive(current)]);
  assert.equal(race.filter(result => !result.error).length, 1);
  assert.equal(race.find(result => result.error).error.code, 'PT409');
  if (!race[0].error) {
    const updated = await read();
    assert.equal(updated.user_name, 'Updated');
    assert.equal((await archive({ ...current, p_expected_updated_at: updated.updated_at })).error, null);
  }
  assert.equal(await read(), undefined);
  console.log('Concurrent creates, edits and cancellations passed.');
}

async function openCalendar(token, locale = 'en-US') {
  const page = await browser.newPage({ timezoneId: 'America/New_York', locale });
  page.setDefaultTimeout(8000);
  page.on('dialog', dialog => dialog.accept());
  const stats = { reads: 0, signals: 0 };
  page.on('response', response => {
    if (response.url().endsWith('/rpc/get_calendar') && response.ok()) stats.reads++;
  });
  page.on('websocket', socket => {
    socket.on('framereceived', ({ payload }) => {
      if (payload.includes('calendar_changed')) stats.signals++;
    });
  });
  await page.addInitScript(() => {
    window.WebSocket = class extends WebSocket {
      constructor(...args) {
        super(...args);
        window.calendarSocket = this;
      }
    };
  });
  const url = server.resolvedUrls.local[0] + 'calendar/' + token;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.locator('table').waitFor();
  // Wait for the second snapshot taken after the private channel joins.
  await page.waitForFunction(() => performance.getEntriesByType('resource')
    .filter(entry => entry.name.endsWith('/rpc/get_calendar')).length >= 2);
  return { page, stats };
}

try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
  const writer = await openCalendar(TEST_CALENDAR_A);
  const viewer = await openCalendar(TEST_CALENDAR_A, 'ca-ES');
  assert.equal(await viewer.page.title(), en.meta.title);
  const other = await openCalendar(TEST_CALENDAR_B);
  assert.equal(await viewer.page.getByRole('combobox').count(), 0);
  await other.page.getByRole('heading', { name: es.meta.title }).waitFor();
  const otherReads = other.stats.reads;
  const { page } = writer;
  const save = page.getByRole('button', { name: 'Save', exact: true });
  const chip = tab => tab.locator('td[title^="Realtime test"]');
  const times = [];
  async function observe(action, target, state = 'visible') {
    const start = Date.now();
    await action();
    await target.waitFor({ state, timeout: 5000 });
    times.push(Date.now() - start);
  }

  await page.locator('[title="Test room - 17:15"]').click();
  await page.getByPlaceholder('Your name').fill('Realtime test');
  await observe(() => save.click(), chip(viewer.page));
  await chip(viewer.page).click();
  await chip(page).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByPlaceholder('Your name').fill('Realtime test edited');
  await observe(() => save.click(), viewer.page.locator('p').getByText('Realtime test edited', { exact: true }));
  await observe(() => chip(page).dragTo(page.locator('[title="Test room - 16:15"]')),
    viewer.page.getByText('16:15 - 16:30', { exact: true }));
  await chip(page).click();
  await observe(() => page.getByRole('button', { name: 'Cancel booking' }).click(),
    viewer.page.getByText(en.booking.details), 'hidden');
  await chip(viewer.page).waitFor({ state: 'hidden' });
  // Interrupt a real socket. The next join must reload the missed snapshot.
  const beforeReconnect = viewer.stats.reads;
  await viewer.page.evaluate(() => window.calendarSocket.close());
  await page.locator('[title="Test room - 17:15"]').click();
  await page.getByPlaceholder('Your name').fill('Realtime test after reconnect');
  await save.click();
  await chip(viewer.page).waitFor();
  assert.ok(viewer.stats.reads > beforeReconnect);
  await chip(viewer.page).click();
  await viewer.page.getByRole('button', { name: en.common.edit, exact: true }).click();
  await chip(page).click();
  await page.getByRole('button', { name: 'Cancel booking' }).click();
  await viewer.page.getByText(en.errors.stale).waitFor();
  assert.ok(await viewer.page.getByRole('button', { name: en.common.save, exact: true }).isDisabled());
  assert.equal(await chip(other.page).count(), 0);
  assert.equal(other.stats.reads, otherReads);
  assert.equal(other.stats.signals, 0);
  assert.ok(viewer.stats.signals >= 4);
  console.log('Create, edit, move, archive (ms)', times);
  console.log('Same company', viewer.stats, 'Other company', other.stats);
  await checkConcurrentWrites();
} finally {
  await browser?.close();
  await server.close();
}
