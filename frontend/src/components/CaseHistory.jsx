import { useEffect, useMemo, useRef, useState } from 'react';
import { useWidth } from '../hooks/useWidth';
import { buildCaseHistory, isoLabel, statusFill, statusKind, LANE_STATUSES } from '../utils/caseHistory';
import { STATUS_COLORS } from '../utils/statusColors';

const INK = '#374151';      // gray-700: the case's own milestones
const NOTIFIED = '#2a78d6'; // the dashboard's blue
const DOT = '#4b5563';      // gray-600: updates and actions
const MUTED = '#6b7280';    // gray-500: lane names, ticks
const GRID = '#e5e7eb';     // gray-200
const TAIL = '#9ca3af';     // gray-400

const LABEL_W = 80;
const RIGHT = 10;
const ROWS = { case: 12, payment: 34, repatriation: 56, updates: 78 };
const AXIS_Y = 92;
const H = 108;
const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const isoOf = time => new Date(time).toISOString().slice(0, 10);
// Blank lines would spend the three lines a long entry is clamped to.
const tidy = text => text.replace(/\n\s*\n+/g, '\n').trim();

// Ticks on month or year boundaries, spaced so their labels don't touch.
function ticks(start, end, plotW) {
  const s = new Date(start);
  const months = (end - start) / (30.4375 * 86_400_000);
  const out = [];
  if (months <= 30) {
    const step = [1, 2, 3, 6].find(k => (plotW / months) * k >= 52) ?? 12;
    let y = s.getUTCFullYear();
    let m = s.getUTCMonth();
    for (; ; m++) {
      if (m > 11) { y += Math.floor(m / 12); m %= 12; }
      const t = Date.UTC(y, m, 1);
      if (t > end) break;
      if (t < start || m % step) continue;
      out.push({ t, label: m === 0 || !out.length ? `${MONTH_ABBR[m]} ${y}` : MONTH_ABBR[m] });
    }
  } else {
    const years = months / 12;
    const step = [1, 2, 5, 10].find(k => (plotW / years) * k >= 36) ?? 20;
    for (let y = s.getUTCFullYear() + 1; Date.UTC(y, 0, 1) <= end; y++) {
      if (y % step === 0) out.push({ t: Date.UTC(y, 0, 1), label: String(y) });
    }
  }
  return out;
}

// A mark you can click, or focus and press Enter on, to jump to its day in the feed.
function Mark({ label, onJump, children }) {
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={label}
      className="cursor-pointer outline-none [&:focus-visible>.focus]:opacity-100"
      onClick={onJump}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onJump(); } }}
    >
      <title>{label}</title>
      {children}
    </g>
  );
}

