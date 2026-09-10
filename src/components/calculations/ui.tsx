import Link from 'next/link'
import type { ChangeEvent, ReactNode } from 'react'

import type { InputValue, ModuleDetail, ModuleSummary } from './types'

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string
  title: string
  description: string
  actions?: ReactNode
}) {
  return (
    <div className="page-header">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions ? <div className="page-header-actions">{actions}</div> : null}
    </div>
  )
}

export function Panel({
  title,
  description,
  children,
  className,
}: {
  title?: string
  description?: string
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`panel ${className ?? ''}`.trim()}>
      {title ? (
        <header className="panel-header">
          <div>
            <h2>{title}</h2>
            {description ? <p>{description}</p> : null}
          </div>
        </header>
      ) : null}
      {children}
    </section>
  )
}

export function MetricCard({ label, value, accent }: { label: string; value: string | number; accent?: string }) {
  return (
    <article className="metric-card">
      <span>{label}</span>
      <strong style={accent ? { color: accent } : undefined}>{value}</strong>
    </article>
  )
}

export function StatusPill({ value }: { value: string }) {
  const tone =
    value === 'Issued'
      ? 'is-issued'
      : value === 'Approved'
        ? 'is-approved'
        : value === 'Checked'
          ? 'is-checked'
          : value.toLowerCase().includes('low')
            ? 'is-low'
            : value.toLowerCase().includes('medium')
              ? 'is-medium'
              : value.toLowerCase().includes('high')
                ? 'is-high'
                : ''

  return <span className={`status-pill ${tone}`.trim()}>{value}</span>
}

export function EmptyState({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  )
}

export function LoadingView({ label = 'Loading portal data...' }: { label?: string }) {
  return (
    <div className="loading-view">
      <div className="loading-spinner" />
      <p>{label}</p>
    </div>
  )
}

export function InlineError({ message }: { message?: string | null }) {
  if (!message) {
    return null
  }
  return <div className="inline-error">{message}</div>
}

export function InfoBanner({ tone = 'default', children }: { tone?: 'default' | 'warning'; children: ReactNode }) {
  return <div className={`info-banner ${tone === 'warning' ? 'is-warning' : ''}`.trim()}>{children}</div>
}

export function ModuleCard({ module }: { module: ModuleSummary }) {
  return (
    <article className="module-card">
      <div className="module-card-top">
        <div>
          <span className="eyebrow">{module.category}</span>
          <h3>{module.name}</h3>
        </div>
        <StatusPill value={module.hasAccess ? module.version ?? 'Assigned' : module.lockedMessage ?? 'Locked'} />
      </div>
      <p>{module.shortDescription}</p>
      <div className="chip-row">
        <span className="chip">{module.availability.replace('_', ' ')}</span>
        {module.badgeText ? <span className="chip chip-orange">{module.badgeText}</span> : null}
      </div>
      <div className="module-card-footer">
        {module.hasAccess ? <Link href={`/modules/${module.id}`}>Open module</Link> : <span>Access not assigned</span>}
      </div>
    </article>
  )
}

type ChartLike =
  | ModuleDetail['inputSchema']
  | {
      title?: string
      series?: Array<{ label: string; value: number }>
      radiation_vs_distance?: Record<string, unknown>
      threshold_bars?: Array<Record<string, unknown>>
      sensitivity?: Array<Record<string, unknown>>
    }

export function ChartPlaceholder({ chart }: { chart: ChartLike }) {
  if (!('series' in chart) || !Array.isArray(chart.series) || !chart.series.length) {
    return null
  }
  const maxValue = Math.max(...chart.series.map((item) => item.value), 1)
  return (
    <div className="chart-placeholder">
      <h3>{chart.title ?? 'Chart summary'}</h3>
      {chart.series.map((item) => (
        <div key={item.label} className="chart-row">
          <span>{item.label}</span>
          <div className="chart-bar-track">
            <div className="chart-bar-fill" style={{ width: `${(item.value / maxValue) * 100}%` }} />
          </div>
          <strong>{item.value.toFixed(2)}</strong>
        </div>
      ))}
    </div>
  )
}

export function RiskMatrix({
  matrix,
}: {
  matrix: { title: string; rows: string[]; columns: string[]; selected: { row: number; column: number } }
}) {
  return (
    <div className="risk-matrix">
      <h3>{matrix.title}</h3>
      <div className="risk-grid">
        <div className="risk-grid-label" />
        {matrix.columns.map((column) => (
          <div key={column} className="risk-grid-label">
            {column}
          </div>
        ))}
        {matrix.rows.map((row, rowIndex) => (
          <div key={row} className="risk-grid-row">
            <div className="risk-grid-label">{row}</div>
            {matrix.columns.map((column, columnIndex) => (
              <div
                key={`${row}-${column}`}
                className={`risk-grid-cell ${
                  matrix.selected.row === rowIndex && matrix.selected.column === columnIndex ? 'is-selected' : ''
                }`.trim()}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

export function InputSchemaFields({
  schema,
  values,
  onChange,
}: {
  schema: ModuleDetail['inputSchema']
  values: Record<string, InputValue>
  onChange: (name: string, value: InputValue) => void
}) {
  function getFieldValue(field: ModuleDetail['inputSchema'][number]) {
    const value = values[field.name]
    if (value !== undefined && value !== null) {
      if (Array.isArray(value) || typeof value === 'object') {
        return JSON.stringify(value, null, 2)
      }
      return String(value)
    }
    if (field.default !== undefined && field.default !== null) {
      if (Array.isArray(field.default) || typeof field.default === 'object') {
        return JSON.stringify(field.default, null, 2)
      }
      return typeof field.default === 'boolean' ? (field.default ? 'true' : 'false') : String(field.default)
    }
    return field.type === 'checkbox' ? 'false' : ''
  }

  return (
    <div className="field-grid">
      {schema.map((field) => {
        if (field.type === 'hidden') {
          return null
        }

        if (field.type === 'table') {
          return (
            <div key={field.name} className="field field-span">
              <span>
                {field.label}
                {field.required ? ' *' : ''}
              </span>
              <textarea
                value="Structured row editor available on the case editor page for this module."
                rows={3}
                readOnly
              />
              {field.helpText || field.help_text ? <small>{field.helpText ?? field.help_text}</small> : null}
            </div>
          )
        }

        return (
          <label key={field.name} className={field.type === 'textarea' ? 'field field-span' : 'field'}>
            <span>
              {field.label}
              {field.required ? ' *' : ''}
            </span>
            {field.type === 'textarea' ? (
              <textarea
                value={getFieldValue(field)}
                rows={4}
                placeholder={field.placeholder ?? ''}
                onChange={(event) => onChange(field.name, event.target.value)}
              />
            ) : field.type === 'select' ? (
              <select value={getFieldValue(field)} onChange={(event) => onChange(field.name, event.target.value)}>
                {(field.options ?? []).map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            ) : field.type === 'checkbox' ? (
              <input
                type="checkbox"
                checked={getFieldValue(field).toLowerCase() === 'true'}
                onChange={(event) => onChange(field.name, event.target.checked)}
              />
            ) : (
              <input
                type={field.type === 'number' ? 'number' : 'text'}
                value={getFieldValue(field)}
                placeholder={field.placeholder ?? ''}
                onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(field.name, event.target.value)}
              />
            )}
            {field.unit ? <small>{field.unit}</small> : null}
            {field.helpText || field.help_text ? <small>{field.helpText ?? field.help_text}</small> : null}
          </label>
        )
      })}
    </div>
  )
}
