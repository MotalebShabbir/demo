import { useState } from 'react'
import type { ReactNode } from 'react'
import { Button } from '../../components/Button.tsx'
import type { Batch } from '../../types.ts'
import { filterBatches } from './filterBatches.ts'

interface BatchPickerProps {
  batches: Batch[]
  selectedIds: string[]
  onToggle: (batchId: string) => void
  renderAmount?: (batch: Batch) => ReactNode
}

export function BatchPicker({
  batches,
  selectedIds,
  onToggle,
  renderAmount,
}: BatchPickerProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const matches = filterBatches(batches, query)
  const selected = batches.filter((b) => selectedIds.includes(b.id))

  return (
    <div className="stack">
      <Button variant="secondary" onClick={() => setOpen(!open)}>
        {open
          ? 'Done'
          : selected.length === 0
            ? 'Select batch ▾'
            : `${selected.length} selected ▾`}
      </Button>
      {open && (
        <div className="split-list">
          <input
            className="field-control"
            type="search"
            placeholder="Search batch"
            aria-label="Search batch"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault()
            }}
          />
          <div className="picker-options">
            {matches.length === 0 ? (
              <span className="tone-muted">No matching batch.</span>
            ) : (
              matches.map((b) => (
                <label key={b.id} className="field-check">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(b.id)}
                    onChange={() => onToggle(b.id)}
                  />
                  <span>{b.name}</span>
                </label>
              ))
            )}
          </div>
        </div>
      )}
      {selected.map((b) => (
        <div key={b.id} className="split-row">
          <label className="field-check">
            <input type="checkbox" checked onChange={() => onToggle(b.id)} />
            <span>{b.name}</span>
          </label>
          {renderAmount?.(b)}
        </div>
      ))}
    </div>
  )
}
