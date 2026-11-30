// A case's history, as the case detail draws it: a strip with a lane each for
// payment and repatriation over time, and a feed of everything dated, grouped
// by day. Pure, so the tests can run it on every case in the database.
import { formatIloDate } from './formatDate.js';
import { STATUS_COLORS } from './statusColors.js';

const DAY = 86_400_000;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
const MONTHS = Object.fromEntries(MONTH_NAMES.map((m, i) => [m.toLowerCase(), i]));

// A partial ISO date ("2025-10-08", "2025-10", "2025") as a time. A month or a
// year alone is placed at its first day, as the Timeline places it.
export function isoToTime(iso) {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(iso || '');
  return m ? Date.UTC(Number(m[1]), m[2] ? Number(m[2]) - 1 : 0, m[3] ? Number(m[3]) : 1) : null;
}

// "30 June 2026", "October 2004" or "2004", by the precision the date has.
export function isoLabel(iso) {
  const [y, m, d] = iso.split('-');
  if (d) return `${Number(d)} ${MONTH_NAMES[Number(m) - 1]} ${y}`;
  if (m) return `${MONTH_NAMES[Number(m) - 1]} ${y}`;
  return y;
}

// An ILO date ("2 July 2014", "September 2010", "2010") as a partial ISO date,
// or null when it isn't one of those shapes.
const iloIso = raw => {
  const iso = formatIloDate(raw);
  return isoToTime(iso) === null ? null : iso;
};

// The dated updates in the case's text, which the ILO heads "30 June 2026: ...".
// Text with no such heading is one undated update. Matching anywhere in the
// text, not only at a line's start, is what the detail panel has always done.
export function commentUpdates(comments) {
  if (!comments) return [];
  const re = /\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\s*:/gi;
  const matches = [...comments.matchAll(re)];
  if (matches.length === 0) return [{ date: null, text: comments.trim() }];
  return matches.map((m, i) => {
    const start = m.index + m[0].length;
    const end = matches[i + 1]?.index ?? comments.length;
    const month = String(MONTHS[m[2].toLowerCase()] + 1).padStart(2, '0');
    return { date: `${m[3]}-${month}-${m[1].padStart(2, '0')}`, text: comments.slice(start, end).trim() };
  });
}

const entries = json => {
  if (!json) return [];
  try { return JSON.parse(json); } catch { return []; }
};

// The lanes' colours: the site's own status fills, so pending reads as an
// unresolved case does and paid as a resolved one.
const PENDING = STATUS_COLORS[''].fill;
const DONE = STATUS_COLORS.resolved.fill;
const OTHER = STATUS_COLORS.inactive.fill;
const PARTIAL = '#4fa3a5';
export const LANE_STATUSES = [
  { key: 'pending', label: 'Pending', fill: PENDING },
  { key: 'partial', label: 'Partially paid', fill: PARTIAL },
  { key: 'done', label: 'Paid / repatriated', fill: DONE },
  { key: 'other', label: 'Other', fill: OTHER },
];
const STATUS_KIND = {
  'Payment Pending': 'pending',
  'Repatriation pending': 'pending',
  'Partially paid': 'partial',
  Paid: 'done',
  Repatriated: 'done',
};
// The ILO's spellings are in scraper/iloFields.js; anything else is "Other".
export const statusKind = status => STATUS_KIND[status] ?? 'other';
export const statusFill = status => LANE_STATUSES.find(s => s.key === statusKind(status)).fill;

// A case still waiting on an outcome. Its strip runs on to today.
const isOpen = ship => !ship.ship_status || ship.ship_status === 'disputed';

// "10 months", "2 years 3 months", "41 days".
export function duration(ms) {
  const days = Math.round(ms / DAY);
  if (days < 60) return `${days} day${days === 1 ? '' : 's'}`;
  const months = Math.round(days / 30.4375);
  if (months < 24) return `${months} months`;
  const y = Math.floor(months / 12);
  const m = months % 12;
  return `${y} years${m ? ` ${m} month${m === 1 ? '' : 's'}` : ''}`;
}

