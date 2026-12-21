import { useState } from 'react'
import { ChevronDown, Globe, HardDrive, Monitor, ShieldCheck } from 'lucide-react'
import type { SiteRow } from './site-inspection'

const mapping = {
  local: [
    'Local',
    'Another rule points this name to this computer or an unspecified address. It may still be blocked after you edit Aegis.',
  ],
  custom: [
    'Custom IP',
    'Another rule assigns this name a specific IP address. Check with whoever manages this computer.',
  ],
  mixed: [
    'Mixed',
    'Other rules point this name to both local and custom addresses. The resolver decides which address to use.',
  ],
  none: [
    'None',
    'No other exact entry found. A VPN, proxy, DNS settings or a browser extension can still change access.',
  ],
  unknown: [
    'Unknown',
    'External entries could not be verified. Check status and retry.',
  ],
}

function SiteDetail({ row }: { row: SiteRow }) {
  return (
    <dl className="si-detail">
      <dt>
        <Monitor size={14} />
        Installed
      </dt>
      <dd>
        {row.actual === null
          ? 'Aegis could not read the installed list.'
          : row.actual
            ? 'Exact hostname in the Aegis section.'
            : row.parent
              ? 'No exact entry. The installed entry for ' +
                row.parent +
                ' does not cover this subdomain.'
              : 'No exact entry in the Aegis section.'}
      </dd>
      <dt>
        <ShieldCheck size={14} />
        Desktop draft
      </dt>
      <dd>
        {row.desktop.reason}
        {row.desktop.source && ' · ' + row.desktop.source}
        {row.conflict && ' · Conflicts with a saved check'}
      </dd>
      <dt>
        <Globe size={14} />
        Browser draft
      </dt>
      <dd>
        {row.browser.reason}
        {row.browser.source && ' · ' + row.browser.source}
      </dd>
      <dt>
        <HardDrive size={14} />
        Other entries
      </dt>
      <dd>
        {mapping[row.external ?? 'unknown'][1]}{' '}
        {row.other && 'Aegis leaves other entries untouched.'}
      </dd>
    </dl>
  )
}

type Props = {
  rows: SiteRow[]
  selected: string[]
  disabled: boolean
  toggle: (host: string) => void
}
export function SiteList({ rows, selected, disabled, toggle }: Props) {
  const [expanded, setExpanded] = useState('')
  return (
    <div className="si-list" role="region" aria-label="Site details" tabIndex={0}>
      <div className="si-grid si-labels">
        <span>Website</span>
        <span>Installed</span>
        <span>Draft</span>
        <span>Browser</span>
        <span>Other entries</span>
      </div>
      {rows.map((row) => (
        <div className="si-item" key={row.host}>
          <div className="si-row">
            <input
              type="checkbox"
              aria-label={'Select ' + row.host}
              checked={selected.includes(row.host)}
              disabled={disabled}
              onChange={() => toggle(row.host)}
            />
            <button
              className="si-grid"
              aria-label={[
                row.host,
                'Installed ' +
                  (row.actual === null
                    ? 'unknown'
                    : row.actual
                      ? 'blocked'
                      : 'no entry'),
                'Draft ' + (row.desktop.blocked ? 'blocked' : 'no entry'),
                'Browser ' + (row.browser.blocked ? 'blocked' : 'no rule'),
                'Other entries ' + mapping[row.external ?? 'unknown'][0],
                ...(row.conflict ? ['Failed draft check'] : []),
              ].join(', ')}
              aria-expanded={expanded === row.host}
              onClick={() => setExpanded(expanded === row.host ? '' : row.host)}
            >
              <span>
                <ChevronDown size={14} />
                {row.host}
                {row.conflict && <b aria-label="Conflict">!</b>}
              </span>
              <span data-tone={row.actual ? 'block' : ''}>
                {row.actual === null ? 'Unknown' : row.actual ? 'Block' : 'No entry'}
              </span>
              <span
                data-tone={row.changed ? 'change' : row.desktop.blocked ? 'block' : ''}
              >
                {row.desktop.blocked ? 'Block' : 'No entry'}
              </span>
              <span
                data-tone={row.diverges ? 'change' : row.browser.blocked ? 'block' : ''}
              >
                {row.browser.blocked ? 'Block' : 'No rule'}
              </span>
              <span data-tone={row.other ? 'other' : ''}>
                {mapping[row.external ?? 'unknown'][0]}
              </span>
            </button>
          </div>
          {expanded === row.host && <SiteDetail row={row} />}
        </div>
      ))}
      {!rows.length && <p role="status">No sites match this filter.</p>}
    </div>
  )
}
