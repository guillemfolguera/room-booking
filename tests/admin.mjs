import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { DateTime } from 'luxon';
import { preview } from 'vite';
import en from '../src/i18n/locales/en.json' with { type: 'json' };
import ca from '../src/i18n/locales/ca.json' with { type: 'json' };

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
  const page = await browser.newPage({ locale: 'en-US', timezoneId: 'Europe/Madrid', viewport: { width: 390, height: 844 },
    permissions: ['clipboard-read','clipboard-write'] });
  page.setDefaultTimeout(6000);
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  const base = server.resolvedUrls.local[0];
  const button = name => page.getByRole('button', { name, exact: true });
  const heading = name => page.getByRole('heading', { name, exact: true }).waitFor();
  const hourField = (scope, name) => scope.getByRole('combobox', { name, exact: true });
  const deleteRoomButton = (scope, language, name) => scope.getByRole('button', {
    name: language.admin.deleteNamedRoom.replace('{{name}}', name), exact: true,
  });
  const highlightedHour = field => field.evaluate(control =>
    document.getElementById(control.getAttribute('aria-activedescendant'))?.textContent);
  const optionColors = option => option.evaluate(element => {
    const style = getComputedStyle(element);
    return [style.color, style.backgroundColor];
  });
  const checkVisibleOptions = async (menu, expected = 6) => {
    const visible = await menu.evaluate(list => {
      const bounds = list.getBoundingClientRect();
      return [...list.children].filter(option => {
        const row = option.getBoundingClientRect();
        return row.top >= bounds.top - 1 && row.bottom <= bounds.bottom + 1;
      }).length;
    });
    assert.equal(visible, expected, await menu.getAttribute('aria-label'));
  };
  const isSecondVisibleOption = option => option.evaluate(element => {
    const previous = element.previousElementSibling.getBoundingClientRect();
    const menu = element.parentElement.getBoundingClientRect();
    return Math.abs(previous.top - menu.top) < 1 && element.getBoundingClientRect().bottom <= menu.bottom;
  });
  const selectHour = async (field, time) => {
    await field.click();
    await page.getByRole('option', { name: time, exact: true }).click();
  };
  const email = randomUUID() + '@example.com';
  const password = randomBytes(16).toString('hex');
  const id = randomUUID();
  const user = { id, email, user_metadata: {}, aud: 'authenticated' };
  const token = randomBytes(32).toString('hex');
  let company;
  const rooms = [];
  let bookingCountRequests = 0;
  let rejectRoomDeletion = false;
  let lastOfficeWrite;
  let officeSaves = 0;
  // Intercept Auth and PostgREST to exercise the UI without sending mail or creating data.
  await page.route('**/auth/v1/**', async route => {
    const req = route.request();
    if (req.url().includes('/signup')) {
      user.user_metadata = req.postDataJSON().data;
      return route.fulfill({ json: user });
    }
    if (req.url().includes('/token')) return route.fulfill({ json: {
      access_token: randomUUID(), refresh_token: randomUUID(), token_type: 'bearer',
      expires_in: 3600, user,
    } });
    return route.fulfill({ json: user });
  });
  await page.route('**/rest/v1/**', async route => {
    const req = route.request();
    if (req.url().includes('/languages')) return route.fulfill({ json: [
      { code:'ca', native_name:'Català' }, { code:'en', native_name:'English' },
    ] });
    if (req.url().includes('/bookings')) {
      bookingCountRequests++;
      return route.fulfill({ status: 403 });
    }
    if (req.url().includes('/rpc/save_office')) {
      officeSaves++;
      const data = req.postDataJSON();
      lastOfficeWrite = data;
      if (rejectRoomDeletion && data.p_changes.some(room => room.status === 'archived')) {
        return route.fulfill({ status: 500, json: { code: 'XX000' } });
      }
      const updated_at = new Date().toISOString();
      for (const room of data.p_changes) {
        const existing = rooms.find(row => row.id === room.id);
        if (existing) Object.assign(existing, room, { updated_at });
        else rooms.push({ ...room, id: randomUUID(), updated_at });
      }
      rooms.sort((a, b) => a.position - b.position);
      assert.equal(new Set(rooms.map(room => room.position)).size, rooms.length);
      company = { ...company, updated_at, timezone: data.p_timezone, opening_time: data.p_opening_time,
        closing_time: data.p_closing_time, working_days: data.p_working_days };
      return route.fulfill({ json: { updated_at, rooms } });
    }
    if (req.url().includes('/rooms')) return route.fulfill({ json: rooms });
    if (req.method() === 'GET') return route.fulfill({ json: company ? [company] : [] });
    company = { timezone: null, opening_time: null, closing_time: null, working_days: null, ...company, ...req.postDataJSON(), id, booking_token: token, status:'active', updated_at: new Date().toISOString() };
    return route.fulfill({ json: company });
  });
  await page.goto(base);
  await heading(en.admin.login);
  await page.getByRole('link', { name:en.admin.register }).click();
  await heading(en.admin.register);
  assert.equal(await page.locator('input[type=time]').count(), 0);
  assert.equal(await page.getByLabel(en.admin.zone, { exact: true }).count(), 0);
  assert.equal(await page.getByText(en.admin.days, { exact: true }).count(), 0);
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(password);
  await page.locator('[autocomplete=organization]').fill('Studio');
  await page.getByRole('combobox', { name: en.admin.language, exact: true }).click();
  await checkVisibleOptions(page.getByRole('listbox'), 2);
  await page.getByRole('option', { name: /^Catal/ }).click();
  await button(en.admin.register).click();
  await heading(en.admin.inbox);
  assert.equal(user.user_metadata.office.company_name, 'Studio');
  assert.equal(user.user_metadata.office.language_code, 'ca');
  assert.deepEqual(user.user_metadata.office, { company_name: 'Studio', language_code: 'ca' });
  await page.getByRole('link', { name:en.admin.login }).click();
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(password);
  await button(en.admin.login).click();
  await heading(ca.admin.officeSettings);
  await heading(ca.admin.calendarSetup);
  let setup = page.getByRole('dialog');
  const setupTitle = setup.getByRole('heading', { name: ca.admin.calendarSetup, exact: true });
  await setupTitle.and(setup.locator(':focus')).waitFor();
  assert.ok(await setupTitle.evaluate(element => {
    const style = getComputedStyle(element);
    return style.outlineStyle === 'none' || style.outlineColor === 'rgba(0, 0, 0, 0)';
  }));
  const closeSetup = setup.getByRole('button', { name: ca.common.close, exact: true });
  await page.keyboard.press('Tab');
  await closeSetup.and(setup.locator(':focus-visible')).waitFor();
  await page.keyboard.press('Tab');
  await hourField(setup, ca.admin.zone).and(setup.locator(':focus')).waitFor();
  await page.setViewportSize({ width: 390, height: 400 });
  const scrollForm = setup.locator('form');
  assert.ok(await scrollForm.evaluate(form =>
    form.scrollHeight > form.clientHeight &&
    form.getBoundingClientRect().right < form.closest('dialog').getBoundingClientRect().right));
  await button(ca.admin.saveAndContinue).scrollIntoViewIfNeeded();
  assert.ok(await scrollForm.evaluate(form => form.scrollTop > 0));
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await setup.getByRole('heading', { name: ca.admin.schedule }).count(), 1);
  assert.equal(await setup.getByRole('heading', { name: ca.admin.rooms }).count(), 0);
  const setupZone = setup.getByRole('combobox', { name: ca.admin.zone, exact: true });
  assert.match(await setupZone.textContent(), /^Espanya\/Madrid \(UTC\+/);
  await page.clock.setFixedTime(new Date('2026-01-15T12:00:00Z'));
  await setupZone.click();
  const setupZones = setup.getByRole('listbox', { name: ca.admin.zone, exact: true });
  const searchZone = setup.getByRole('combobox', { name: ca.admin.timeZoneSearch, exact: true });
  const madrid = setupZones.getByRole('option', { name: /^Espanya\/Madrid/, selected: true });
  await madrid.getByText('UTC+01:00').waitFor();
  await checkVisibleOptions(setupZones);
  assert.ok(await isSecondVisibleOption(madrid));
  const selectedColors = await optionColors(madrid);
  await searchZone.fill('espana');
  assert.equal(await setupZones.getByRole('option').count(), 3);
  await checkVisibleOptions(setupZones, 3);
  await setupZones.getByRole('option', { name: /^Espanya\/Canàries/ }).getByText('UTC+00:00').waitFor();
  await setupZones.getByRole('option', { name: /^Espanya\/Ceuta/ }).waitFor();
  await searchZone.fill('barcelona');
  assert.equal(await setupZones.getByRole('option').count(), 1);
  await madrid.waitFor();
  await searchZone.fill('kathmandu');
  await setupZones.getByRole('option', { name: /^Nepal\/Kathmandu/ }).getByText('UTC+05:45').waitFor();
  await searchZone.fill('zzzzzz');
  await setup.getByText(ca.admin.timeZoneNoResults, { exact: true }).waitFor();
  await searchZone.press('Escape');
  await setupZones.waitFor({ state: 'hidden' });
  assert.ok(await setup.isVisible());
  assert.match(await setupZone.textContent(), /^Espanya\/Madrid \(UTC\+/);
  await page.clock.setFixedTime(new Date('2026-07-15T12:00:00Z'));
  await setupZone.click();
  await madrid.getByText('UTC+02:00').waitFor();
  await madrid.click();
  await setupZones.waitFor({ state: 'hidden' });
  await setupZone.getByText('UTC+02:00').waitFor();
  await setupZone.click();
  await searchZone.press('Tab');
  await hourField(setup, ca.admin.open).and(setup.locator(':focus')).waitFor();
  await setupZones.waitFor({ state: 'hidden' });
  assert.ok(await setup.locator('.schedule-fields').evaluate(grid => {
    const [zone, opening, closing] = grid.querySelectorAll('[role=combobox], input');
    return zone.getBoundingClientRect().bottom < opening.getBoundingClientRect().top &&
      opening.getBoundingClientRect().top === closing.getBoundingClientRect().top;
  }));
  assert.equal(company.timezone, null);
  assert.equal(company.opening_time, null);
  assert.equal(company.closing_time, null);
  assert.equal(await hourField(setup, ca.admin.open).textContent(), ca.admin.choose);
  assert.equal(await hourField(setup, ca.admin.close).textContent(), ca.admin.choose);
  assert.equal(await setup.getByRole('checkbox', { checked: true }).count(), 0);
  assert.equal(await setup.locator('input[readonly]').count(), 0);
  await button(ca.common.close).click();
  const share = button(ca.admin.shareTab);
  await share.click();
  await heading(ca.admin.calendarSetup);
  await heading(ca.admin.calendarSetup);
  setup = page.getByRole('dialog');
  const setupOpening = hourField(setup, ca.admin.open);
  const setupClosing = hourField(setup, ca.admin.close);
  const savesBeforeSetupValidation = officeSaves;
  assert.equal(await setup.getByRole('alert').count(), 0);
  await button(ca.admin.saveAndContinue).click();
  await setupOpening.and(setup.locator(':focus')).waitFor();
  assert.deepEqual(await setup.getByRole('alert').allTextContents(),
    [ca.admin.openingRequired, ca.admin.closingRequired, ca.admin.workingDayRequired]);
  assert.equal(await setup.locator('[aria-invalid=true]').count(), 3);
  assert.equal(officeSaves, savesBeforeSetupValidation);
  await setupClosing.click();
  assert.equal(await highlightedHour(setupClosing), '19:00');
  await setupClosing.press('Escape');
  assert.equal(await setupClosing.textContent(), ca.admin.choose);
  await setupOpening.click();
  const hours = setup.getByRole('listbox', { name: ca.admin.open }).getByRole('option');
  assert.equal(await highlightedHour(setupOpening), '08:00');
  await checkVisibleOptions(setup.getByRole('listbox'));
  const suggestedOpening = hours.and(setup.getByRole('option', { name: '08:00', exact: true }));
  assert.ok(await isSecondVisibleOption(suggestedOpening));
  assert.deepEqual(await optionColors(suggestedOpening), selectedColors);
  assert.equal(await setup.getByRole('option', { selected: true }).count(), 0);
  assert.equal(await hours.count(), 24);
  assert.equal(await hours.first().textContent(), '00:00');
  assert.equal(await hours.last().textContent(), '23:00');
  await hours.nth(19).click();
  assert.deepEqual(await setup.getByRole('alert').allTextContents(),
    [ca.admin.closingRequired, ca.admin.workingDayRequired]);
  await setupClosing.click();
  assert.equal(await highlightedHour(setupClosing), '20:00');
  await setupClosing.press('Escape');
  await selectHour(setupOpening, '23:00');
  await setupClosing.press('ArrowDown');
  assert.equal(await highlightedHour(setupClosing), '24:00');
  await setupClosing.press('Escape');
  assert.equal(await setupClosing.textContent(), ca.admin.choose);
  await selectHour(setupClosing, '09:00');
  await selectHour(setupOpening, '09:00');
  assert.equal(await setupClosing.textContent(), '09:00');
  assert.deepEqual(await setup.getByRole('alert').allTextContents(),
    [ca.admin.closingAfterOpening, ca.admin.workingDayRequired]);
  await setup.getByRole('checkbox', { checked: false }).first().click();
  assert.equal(await setup.getByText(ca.admin.workingDayRequired).count(), 0);
  await button(ca.admin.saveAndContinue).click();
  await setupClosing.locator('+ p[role=alert]').getByText(ca.admin.closingAfterOpening).waitFor();
  await setupClosing.and(setup.locator(':focus')).waitFor();
  assert.equal(officeSaves, savesBeforeSetupValidation);
  await selectHour(setupClosing, '18:00');
  assert.equal(await setup.getByText(ca.admin.closingAfterOpening).count(), 0);
  await setupClosing.click();
  const selectedClosing = setup.getByRole('option', { name: '18:00', exact: true, selected: true });
  assert.ok(await isSecondVisibleOption(selectedClosing));
  assert.deepEqual(await optionColors(selectedClosing), selectedColors);
  await setupClosing.press('Escape');
  await page.setViewportSize({ width: 1280, height: 900 });
  const scheduleStepBounds = await setup.boundingBox();
  await button(ca.admin.saveAndContinue).click();
  await setup.getByRole('heading', { name: ca.admin.rooms, exact: true }).waitFor();
  assert.deepEqual(await setup.boundingBox(), scheduleStepBounds);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await setup.getByRole('heading', { name: ca.admin.schedule }).count(), 0);
  assert.equal(company.opening_time, '09:00');
  assert.equal(company.timezone, 'Europe/Madrid');
  assert.equal(rooms.length, 0);
  await button(ca.common.close).click();
  await page.reload();
  await setup.getByRole('heading', { name: ca.admin.rooms, exact: true }).waitFor();
  const addSetupRoom = setup.getByRole('button', { name: ca.admin.add, exact: true });
  const names = setup.getByLabel(ca.admin.roomName, { exact: true });
  const setupEmpty = setup.getByText(ca.admin.noRooms, { exact: true });
  await setupEmpty.waitFor();
  const emptyHint = await setupEmpty.boundingBox();
  const emptyAddButton = await addSetupRoom.boundingBox();
  assert.ok(emptyHint && emptyAddButton && emptyAddButton.y - (emptyHint.y + emptyHint.height) <= 20);
  assert.ok(await button(ca.admin.saveAndFinish).isDisabled());
  await addSetupRoom.click();
  await names.first().and(setup.locator(':focus')).waitFor();
  assert.equal(await names.first().getAttribute('placeholder'), ca.admin.roomName);
  const firstSetupRow = await setup.locator('.room-table tbody tr').first().boundingBox();
  const firstRoomAddButton = await addSetupRoom.boundingBox();
  assert.ok(firstSetupRow && firstRoomAddButton && firstRoomAddButton.y - (firstSetupRow.y + firstSetupRow.height) <= 20);
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const [nameWidth, capacityWidth] = await setup.locator('.room-table tbody tr').first().evaluate(row =>
      [row.cells[1].getBoundingClientRect().width, row.cells[2].getBoundingClientRect().width]);
    assert.ok(Math.abs(nameWidth - 2 * capacityWidth) < 1,
      `Room name should have twice the capacity column width at ${width}px (${nameWidth}px and ${capacityWidth}px)`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await setup.getByRole('button', { name: ca.admin.removeRoom, exact: true }).click();
  await setupEmpty.waitFor();
  const emptyRoomStep = await setup.boundingBox();
  for (let count = 0; count < 10; count++) {
    await addSetupRoom.click();
    await names.nth(count).waitFor();
  }
  assert.ok(await addSetupRoom.isDisabled());
  await setup.getByText(ca.admin.roomLimit.replace('{{count}}', '10'), { exact: true }).waitFor();
  assert.deepEqual(await setup.boundingBox(), emptyRoomStep);
  const roomList = setup.locator('.room-list');
  assert.ok(await roomList.evaluate(list => list.scrollHeight > list.clientHeight));
  const roomStepFooter = await button(ca.admin.saveAndFinish).boundingBox();
  assert.ok(emptyRoomStep && roomStepFooter &&
    roomStepFooter.y + roomStepFooter.height < emptyRoomStep.y + emptyRoomStep.height);
  for (const [width, height, minimum] of [[1280, 900, 5], [390, 600, 3], [390, 540, 2]]) {
    await page.setViewportSize({ width, height });
    const bounds = await setup.boundingBox();
    assert.ok(bounds && bounds.y >= 23.5 && height - bounds.y - bounds.height >= 23.5);
    const visibleRooms = await roomList.evaluate(list => {
      list.scrollTop = 0;
      const top = list.querySelector('thead').getBoundingClientRect().bottom;
      const bottom = list.getBoundingClientRect().bottom;
      return [...list.querySelectorAll('tbody tr')].filter(room => {
        const bounds = room.getBoundingClientRect();
        return bounds.top >= top - 1 && bounds.bottom <= bottom + 1;
      }).length;
    });
    assert.ok(visibleRooms >= minimum, `Expected ${minimum} visible rooms at ${width}×${height}, found ${visibleRooms}`);
  }
  await page.setViewportSize({ width: 390, height: 600 });
  const setupHeaderPosition = await setup.locator('thead').evaluate(head => {
    const list = head.closest('.room-list');
    const table = head.closest('table');
    const top = list.getBoundingClientRect().top + list.clientTop;
    list.scrollTop = 60;
    return {
      top, headerTop: head.getBoundingClientRect().top, tableTop: table.getBoundingClientRect().top,
      paddingTop: parseFloat(getComputedStyle(list).paddingTop),
    };
  });
  assert.ok(setupHeaderPosition.tableTop < setupHeaderPosition.top &&
    setupHeaderPosition.headerTop >= setupHeaderPosition.top - 1 &&
    setupHeaderPosition.headerTop <= setupHeaderPosition.top + setupHeaderPosition.paddingTop + 1,
  JSON.stringify(setupHeaderPosition));
  await page.setViewportSize({ width: 390, height: 844 });
  for (let count = 10; count > 2; count--) {
    await setup.getByRole('button', { name: ca.admin.removeRoom, exact: true }).last().click();
  }
  assert.ok(await addSetupRoom.isEnabled());
  const capacities = setup.getByLabel(ca.admin.capacity, { exact: true });
  assert.equal(await capacities.first().inputValue(), '');
  assert.equal(await capacities.first().getAttribute('aria-invalid'), 'false');
  const setupSaves = officeSaves;
  await button(ca.admin.saveAndFinish).click();
  await names.first().and(setup.locator(':focus')).waitFor();
  assert.equal(officeSaves, setupSaves);
  await names.nth(0).fill('Studio A');
  await names.nth(1).fill('Studio B');
  await names.nth(1).fill('Studio A');
  await setup.getByRole('button', { name: ca.admin.increaseCapacity, exact: true }).first().click();
  assert.equal(await capacities.first().inputValue(), '1');
  assert.ok(await setup.getByRole('button', { name: ca.admin.decreaseCapacity, exact: true }).first().isDisabled());
  await capacities.nth(1).fill('8');
  assert.equal(await setup.getByText(ca.admin.duplicateRoomName, { exact: true }).count(), 0);
  await button(ca.admin.saveAndFinish).click();
  await names.last().and(setup.locator(':focus')).waitFor();
  assert.equal(officeSaves, setupSaves);
  assert.equal(await setup.getByText(ca.admin.duplicateRoomName).count(), 1);
  assert.equal(await names.first().getAttribute('aria-invalid'), 'false');
  assert.equal(await names.last().getAttribute('aria-invalid'), 'true');
  assert.equal(rooms.length, 0);
  await names.nth(1).fill('Studio B');
  await button(ca.admin.saveAndFinish).click();
  await heading(ca.admin.shareTab);
  assert.deepEqual(rooms.map(room => [room.name, room.capacity, room.position]), [['Studio A', 1, 0], ['Studio B', 8, 1]]);
  const schedule = page.locator('#office-form');
  await button(ca.common.close).click();
  assert.ok(await deleteRoomButton(schedule, ca, 'Studio A').isEnabled());
  assert.ok(await deleteRoomButton(schedule, ca, 'Studio B').isEnabled());
  const lastDay = schedule.getByRole('checkbox', { checked: true });
  const savesBeforeClearingDays = officeSaves;
  await lastDay.uncheck();
  assert.equal(await schedule.getByRole('checkbox', { checked: true }).count(), 0);
  assert.equal(await schedule.getByText(ca.admin.workingDayRequired).count(), 0);
  await page.locator('.save-bar .primary').click();
  await schedule.getByText(ca.admin.workingDayRequired).waitFor();
  assert.equal(officeSaves, savesBeforeClearingDays);
  await schedule.getByRole('checkbox').first().check();
  assert.equal(await schedule.getByText(ca.admin.workingDayRequired).count(), 0);
  await page.reload();
  await heading(ca.admin.officeSettings);
  await page.getByLabel(ca.admin.roomName, { exact: true }).first().waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0);
  await page.setViewportSize({ width: 1280, height: 900 });
  await schedule.getByRole('combobox', { name: ca.admin.zone, exact: true }).click();
  const officeZoneSearch = page.getByRole('combobox', { name: ca.admin.timeZoneSearch, exact: true });
  await officeZoneSearch.fill('espanya');
  await page.getByRole('option', { name: /^Espanya\/Madrid/, selected: true }).waitFor();
  await officeZoneSearch.press('Escape');
  const schedulePanel = await schedule.locator('section').first().boundingBox();
  const addRoom = await button(ca.admin.add).boundingBox();
  const firstRoom = await page.getByLabel(ca.admin.roomName, { exact: true }).first().boundingBox();
  assert.ok(schedulePanel && addRoom && firstRoom &&
    addRoom.y > schedulePanel.y + schedulePanel.height && addRoom.y > firstRoom.y + firstRoom.height);
  const firstRoomCapacity = await schedule.locator('.room-capacity').first().boundingBox();
  const firstRoomDelete = await deleteRoomButton(schedule, ca, 'Studio A').boundingBox();
  assert.ok(firstRoomCapacity && firstRoomDelete && firstRoom.width > firstRoomCapacity.width &&
    firstRoomDelete.x - (firstRoomCapacity.x + firstRoomCapacity.width) <= 8);
  assert.ok(await schedule.locator('.schedule-fields').evaluate(grid => {
    const [zone, opening, closing] = [...grid.querySelectorAll('[role=combobox], input')].map(el => el.getBoundingClientRect());
    return zone.top === opening.top && opening.top === closing.top &&
      Math.abs(zone.width - 2 * opening.width) < 1 && Math.abs(opening.width - closing.width) < 1;
  }));
  const roomTable = page.getByRole('table', { name: ca.admin.rooms });
  const roomNames = roomTable.getByLabel(ca.admin.roomName, { exact: true });
  const firstRoomName = roomNames.first();
  const maxCapacity = roomTable.getByLabel(ca.admin.capacity, { exact: true });
  const nameRequired = roomTable.getByText(ca.admin.roomNameRequired, { exact: true });
  const capacityMinimum = roomTable.getByText(ca.admin.capacityMinimum.replace('{{min}}', '1'), { exact: true });
  const capacityMaximum = roomTable.getByText(ca.admin.capacityMaximum.replace('{{max}}', '99'), { exact: true });
  assert.equal(await roomTable.getByRole('columnheader', { name: ca.admin.capacity }).count(), 1);
  assert.deepEqual(await maxCapacity.evaluateAll(inputs => inputs.map(input => input.value)), ['1', '8']);
  assert.deepEqual(await maxCapacity.locator('..').allTextContents(), ['', '']);
  const saveChanges = page.locator('.save-bar .primary');
  await button(ca.admin.add).click();
  assert.equal(await roomNames.count(), 3);
  assert.ok(await roomNames.last().evaluate(input => input === document.activeElement));
  assert.equal(await roomNames.last().getAttribute('placeholder'), ca.admin.roomName);
  assert.equal(await maxCapacity.last().getAttribute('placeholder'), null);
  assert.ok(await saveChanges.isEnabled());
  assert.equal(await maxCapacity.last().inputValue(), '');
  assert.equal(await maxCapacity.last().getAttribute('aria-invalid'), 'false');
  assert.equal(await capacityMinimum.count(), 0);
  const savesBeforeValidation = officeSaves;
  await roomNames.last().fill('Studio C');
  await saveChanges.click();
  await roomTable.getByText(ca.admin.capacityRequired, { exact: true }).waitFor();
  await maxCapacity.last().and(roomTable.locator(':focus')).waitFor();
  assert.equal(await roomNames.last().inputValue(), 'Studio C');
  assert.equal(officeSaves, savesBeforeValidation);
  await roomNames.last().fill('  studio a ');
  await maxCapacity.last().fill('1.5');
  assert.equal(await roomTable.getByText(ca.admin.duplicateRoomName).count(), 0);
  assert.equal(await firstRoomName.getAttribute('aria-invalid'), 'false');
  assert.equal(await roomNames.last().getAttribute('aria-invalid'), 'false');
  await roomTable.getByText(ca.admin.capacityInvalid, { exact: true }).waitFor();
  await maxCapacity.last().fill('');
  await capacityMinimum.waitFor();
  await button(ca.admin.removeRoom).click();
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.equal(await saveChanges.count(), 0);
  const increaseCapacity = roomTable.getByRole('button', { name: ca.admin.increaseCapacity, exact: true }).first();
  const decreaseCapacity = roomTable.getByRole('button', { name: ca.admin.decreaseCapacity, exact: true }).first();
  await firstRoomName.fill('');
  await maxCapacity.first().fill('');
  assert.equal(await nameRequired.count(), 0);
  assert.equal(await capacityMinimum.count(), 0);
  await saveChanges.click();
  await nameRequired.waitFor();
  await capacityMinimum.waitFor();
  await firstRoomName.and(roomTable.locator(':focus')).waitFor();
  assert.equal(officeSaves, savesBeforeValidation);
  await firstRoomName.fill('Studio A');
  assert.equal(await nameRequired.count(), 0);
  assert.equal(await capacityMinimum.count(), 1);
  await maxCapacity.first().fill('98');
  await increaseCapacity.click();
  assert.equal(await maxCapacity.first().inputValue(), '99');
  assert.ok(await increaseCapacity.isDisabled());
  await maxCapacity.first().fill('100');
  assert.equal(await capacityMaximum.count(), 0);
  await saveChanges.click();
  await capacityMaximum.waitFor();
  await maxCapacity.first().and(roomTable.locator(':focus')).waitFor();
  assert.equal(officeSaves, savesBeforeValidation);
  await decreaseCapacity.click();
  assert.equal(await maxCapacity.first().inputValue(), '99');
  assert.ok(await saveChanges.isEnabled());
  await page.locator('.save-bar').getByRole('button', { name: ca.common.cancel }).click();
  await firstRoomName.fill('Studio B');
  assert.equal(await roomTable.getByText(ca.admin.duplicateRoomName).count(), 0);
  await saveChanges.click();
  await firstRoomName.and(roomTable.locator(':focus')).waitFor();
  assert.equal(await roomTable.getByText(ca.admin.duplicateRoomName).count(), 1);
  assert.equal(await firstRoomName.getAttribute('aria-invalid'), 'true');
  assert.equal(await roomNames.last().getAttribute('aria-invalid'), 'false');
  assert.equal(officeSaves, savesBeforeValidation);
  await firstRoomName.fill('Studio A');
  assert.equal(await roomTable.getByText(ca.admin.duplicateRoomName).count(), 0);
  const closingTime = hourField(schedule, ca.admin.close);
  await selectHour(hourField(schedule, ca.admin.open), '19:00');
  assert.equal(await closingTime.textContent(), '18:00');
  await page.locator('.save-bar').getByRole('button', { name: ca.common.cancel }).click();
  await selectHour(closingTime, '08:00');
  assert.equal(await schedule.getByText(ca.admin.closingAfterOpening).count(), 0);
  await saveChanges.click();
  await closingTime.locator('+ p[role=alert]').getByText(ca.admin.closingAfterOpening).waitFor();
  assert.ok(await schedule.locator('.schedule-fields').evaluate(grid => {
    const [zone, opening, closing] = [...grid.querySelectorAll('button[role=combobox]')].map(el => el.getBoundingClientRect());
    const error = grid.querySelector('[role=alert]').getBoundingClientRect();
    return zone.top === opening.top && opening.top === closing.top && error.top >= closing.bottom && error.left === closing.left;
  }));
  await closingTime.and(schedule.locator(':focus')).waitFor();
  assert.equal(officeSaves, savesBeforeValidation);
  await page.locator('.save-bar').getByRole('button', { name: ca.common.cancel }).click();
  await selectHour(hourField(schedule, ca.admin.open), '08:00');
  await firstRoomName.fill('Updated');
  await maxCapacity.last().fill('12');
  const writesBeforeDeletion = officeSaves;
  await deleteRoomButton(roomTable, ca, 'Updated').click();
  const deleteDialog = page.getByRole('dialog');
  await deleteDialog.getByText(ca.admin.deleteRoomHint.replace('{{name}}', 'Studio A')).waitFor();
  assert.ok(await deleteDialog.getByRole('button', { name: ca.admin.deleteRoom, exact: true }).isEnabled());
  await deleteDialog.getByRole('button', { name: ca.common.cancel, exact: true }).click();
  assert.equal(officeSaves, writesBeforeDeletion);
  await deleteRoomButton(roomTable, ca, 'Updated').click();
  rejectRoomDeletion = true;
  await deleteDialog.getByRole('button', { name: ca.admin.deleteRoom, exact: true }).click();
  await deleteDialog.getByText(ca.admin.deleteRoomFailed).waitFor();
  rejectRoomDeletion = false;
  await deleteDialog.getByRole('button', { name: ca.common.cancel, exact: true }).click();
  assert.equal(await roomNames.count(), 2);
  assert.equal(rooms[0].status, 'active');
  assert.equal(rooms[1].capacity, 8);
  assert.equal(await maxCapacity.last().inputValue(), '12');
  await page.locator('.save-bar').getByRole('button', { name: ca.common.cancel }).click();
  assert.equal(await roomNames.count(), 2);
  assert.equal(await firstRoomName.inputValue(), 'Studio A');
  assert.equal(await maxCapacity.last().inputValue(), '8');
  assert.equal(await hourField(schedule, ca.admin.open).textContent(), '09:00');
  const dragStart = roomTable.getByRole('button', { name: 'Reordena Studio A' });
  const dragTarget = roomTable.getByRole('rowheader', { name: 'Studio B' });
  const start = await dragStart.boundingBox();
  const target = await dragTarget.boundingBox();
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2, target.y + target.height / 2, { steps: 12 });
  await roomTable.locator('tr[data-dragging=true]').waitFor();
  await page.mouse.up();
  assert.equal(await firstRoomName.inputValue(), 'Studio B');
  assert.equal(rooms[0].name, 'Studio A');
  await page.locator('.save-bar .primary').click();
  await heading(ca.admin.shareTab);
  await button(ca.common.close).click();
  assert.equal(rooms[0].name, 'Studio B');
  await dragStart.focus();
  await page.keyboard.press('Space');
  await roomTable.locator('tr[data-dragging=true]').waitFor();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.keyboard.press('ArrowUp');
  await page.getByText(ca.admin.reorderPosition.replace('{{position}}', '1'), { exact: true }).waitFor();
  await page.keyboard.press('Space');
  assert.equal(await firstRoomName.inputValue(), 'Studio A');
  await page.locator('.save-bar').getByRole('button', { name: ca.common.cancel }).click();
  assert.equal(await firstRoomName.inputValue(), 'Studio B');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.setViewportSize({ width: 390, height: 844 });
  const sidebar = page.locator('.sidebar');
  const officeNav = sidebar.getByRole('link', { name: ca.admin.office, exact: true });
  const officeLabel = officeNav.locator('span');
  assert.equal(await sidebar.getByRole('button').count(), 1);
  await officeLabel.waitFor({ state: 'hidden' });
  const contentLeft = await page.locator('.workspace-header').evaluate(el => el.getBoundingClientRect().left);
  await officeNav.hover();
  await officeLabel.waitFor();
  assert.equal(await page.locator('.workspace-header').evaluate(el => el.getBoundingClientRect().left), contentLeft);
  await page.mouse.move(380, 240);
  await officeLabel.waitFor({ state: 'hidden' });
  await sidebar.getByRole('link', { name: ca.admin.profile, exact: true }).focus();
  await page.keyboard.press('Shift+Tab');
  await page.waitForFunction(() => document.activeElement?.getAttribute('href') === '#/admin');
  await officeLabel.waitFor();
  await page.keyboard.press('Escape');
  await officeLabel.waitFor({ state: 'hidden' });
  const bar = page.locator('.save-bar');
  assert.equal(await bar.count(), 0);
  const officeContent = page.locator('.office-content');
  const bottomPadding = () => officeContent.evaluate(element => parseFloat(getComputedStyle(element).paddingBottom));
  assert.equal(await bottomPadding(), 0);
  const opening = hourField(schedule, ca.admin.open);
  await selectHour(opening, '07:00');
  assert.equal(await bottomPadding(), (await bar.boundingBox()).height);
  await bar.getByRole('button', { name: ca.common.cancel }).click();
  assert.equal(await opening.textContent(), '09:00');
  assert.equal(await bar.count(), 0);
  assert.equal(await bottomPadding(), 0);
  await selectHour(opening, '08:00');
  assert.equal(await page.locator('.sidebar').getByRole('button', { name: ca.admin.shareTab }).count(), 0);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForFunction(() => window.scrollY > 0);
  const shareBounds = await share.boundingBox();
  assert.ok(shareBounds && shareBounds.y >= 0 && shareBounds.y + shareBounds.height < 160);
  await share.click();
  await heading(ca.admin.shareTab);
  const shareDialog = page.getByRole('dialog', { name: ca.admin.shareTab });
  const bookingUrl = base + '#/book/' + token;
  const calendarLink = shareDialog.getByRole('link', { name: ca.admin.view });
  assert.equal(await shareDialog.getByRole('link').count(), 1);
  assert.equal(await calendarLink.getAttribute('href'), bookingUrl);
  assert.equal(await calendarLink.getAttribute('target'), '_blank');
  await shareDialog.getByRole('textbox', { name: ca.admin.url }).click();
  await button(ca.admin.copied).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), bookingUrl);
  await button(ca.common.close).click();
  await share.click();
  await heading(ca.admin.shareTab);
  await page.evaluate(() => navigator.clipboard.writeText(''));
  await button(ca.admin.copy).click();
  await button(ca.admin.copied).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), bookingUrl);
  const [file] = await Promise.all([page.waitForEvent('download'), button(ca.admin.download).click()]);
  assert.equal(file.suggestedFilename(), 'calendar-qr.png');
  await page.keyboard.press('Escape');
  assert.equal(await opening.textContent(), '08:00');
  const contactNav = sidebar.getByRole('link', { name: ca.admin.contact, exact: true });
  await contactNav.click();
  await heading(ca.admin.contact);
  assert.equal(new URL(page.url()).hash, '#/contact');
  assert.equal(await contactNav.getAttribute('aria-current'), 'page');
  assert.equal(await page.locator('main :visible').count(), 0);
  await share.click();
  await heading(ca.admin.shareTab);
  await button(ca.common.close).click();
  await page.getByRole('link', { name:ca.admin.profile }).click();
  await heading(ca.admin.profile);
  await bar.waitFor({ state: 'hidden' });
  await share.click();
  await heading(ca.admin.shareTab);
  await button(ca.common.close).click();
  await page.getByRole('link', { name:ca.admin.office, exact:true }).click();
  await bar.locator('.primary').click();
  await heading(ca.admin.shareTab);
  await button(ca.common.close).click();
  assert.equal(await bar.count(), 0);
  await page.getByRole('link', { name:ca.admin.profile }).click();
  await heading(ca.admin.profile);
  await page.getByRole('combobox', { name: ca.admin.language, exact: true }).click();
  await page.getByRole('option', { name: 'English', exact: true }).click();
  await page.locator('form .primary:visible').first().click();
  await heading(en.admin.profile);
  assert.equal(await page.locator('dialog[open]').count(), 0);
  assert.equal(company.language_code, 'en');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const touch = await page.context().newCDPSession(page);
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const touchOffice = sidebar.getByRole('link', { name: en.admin.office, exact: true });
  await touchOffice.locator('span').waitFor();
  const { x, y, width, height } = await touchOffice.boundingBox();
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart', touchPoints: [{ x: x + width / 2, y: y + height / 2 }],
  });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await heading(en.admin.officeSettings);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const touchTable = page.getByRole('table', { name: en.admin.rooms });
  const touchCapacities = touchTable.getByLabel(en.admin.capacity, { exact: true });
  assert.deepEqual(await touchCapacities.evaluateAll(inputs => inputs.map(input => input.value)), ['8', '1']);
  assert.deepEqual(await touchCapacities.locator('..').allTextContents(), ['', '']);
  await touchTable.scrollIntoViewIfNeeded();
  const touchHandle = await touchTable.getByRole('button', { name: 'Reorder Studio B' }).boundingBox();
  const touchTarget = await touchTable.getByRole('rowheader', { name: 'Studio A' }).boundingBox();
  const touchX = touchHandle.x + touchHandle.width / 2;
  const touchY = touchHandle.y + touchHandle.height / 2;
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: touchX, y: touchY }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: touchX, y: touchY + 10 }] });
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchMove', touchPoints: [{ x: touchX, y: touchTarget.y + touchTarget.height / 2 }],
  });
  await page.getByText(en.admin.reorderPosition.replace('{{position}}', '2'), { exact: true }).waitFor();
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.equal(await touchTable.getByRole('rowheader').first().locator('input').inputValue(), 'Studio A');
  await page.locator('.save-bar').getByRole('button', { name: en.common.cancel }).click();
  company = { ...company, timezone: null, opening_time: null, closing_time: null, working_days: null };
  await page.reload();
  await heading(en.admin.calendarSetup);
  setup = page.getByRole('dialog');
  assert.equal(await setup.getByRole('heading', { name: en.admin.schedule }).count(), 1);
  assert.equal(await setup.getByRole('heading', { name: en.admin.rooms }).count(), 0);
  assert.equal(await button(en.admin.saveAndContinue).count(), 0);
  await setup.getByRole('button', { name: en.common.close, exact: true }).click();
  await selectHour(hourField(schedule, en.admin.open), '08:00');
  await saveChanges.click();
  await bar.waitFor({ state: 'hidden' });
  assert.equal(company.opening_time, '08:00');
  assert.equal(company.closing_time, null);
  assert.equal(company.working_days, null);
  assert.equal(company.timezone, null);
  await heading(en.admin.calendarSetup);
  assert.equal(await hourField(setup, en.admin.open).textContent(), '08:00');
  assert.equal(await hourField(setup, en.admin.close).textContent(), en.admin.choose);
  await setup.getByRole('button', { name: en.common.close, exact: true }).click();
  await schedule.getByRole('checkbox').first().check();
  await saveChanges.click();
  await bar.waitFor({ state: 'hidden' });
  assert.deepEqual(company.working_days, [1]);
  assert.equal(company.opening_time, '08:00');
  assert.equal(company.closing_time, null);
  assert.equal(company.timezone, null);
  await heading(en.admin.calendarSetup);
  assert.ok(await setup.getByRole('checkbox').first().isChecked());
  await setup.getByRole('button', { name: en.common.close, exact: true }).click();
  const savesBeforeRemovingOnlyDay = officeSaves;
  await schedule.getByRole('checkbox').first().uncheck();
  await saveChanges.click();
  await schedule.getByText(en.admin.workingDayRequired, { exact: true }).waitFor();
  assert.equal(officeSaves, savesBeforeRemovingOnlyDay);
  assert.deepEqual(company.working_days, [1]);
  await schedule.getByRole('checkbox').first().check();
  await bar.waitFor({ state: 'hidden' });
  await page.reload();
  await heading(en.admin.calendarSetup);
  assert.equal(await setup.getByRole('checkbox', { checked: true }).count(), 1);
  assert.ok(await setup.getByRole('checkbox').first().isChecked());
  assert.equal(await hourField(setup, en.admin.open).textContent(), '08:00');
  await button(en.admin.saveAndFinish).click();
  await setup.getByText(en.admin.closingRequired, { exact: true }).waitFor();
  await hourField(setup, en.admin.close).and(setup.locator(':focus')).waitFor();
  const englishSetupZone = setup.getByRole('combobox', { name: en.admin.zone, exact: true });
  await englishSetupZone.press('ArrowDown');
  const englishSearchZone = setup.getByRole('combobox', { name: en.admin.timeZoneSearch, exact: true });
  await englishSearchZone.fill('lisbon portugal');
  await englishSearchZone.press('Enter');
  assert.match(await englishSetupZone.textContent(), /^Portugal\/Lisbon \(UTC\+/);
  await selectHour(hourField(setup, en.admin.open), '00:00');
  await selectHour(hourField(setup, en.admin.close), '24:00');
  await button(en.admin.saveAndFinish).click();
  await heading(en.admin.shareTab);
  assert.equal(rooms.length, 2);
  assert.equal(company.timezone, 'Europe/Lisbon');
  assert.equal(company.opening_time, '00:00');
  assert.equal(company.closing_time, '24:00');
  for (let position = 2; position < 11; position++) {
    rooms.push({ id: randomUUID(), position, name: `Room ${position + 1}`, capacity: position === 2 ? 120 : 4,
      status: position === 10 ? 'archived' : 'active', updated_at: new Date().toISOString() });
  }
  await page.reload();
  await page.getByText(en.admin.roomLimit.replace('{{count}}', '10'), { exact: true }).waitFor();
  assert.equal(await hourField(schedule, en.admin.close).textContent(), '24:00');
  assert.equal(await page.getByRole('table', { name: en.admin.rooms }).getByRole('rowheader').count(), 10);
  assert.ok(await button(en.admin.add).isDisabled());
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 650 });
    assert.ok(await touchTable.locator('thead').evaluate(head => {
      const table = head.closest('table');
      const header = document.querySelector('.workspace-header');
      const top = header.getBoundingClientRect().bottom;
      window.scrollBy(0, table.getBoundingClientRect().top - top + 130);
      return table.getBoundingClientRect().top < top &&
        Math.abs(head.getBoundingClientRect().top - top) < 1;
    }));
  }
  await page.setViewportSize({ width: 390, height: 340 });
  assert.ok(await touchTable.locator('thead').evaluate(head => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    const table = head.closest('table');
    const header = document.querySelector('.workspace-header');
    const tableBounds = table.getBoundingClientRect();
    const headBounds = head.getBoundingClientRect();
    const stickyTop = Math.max(tableBounds.top, header.getBoundingClientRect().bottom);
    const expectedTop = Math.min(stickyTop, tableBounds.bottom - headBounds.height);
    return Math.abs(headBounds.top - expectedTop) <= 1;
  }));
  await page.setViewportSize({ width: 390, height: 844 });
  const deletedRoom = { ...rooms[0] };
  const survivor = { ...rooms[1] };
  const previousRevision = company.updated_at;
  await touchTable.getByLabel(en.admin.roomName, { exact: true }).nth(1).fill('Renamed');
  await touchTable.getByLabel(en.admin.capacity, { exact: true }).nth(1).fill('5');
  await selectHour(hourField(schedule, en.admin.open), '01:00');
  const deletedHandle = touchTable.getByRole('button', { name: en.admin.reorderRoom.replace('{{name}}', deletedRoom.name), exact: true });
  await deletedHandle.press('Space');
  await deletedHandle.press('ArrowDown');
  await page.getByText(en.admin.reorderPosition.replace('{{position}}', '2'), { exact: true }).waitFor();
  await deletedHandle.press('Space');
  await deleteRoomButton(touchTable, en, deletedRoom.name).click();
  await deleteDialog.getByText(en.admin.deleteRoomHint.replace('{{name}}', deletedRoom.name)).waitFor();
  await deleteDialog.getByRole('button', { name: en.admin.deleteRoom, exact: true }).click();
  await deleteDialog.waitFor({ state: 'hidden' });
  assert.equal(bookingCountRequests, 0);
  assert.equal(lastOfficeWrite.p_expected_updated_at, previousRevision);
  assert.deepEqual(lastOfficeWrite.p_changes.map(({ id, position, status }) => ({ id, position, status })), [
    { id: deletedRoom.id, position: deletedRoom.position, status: 'archived' },
  ]);
  assert.equal(company.opening_time, '00:00');
  assert.equal(await hourField(schedule, en.admin.open).textContent(), '01:00');
  assert.equal(rooms.find(room => room.id === deletedRoom.id).status, 'archived');
  assert.deepEqual(rooms.find(room => room.id === survivor.id), survivor);
  assert.equal(await touchTable.getByLabel(en.admin.roomName, { exact: true }).first().inputValue(), 'Renamed');
  assert.equal(await touchTable.getByLabel(en.admin.capacity, { exact: true }).first().inputValue(), '5');
  await button(en.admin.add).click();
  await touchTable.getByLabel(en.admin.roomName, { exact: true }).last().fill('  New room  ');
  await touchTable.getByLabel(en.admin.capacity, { exact: true }).last().fill('3');
  await saveChanges.click();
  await heading(en.admin.shareTab);
  assert.equal(rooms.filter(row => row.status === 'active').length, 10);
  assert.equal(rooms[0].status, 'archived');
  assert.equal(rooms[1].name, 'Renamed');
  assert.equal(rooms[1].capacity, 5);
  assert.equal(rooms.at(-1).name, 'New room');
  assert.equal(rooms.at(-1).capacity, 3);
  await button(en.common.close).click();
  await deleteRoomButton(touchTable, en, 'Room 9').click();
  await deleteDialog.getByRole('button', { name: en.admin.deleteRoom, exact: true }).click();
  await deleteDialog.waitFor({ state: 'hidden' });
  assert.equal(rooms.find(room => room.name === 'Room 9').status, 'archived');
  assert.equal(await bar.count(), 0);

  await page.route('**/rest/v1/rpc/get_calendar', route => route.fulfill({ json: {
    office: { ...company, working_days: [1, 2, 3, 4, 5, 6, 7] },
    rooms: rooms.filter(room => room.name === 'Renamed' || room.name === 'New room'),
    bookings: [],
  } }));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(base + '#/book/' + token);
  await page.getByTitle('Renamed - 09:00', { exact: true }).click();
  await heading(en.booking.new);
  const bookingStart = page.getByRole('combobox', { name: en.booking.start, exact: true });
  await bookingStart.click();
  await checkVisibleOptions(page.getByRole('listbox'));
  assert.ok(await isSecondVisibleOption(page.getByRole('option', { selected: true })));
  await page.getByRole('option', { name: '09:15', exact: true }).click();
  assert.equal(await bookingStart.textContent(), '09:15');
  const bookingRoom = page.getByRole('combobox', { name: en.booking.room, exact: true });
  await bookingRoom.press('ArrowDown');
  await checkVisibleOptions(page.getByRole('listbox'), 2);
  await bookingRoom.press('End');
  await bookingRoom.press('Enter');
  assert.match(await bookingRoom.textContent(), /^New room/);
  const bookingDialog = page.getByRole('dialog', { name: en.booking.new });
  assert.ok(await bookingDialog.evaluate(dialog => dialog.matches(':modal') && dialog.contains(document.activeElement)));
  await bookingRoom.click();
  await page.keyboard.press('Escape');
  await page.getByRole('listbox').waitFor({ state: 'hidden' });
  assert.ok(await bookingDialog.isVisible());
  await page.keyboard.press('Escape');
  await bookingDialog.waitFor({ state: 'hidden' });
  await page.getByTitle('Renamed - 23:45', { exact: true }).click();
  const bookingEnd = hourField(page, en.booking.end);
  assert.match(await bookingEnd.textContent(), /^24:00\b/);
  await page.route('**/rest/v1/rpc/save_booking', route => route.fulfill({ json: randomUUID() }));
  await page.getByPlaceholder(en.booking.yourName, { exact: true }).fill('Midnight booking');
  const submission = page.waitForRequest('**/rest/v1/rpc/save_booking');
  await button(en.common.save).click();
  const booking = (await submission).postDataJSON();
  const localStart = DateTime.fromISO(booking.p_starts_at, { zone: company.timezone });
  const localEnd = DateTime.fromISO(booking.p_ends_at, { zone: company.timezone });
  assert.equal(localStart.toFormat('HH:mm'), '23:45');
  assert.equal(localEnd.toISO(), localStart.plus({ days: 1 }).startOf('day').toISO());

  company = { ...company, timezone: null, opening_time: null, closing_time: null, working_days: null };
  await page.addInitScript(() => {
    const resolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions;
    Intl.DateTimeFormat.prototype.resolvedOptions = function () {
      const options = resolvedOptions.call(this);
      delete options.timeZone;
      return options;
    };
  });
  await page.goto(base + '#/admin');
  await page.reload();
  await heading(en.admin.calendarSetup);
  const unavailableZone = hourField(setup, en.admin.zone);
  assert.equal(await unavailableZone.textContent(), en.admin.choose);
  const savesBeforeMissingTimezone = officeSaves;
  await button(en.admin.saveAndFinish).click();
  await setup.getByText(en.admin.timeZoneRequired, { exact: true }).waitFor();
  await unavailableZone.and(setup.locator(':focus')).waitFor();
  assert.equal(officeSaves, savesBeforeMissingTimezone);
  console.log('Registration, calendar setup, room management, sharing and shared dropdowns passed.');
} finally {
  await browser?.close();
  await server.close();
}