// Everything the strip and the feed draw for one case. `history` is the
// site's own rows for it (/api/ships/:id/history), in any order, or [].
export function buildCaseHistory(ship, history = [], now = new Date()) {
  const items = [];    // { iso, time, type, ... }
  const undated = [];
  const add = (iso, item) => {
    const time = isoToTime(iso);
    if (time === null) undated.push(item);
    else items.push({ ...item, iso, time });
  };

  const abandoned = iloIso(ship.abandonment_date);
  const notified = iloIso(ship.notification_date);
  if (abandoned) add(abandoned, { type: 'milestone', key: 'abandoned', label: 'Abandoned' });
  if (notified) add(notified, { type: 'milestone', key: 'notified', label: 'Notified to the ILO' });

  const lanes = [
    ['payment', 'Payment', ship.payment_status],
    ['repatriation', 'Repatriation', ship.repatriation_status],
  ].map(([type, label, json]) => {
    const list = entries(json);
    for (const e of list) add(e.date, { type, status: e.status, detail: e.detail || '' });
    return { type, label, list };
  });
  for (const e of entries(ship.actions_taken)) add(e.date, { type: 'action', status: e.status, detail: e.detail || '' });
  for (const u of commentUpdates(ship.comments)) add(u.date, { type: 'update', text: u.text });

  // What the ILO itself has dated. The site's own sightings come after this,
  // since they date the site's visits, not the case.
  const iloTimes = items.map(i => i.time);
  const lastIlo = iloTimes.length ? Math.max(...iloTimes) : null;

  // Status changes this site has seen: consecutive rows whose status differs.
  // The ILO publishes no date for a change, so it's dated by the refresh that saw it.
  const rows = [...history].sort((a, b) => (a.scraped_at < b.scraped_at ? -1 : 1));
  for (let i = 1; i < rows.length; i++) {
    const from = rows[i - 1].ship_status ?? '';
    const to = rows[i].ship_status ?? '';
    if (from === to) continue;
    add(rows[i].scraped_at.slice(0, 10), {
      type: 'seen',
      from, to,
      label: `This site saw the status change from ${STATUS_COLORS[from]?.label ?? from} to ${STATUS_COLORS[to]?.label ?? to}`,
    });
  }

  const times = items.map(i => i.time);
  const open = isOpen(ship);
  const nowTime = now.getTime();
  let start = times.length ? Math.min(...times) : null;
  let end = times.length ? Math.max(...times) : null;
  // An open case's strip runs on to today, unless the wait since its last
  // dated entry would dwarf everything before it (a case quiet since 2019
  // would squeeze its whole story into a sliver). Then the strip stops, and
  // the wait is said in words instead.
  const cut = open && lastIlo !== null
    && nowTime - lastIlo > Math.max(lastIlo - start, 365 * DAY);
  if (start !== null) {
    if (open && !cut) end = Math.max(end, nowTime);
    // A little room after the last mark, so a status reached on the last day
    // still shows as a segment.
    const pad = Math.max((end - start) * 0.04, 14 * DAY);
    if (!open || cut) end += pad;
    if (end - start < 60 * DAY) { start -= 30 * DAY; end += 30 * DAY; }
  }

  // Each lane's dated entries, oldest first, as segments that meet end to end.
  // The last runs to the case's last dated ILO entry; on an open case a tail
  // carries on from there to today, showing how long it's been without an
  // update rather than claiming the status still holds.
  const laneOut = lanes.map(({ type, label, list }) => {
    const dated = list.filter(e => isoToTime(e.date) !== null)
      .map((e, i) => ({ ...e, time: isoToTime(e.date), order: i }))
      .sort((a, b) => a.time - b.time || b.order - a.order);
    const segments = dated.map((e, i) => ({
      from: e.time,
      to: dated[i + 1]?.time ?? (open ? Math.max(lastIlo, e.time) : end),
      status: e.status,
      iso: e.date,
    }));
    const tail = open && segments.length ? { from: segments.at(-1).to, to: end, cut } : null;
    return {
      type, label, segments, tail,
      // A lane the ILO gave no dates for still says where it stands.
      undatedStatus: !segments.length && list.length ? list[0].status : null,
    };
  });

  // The feed: one entry per day, newest first, so a payment, a repatriation
  // and the update that reported them on the same day read as one event.
  const byDay = new Map();
  for (const item of items) {
    if (!byDay.has(item.iso)) byDay.set(item.iso, { iso: item.iso, time: item.time, label: isoLabel(item.iso), items: [] });
    byDay.get(item.iso).items.push(item);
  }
  const ORDER = { payment: 0, repatriation: 1, seen: 2, update: 3, action: 4, milestone: 5 };
  const days = [...byDay.values()]
    .sort((a, b) => b.time - a.time || b.iso.length - a.iso.length)
    .map(day => ({ ...day, items: day.items.sort((a, b) => ORDER[a.type] - ORDER[b.type]) }));

  // When the ILO recorded the crew paid and repatriated, counted from the abandonment.
  const headline = [];
  const abandonedTime = isoToTime(abandoned);
  for (const [type, done, words] of [['payment', 'Paid', 'paid'], ['repatriation', 'Repatriated', 'repatriated']]) {
    const hit = laneOut.find(l => l.type === type).segments.find(s => s.status === done);
    if (hit) headline.push({ words, iso: hit.iso, after: abandonedTime !== null && hit.from >= abandonedTime ? duration(hit.from - abandonedTime) : null });
  }

  return {
    open,
    range: start === null ? null : [start, end],
    lastIlo,
    // On an open case: how long since the ILO last dated anything.
    sinceLast: open && lastIlo !== null && nowTime > lastIlo ? duration(nowTime - lastIlo) : null,
    cut,
    lanes: laneOut,
    milestones: items.filter(i => i.type === 'milestone' || i.type === 'seen'),
    days,
    undated,
    headline: headlineText(headline),
  };
}

function headlineText(found) {
  if (!found.length) return null;
  const phrase = ({ iso, after }) => `${isoLabel(iso)}${after ? `, ${after} after the abandonment` : ''}`;
  if (found.length === 2 && found[0].iso === found[1].iso) return `Recorded as paid and repatriated on ${phrase(found[0])}.`;
  return found.map(f => `Recorded as ${f.words} on ${phrase(f)}.`).join(' ');
}