function Strip({ history, onJump }) {
  const [ref, width] = useWidth();
  const { range, lanes, milestones, days } = history;
  if (!range) return null;
  const [start, end] = range;
  const plotW = Math.max(width - LABEL_W - RIGHT, 1);
  const x = t => LABEL_W + ((t - start) / (end - start)) * plotW;

  // Days with updates or actions, as dots. Days closer than a dot's width are
  // drawn as one, which jumps to the newest of them.
  const clusters = [];
  for (const day of [...days].reverse()) {
    const n = day.items.filter(i => i.type === 'update' || i.type === 'action').length;
    if (!n) continue;
    const last = clusters.at(-1);
    if (last && x(day.time) - last.x0 < 10) {
      last.days.push(day);
      last.count += n;
      last.x = (last.x0 + x(day.time)) / 2;
    } else {
      clusters.push({ x0: x(day.time), x: x(day.time), days: [day], count: n });
    }
  }
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  return (
    <div ref={ref}>
      {width > 0 && (
        <svg width={width} height={H} className="block select-none" role="group" aria-label="The case over time">
          {ticks(start, end, plotW).map(({ t, label }) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={2} y2={AXIS_Y} stroke={GRID} />
              <text x={x(t) + 3} y={H - 3} fontSize="10" fill={MUTED}>{label}</text>
            </g>
          ))}
          <line x1={LABEL_W} x2={width - RIGHT} y1={AXIS_Y + 0.5} y2={AXIS_Y + 0.5} stroke="#d1d5db" />

          {[['case', 'Case'], ['payment', 'Payment'], ['repatriation', 'Repatriation'], ['updates', 'Updates']].map(([k, label]) => (
            <text key={k} x={0} y={ROWS[k] + 4} fontSize="11" fill={MUTED}>{label}</text>
          ))}

          {lanes.map(lane => {
            const y = ROWS[lane.type];
            if (lane.undatedStatus) {
              return <text key={lane.type} x={LABEL_W} y={y + 4} fontSize="11" fill={MUTED}>{lane.undatedStatus} · no date given</text>;
            }
            return (
              <g key={lane.type}>
                {lane.tail && (
                  <g>
                    <line x1={x(lane.tail.from)} x2={x(lane.tail.to)} y1={y} y2={y}
                      stroke={TAIL} strokeWidth="2" strokeDasharray="2 3" strokeLinecap="round" />
                    {/* The strip stops short of today: the wait goes on past its edge. */}
                    {lane.tail.cut && (
                      <path d={`M${x(lane.tail.to) - 5} ${y - 4}L${x(lane.tail.to)} ${y}L${x(lane.tail.to) - 5} ${y + 4}`}
                        fill="none" stroke={TAIL} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    )}
                  </g>
                )}
                {lane.segments.map(seg => {
                  // A 2px gap between neighbours; a status that lasted no time still shows.
                  let x1 = x(seg.from) + 1;
                  let x2 = x(seg.to) - 1;
                  if (x2 - x1 < 6) x2 = x1 + 6;
                  const label = `${lane.label}: ${seg.status}, from ${isoLabel(seg.iso)}`;
                  return (
                    <Mark key={seg.iso + seg.status} label={label} onJump={() => onJump(seg.iso)}>
                      <rect x={x1} y={y - 9} width={x2 - x1} height={18} fill="transparent" />
                      <rect x={x1} y={y - 4} width={x2 - x1} height={8} rx={4} fill={statusFill(seg.status)} />
                    </Mark>
                  );
                })}
              </g>
            );
          })}

          {milestones.map(m => {
            // A case notified the day it was abandoned would hide its ▲ under
            // the ◆, so the ◆ steps aside; its tooltip keeps the date.
            const abandoned = milestones.find(o => o.key === 'abandoned');
            const nudge = m.key === 'notified' && abandoned && x(m.time) - x(abandoned.time) < 10 ? 10 : 0;
            const cx = x(m.time) + nudge;
            const cy = ROWS.case;
            const label = `${m.label}: ${isoLabel(m.iso)}`;
            let shape;
            if (m.key === 'abandoned') shape = <path d={`M${cx} ${cy - 6}L${cx + 6} ${cy + 5}H${cx - 6}Z`} fill={INK} stroke="#fff" strokeWidth="1.5" />;
            else if (m.key === 'notified') shape = <path d={`M${cx} ${cy - 6}L${cx + 6} ${cy}L${cx} ${cy + 6}L${cx - 6} ${cy}Z`} fill={NOTIFIED} stroke="#fff" strokeWidth="1.5" />;
            else shape = <circle cx={cx} cy={cy} r={4.5} fill={STATUS_COLORS[m.to]?.fill ?? TAIL} stroke={INK} strokeWidth="1" />;
            return (
              <Mark key={m.type + m.iso + (m.key ?? m.to)} label={label} onJump={() => onJump(m.iso)}>
                <circle cx={cx} cy={cy} r={10} fill="transparent" />
                {shape}
              </Mark>
            );
          })}

          {clusters.map(c => {
            const newest = c.days.at(-1);
            const label = c.days.length === 1
              ? `${newest.label}: ${plural(c.count, 'entry')}`
              : `${plural(c.count, 'entry')}, ${c.days[0].label} to ${newest.label}`;
            return (
              <Mark key={newest.iso} label={label} onJump={() => onJump(newest.iso)}>
                <circle cx={c.x} cy={ROWS.updates} r={10} fill="transparent" />
                <circle cx={c.x} cy={ROWS.updates} r={c.days.length > 1 ? 5.5 : 4} fill={DOT} stroke="#fff" strokeWidth="2" />
              </Mark>
            );
          })}
        </svg>
      )}
    </div>
  );
}

function Legend({ history }) {
  const kinds = new Set(history.lanes.flatMap(l => l.segments.map(s => statusKind(s.status))));
  const tail = history.lanes.some(l => l.tail);
  const swatch = 'inline-block w-4 h-2 rounded-full';
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-gray-500 mt-1">
      <span className="flex items-center gap-1"><span style={{ color: INK }}>▲</span>Abandoned</span>
      <span className="flex items-center gap-1"><span style={{ color: NOTIFIED }}>◆</span>Notified</span>
      {LANE_STATUSES.filter(s => kinds.has(s.key)).map(s => (
        <span key={s.key} className="flex items-center gap-1"><span className={swatch} style={{ background: s.fill }} />{s.label}</span>
      ))}
      {tail && (
        <span className="flex items-center gap-1">
          <svg width="16" height="8" aria-hidden="true"><line x1="1" x2="15" y1="4" y2="4" stroke={TAIL} strokeWidth="2" strokeDasharray="2 3" strokeLinecap="round" /></svg>
          No dated update since
        </span>
      )}
    </div>
  );
}

