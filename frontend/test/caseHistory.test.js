import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { isoToTime, isoLabel, commentUpdates, buildCaseHistory, duration } from '../src/utils/caseHistory.js';

const DB_PATH = fileURLToPath(new URL('../../backend/data/seafarers.db', import.meta.url));
const now = new Date(Date.UTC(2026, 10, 30));
const json = list => JSON.stringify(list);

test('a partial ISO date is a time at its first day, and labelled at its precision', () => {
  assert.equal(isoToTime('2025-10-08'), Date.UTC(2025, 9, 8));
  assert.equal(isoToTime('2025-10'), Date.UTC(2025, 9, 1));
  assert.equal(isoToTime('2025'), Date.UTC(2025, 0, 1));
  assert.equal(isoToTime(null), null);
  assert.equal(isoToTime('soon'), null);
  assert.equal(isoLabel('2026-06-30'), '30 June 2026');
  assert.equal(isoLabel('2004-10'), 'October 2004');
  assert.equal(isoLabel('2004'), '2004');
});

test('the case text splits on its dated headings, and is one undated update without them', () => {
  assert.deepEqual(commentUpdates('30 June 2026: ITF\nRepatriated.\n\n31 October 2025: Belize\nNoted.'), [
    { date: '2026-06-30', text: 'ITF\nRepatriated.' },
    { date: '2025-10-31', text: 'Belize\nNoted.' },
  ]);
  assert.deepEqual(commentUpdates('No dates here.'), [{ date: null, text: 'No dates here.' }]);
  assert.deepEqual(commentUpdates(''), []);
});

test('durations read as days, months, then years', () => {
  const day = 86_400_000;
  assert.equal(duration(21 * day), '21 days');
  assert.equal(duration(302 * day), '10 months');
  assert.equal(duration(800 * day), '2 years 2 months');
});

// Shaped like Greta (1482): pending from the notification, paid and
// repatriated on one day, with the update that reported it.
const greta = {
  abandonment_id: '1482',
  ship_status: 'resolved',
  abandonment_date: '1 September 2025',
  notification_date: '11 October 2025',
  payment_status: json([
    { date: '2026-06-30', status: 'Paid', detail: '' },
    { date: '2025-10-11', status: 'Payment Pending', detail: 'Outstanding wages' },
  ]),
  repatriation_status: json([
    { date: '2026-06-30', status: 'Repatriated', detail: '' },
    { date: '2025-10-11', status: 'Repatriation pending', detail: '' },
  ]),
  actions_taken: json([{ date: '2025-10-09', status: 'Flag State informed', detail: 'ITF reported it' }]),
  comments: '30 June 2026: ITF\nCrew repatriated with their owed wages.',
};

test('a lane runs oldest first, segment to segment, and a resolved case has no tail', () => {
  const h = buildCaseHistory(greta, [], now);
  const pay = h.lanes.find(l => l.type === 'payment');
  assert.deepEqual(pay.segments.map(s => s.status), ['Payment Pending', 'Paid']);
  assert.equal(pay.segments[0].to, pay.segments[1].from, 'they meet');
  assert.equal(pay.segments[1].to, h.range[1], 'the last runs to the end');
  assert.equal(pay.tail, null);
  assert.equal(h.headline, 'Recorded as paid and repatriated on 30 June 2026, 10 months after the abandonment.');
});

test('an open case\'s lane stops at its last dated entry, and a tail runs on to today', () => {
  const h = buildCaseHistory({ ...greta, ship_status: '', payment_status: json([{ date: '2025-10-11', status: 'Payment Pending' }]) }, [], now);
  const pay = h.lanes.find(l => l.type === 'payment');
  assert.equal(pay.segments.at(-1).to, isoToTime('2026-06-30'), 'the last thing the ILO dated');
  assert.deepEqual(pay.tail, { from: isoToTime('2026-06-30'), to: now.getTime(), cut: false });
  assert.equal(h.range[1], now.getTime());
});

test('a case quiet for longer than its whole story stops the strip short of today', () => {
  const pending = list => json([{ date: '2025-10-11', status: list }]);
  const quiet = { ...greta, ship_status: 'disputed', comments: '', payment_status: pending('Payment Pending'), repatriation_status: pending('Repatriation pending') };
  const h = buildCaseHistory(quiet, [], new Date(Date.UTC(2029, 0, 1)));
  assert.equal(h.cut, true);
  assert.ok(h.range[1] < Date.UTC(2026, 0, 1), 'ends soon after the last dated entry');
  assert.equal(h.lanes.find(l => l.type === 'payment').tail.cut, true);
  assert.equal(h.sinceLast, '3 years 3 months', 'since 11 October 2025');
});

test('everything dated on one day is one entry in the feed', () => {
  const h = buildCaseHistory(greta, [], now);
  const day = h.days.find(d => d.iso === '2026-06-30');
  assert.deepEqual(day.items.map(i => i.type), ['payment', 'repatriation', 'update']);
  assert.deepEqual(h.days.map(d => d.iso), ['2026-06-30', '2025-10-11', '2025-10-09', '2025-09-01'], 'newest first');
});

test('undated entries go to their own list, and a lane with only those says so', () => {
  const h = buildCaseHistory({ ...greta, payment_status: json([{ date: null, status: 'Paid', detail: '' }]) }, [], now);
  const pay = h.lanes.find(l => l.type === 'payment');
  assert.deepEqual(pay.segments, []);
  assert.equal(pay.undatedStatus, 'Paid');
  assert.deepEqual(h.undated.map(i => i.type), ['payment']);
});

test('the site\'s own status changes come only from rows whose status differs', () => {
  const rows = [
    { scraped_at: '2026-07-08T13:11:47Z', ship_status: 'resolved' },
    { scraped_at: '2026-05-22T14:31:59Z', ship_status: '' },
    { scraped_at: '2026-06-22T19:23:20Z', ship_status: '' },
    { scraped_at: '2026-07-02T09:32:01Z', ship_status: 'resolved' },
  ];
  const seen = buildCaseHistory(greta, rows, now).milestones.filter(m => m.type === 'seen');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].iso, '2026-07-02');
  assert.equal(seen[0].label, 'This site saw the status change from Unresolved to Resolved');
});

test('every case in the committed database builds, inside its own range', () => {
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  const rows = db.prepare(`SELECT * FROM ships ORDER BY abandonment_id, scraped_at`).all();
  db.close();
  const byCase = Map.groupBy(rows, r => r.abandonment_id);
  assert.ok(byCase.size > 1000);
  for (const [id, history] of byCase) {
    const h = buildCaseHistory(history.at(-1), history, now);
    if (!h.range) continue;
    const [start, end] = h.range;
    for (const day of h.days) assert.ok(day.time >= start && day.time <= end, `case ${id}: ${day.iso} outside its range`);
    for (const lane of h.lanes) {
      for (const s of lane.segments) assert.ok(s.from <= s.to && s.to <= end, `case ${id}: ${lane.type} segment runs backwards`);
      if (lane.tail) assert.ok(lane.tail.from <= lane.tail.to, `case ${id}: ${lane.type} tail runs backwards`);
    }
  }
});
