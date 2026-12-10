import { useState } from 'react';
import { statusColor, statusLabel } from '../utils/statusColors';
import { shipShareUrl } from '../utils/urlState';
import { formatIloDate } from '../utils/formatDate';
import FlagIcon from './FlagIcon';
import NewBadge from './NewBadge';
import Live from './Live';

const MONTHS = {
  january:0, february:1, march:2, april:3, may:4, june:5,
  july:6, august:7, september:8, october:9, november:10, december:11,
};

// Splits circumstances into typed lines:
// - first plain-text line becomes a 'summary'
// - "Label: Value" or "Label?: Value" lines become 'field'
// - everything else becomes 'text'
function parseCircumstances(text) {
  if (!text) return [];
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  let foundSummary = false;
  return lines.map(line => {
    const m = line.match(/^([A-Za-z][A-Za-z\s]{0,50}\??)\s*:\s+(.+)$/);
    if (m) return { type: 'field', label: m[1].trim().replace(/\?$/, ''), value: m[2].trim() };
    if (!foundSummary) { foundSummary = true; return { type: 'summary', text: line }; }
    return { type: 'text', text: line };
  });
}

function parseComments(comments) {
  if (!comments) return [];
  const re = /\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\s*:/gi;
  const matches = [...comments.matchAll(re)];
  if (matches.length === 0) return [{ dateLabel: null, ts: 0, text: comments.trim() }];

  return matches
    .map((m, i) => {
      const start = m.index + m[0].length;
      const end   = matches[i + 1]?.index ?? comments.length;
      const ts    = new Date(parseInt(m[3], 10), MONTHS[m[2].toLowerCase()], parseInt(m[1], 10)).getTime();
      return { dateLabel: `${m[1]} ${m[2]} ${m[3]}`, ts, text: comments.slice(start, end).trim() };
    })
    .sort((a, b) => b.ts - a.ts);
}

function ShareButton({ ship }) {
  const [copied, setCopied] = useState(false);

  async function share() {
    const url = shipShareUrl(ship.abandonment_id);
    const title = `${ship.ship_name} — Abandoned Seafarers`;
    if (navigator.share) {
      try { await navigator.share({ title, url }); return; } catch { /* cancelled — fall through to copy */ }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard blocked — nothing we can do */ }
  }

  return (
    <button
      onClick={share}
      aria-label="Share link to this case"
      className="text-sm bg-gray-100 text-gray-700 px-4 py-2 rounded hover:bg-gray-200 inline-flex items-center gap-1.5"
    >
      <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" d="M8.7 10.7a3 3 0 100 2.6m0-2.6l6.6-3.9m-6.6 6.5l6.6 3.9m0 0a3 3 0 105.2 1.8 3 3 0 00-5.2-1.8zm0-10.4a3 3 0 105.2-1.8 3 3 0 00-5.2 1.8z" />
      </svg>
      <Live text={copied ? 'Link copied!' : 'Share'} />
    </button>
  );
}

export default function ShipDetail({ ship, onClose }) {
  if (!ship) return null;
  const { badge, definition } = statusColor(ship.ship_status);
  const commentEntries = parseComments(ship.comments);

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/40" onClick={onClose}>
      <div
        className="bg-white rounded-xl shadow-2xl max-w-lg w-full mx-4 max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="p-5 border-b border-gray-200">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center flex-wrap gap-2">
              <h2 className="text-xl font-semibold text-gray-900" translate="no">{ship.ship_name}</h2>
              <span className={`text-xs px-2 py-0.5 rounded-full font-medium cursor-help ${badge}`} title={definition}>
                {statusLabel(ship.ship_status)}
              </span>
              <NewBadge ship={ship} />
            </div>
            <button onClick={onClose} aria-label="Close" className="shrink-0 text-gray-400 hover:text-gray-600 text-2xl leading-none">&times;</button>
          </div>
          <div className="flex flex-wrap gap-2 mt-3">
            {ship.ilo_url && (
              <a href={ship.ilo_url} target="_blank" rel="noreferrer"
                className="text-sm bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700">
                ILO Case
              </a>
            )}
            {ship.vessel_finder_url && (
              <a href={ship.vessel_finder_url} target="_blank" rel="noreferrer"
                className="text-sm bg-gray-100 text-gray-700 px-4 py-2 rounded hover:bg-gray-200">
                VesselFinder
              </a>
            )}
            <ShareButton ship={ship} />
          </div>
        </div>

        <dl className="p-5 grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
          <Field label="Abandonment ID" value={ship.abandonment_id} noTranslate />
          <Field label="IMO Number" value={ship.imo_number} noTranslate />
          <Field label="Flag" value={ship.flag ? (
            <span className="flex items-center gap-2">
              <FlagIcon flag={ship.flag} height={15} />
              {ship.flag}
            </span>
          ) : null} />
          <Field label="Fishing Vessel" value={ship.fishing_vessel ? 'Yes' : 'No'} />
          <Field label="Port of Abandonment" value={ship.port_of_abandonment} full noTranslate />
          <Field label="Abandonment Date" value={formatIloDate(ship.abandonment_date)} />
          <Field label="Notification Date" value={formatIloDate(ship.notification_date)} />
          <Field label="Last Activity" value={ship.last_activity_date ?? '—'} />
          <Field label="Seafarers" value={ship.num_seafarers} />
          <Field label="Reporting Org." value={ship.reporting_member} full noTranslate />
          {ship.circumstances && (
            <div className="col-span-2">
              <dt className="text-gray-500 text-xs uppercase tracking-wide mb-2">Circumstances</dt>
              <dd className="space-y-1.5">
                {parseCircumstances(ship.circumstances).map((item, i) => {
                  if (item.type === 'summary') return (
                    <p key={i} className="text-sm font-medium text-gray-900">{item.text}</p>
                  );
                  if (item.type === 'field') return (
                    <div key={i} className="flex flex-wrap gap-x-2 text-sm">
                      <span className="text-gray-500">{item.label}:</span>
                      <span className="text-gray-800">{item.value}</span>
                    </div>
                  );
                  return <p key={i} className="text-sm text-gray-700">{item.text}</p>;
                })}
              </dd>
            </div>
          )}
          {commentEntries.length > 0 && (
            <div className="col-span-2">
              <dt className="text-gray-500 text-xs uppercase tracking-wide mb-2">Updates</dt>
              <div className="space-y-3">
                {commentEntries.map((entry, i) => (
                  <div key={i} className="border-l-2 border-gray-200 pl-3">
                    {entry.dateLabel && (
                      <p className="text-xs font-semibold text-gray-400 mb-0.5">{entry.dateLabel}</p>
                    )}
                    <p className="text-sm text-gray-800 leading-snug">{entry.text}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </dl>
      </div>
    </div>
  );
}

// noTranslate: names and numbers a browser translating the page should leave
// as the ILO wrote them (ports such as Freeport, reporting organisations).
function Field({ label, value, full, noTranslate }) {
  return (
    <div className={full ? 'col-span-2' : ''}>
      <dt className="text-gray-500 text-xs uppercase tracking-wide">{label}</dt>
      <dd className="mt-0.5 text-gray-800" translate={noTranslate ? 'no' : undefined}>{value ?? '—'}</dd>
    </div>
  );
}