function Detail({ text }) {
  const [more, setMore] = useState(false);
  const long = text.length > 240 || text.split('\n').length > 3;
  return (
    <div>
      <p className={`text-sm text-gray-700 leading-snug whitespace-pre-line ${long && !more ? 'line-clamp-3' : ''}`}>{text}</p>
      {long && (
        <button onClick={() => setMore(m => !m)} className="text-xs text-blue-600 hover:underline mt-0.5">
          {more ? 'less' : 'more'}
        </button>
      )}
    </div>
  );
}

function Item({ item }) {
  if (item.type === 'payment' || item.type === 'repatriation') {
    return (
      <div>
        <div className="flex items-center gap-1.5 text-sm">
          <span className="inline-block w-2.5 h-2.5 rounded-full shrink-0" style={{ background: statusFill(item.status) }} />
          <span className="text-gray-500">{item.type === 'payment' ? 'Payment' : 'Repatriation'}:</span>
          <span className="text-gray-900 font-medium">{item.status}</span>
        </div>
        {item.detail && <div className="pl-4"><Detail text={tidy(item.detail)} /></div>}
      </div>
    );
  }
  if (item.type === 'action') {
    return (
      <div>
        <div className="text-sm text-gray-900 font-medium">{item.status === 'Other' ? 'Action taken' : item.status}</div>
        {item.detail && <Detail text={tidy(item.detail)} />}
      </div>
    );
  }
  if (item.type === 'update') {
    return <div className="border-l-2 border-gray-200 pl-3"><Detail text={tidy(item.text)} /></div>;
  }
  const glyph = item.key === 'abandoned' ? '▲' : item.key === 'notified' ? '◆' : '●';
  const color = item.key === 'abandoned' ? INK : item.key === 'notified' ? NOTIFIED : MUTED;
  return (
    <div className="text-sm text-gray-500 flex items-baseline gap-1.5">
      <span style={{ color }} aria-hidden="true">{glyph}</span>{item.label}
    </div>
  );
}

// The case's history: a strip of how long each stage took, over a feed of
// everything the ILO has dated, a day at a time. Clicking a mark on the strip
// brings its day into view.
export default function CaseHistory({ ship }) {
  const [rows, setRows] = useState([]);
  const [flash, setFlash] = useState(null);
  const feed = useRef(null);
  const id = ship.abandonment_id;

  // The site's own rows for the case, for the status changes it has seen.
  // Everything else is on the ship already, so nothing waits on this.
  useEffect(() => {
    setRows([]);
    const controller = new AbortController();
    fetch(`/api/ships/${encodeURIComponent(id)}/history`, { signal: controller.signal })
      .then(r => (r.ok ? r.json() : []))
      .then(setRows)
      .catch(() => {});
    return () => controller.abort();
  }, [id]);

  const history = useMemo(() => buildCaseHistory(ship, rows, new Date()), [ship, rows]);

  useEffect(() => {
    if (!flash) return undefined;
    const timer = setTimeout(() => setFlash(null), 1600);
    return () => clearTimeout(timer);
  }, [flash]);

  function jump(iso) {
    const el = feed.current?.querySelector(`[data-day="${iso}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setFlash(iso);
  }

  const since = history.sinceLast
    ? `Latest dated entry: ${isoLabel(isoOf(history.lastIlo))}, ${history.sinceLast} ago.`
    : null;

  return (
    <div>
      {history.range && (
        <>
          <Strip history={history} onJump={jump} />
          <Legend history={history} />
          {(history.headline || since) && (
            <p className="text-sm text-gray-700 mt-2">
              {[history.headline, since].filter(Boolean).join(' ')}
            </p>
          )}
        </>
      )}

      <div ref={feed} className="mt-4 space-y-4">
        {history.days.map(day => (
          <div
            key={day.iso}
            data-day={day.iso}
            className={`rounded -mx-2 px-2 py-1 transition-colors duration-700 ${flash === day.iso ? 'bg-yellow-50' : ''}`}
          >
            <p className="text-xs font-semibold text-gray-400 mb-1">{day.label}</p>
            <div className="space-y-2">
              {day.items.map((item, i) => <Item key={i} item={item} />)}
            </div>
          </div>
        ))}
        {history.undated.length > 0 && (
          <div>
            <p className="text-xs font-semibold text-gray-400 mb-1">Undated</p>
            <div className="space-y-2">
              {history.undated.map((item, i) => <Item key={i} item={item} />)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
