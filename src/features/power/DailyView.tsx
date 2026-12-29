import { useState } from 'react'
import { Card } from '../../components/Card.tsx'
import { Modal } from '../../components/Modal.tsx'
import { SummaryBox } from '../../components/SummaryBox.tsx'
import { removeLastReading } from '../../data/powerRepo.ts'
import { today } from '../../lib/dates.ts'
import { fmtMoney2, fmtNumber, fmtNumber2 } from '../../lib/format.ts'
import { periods } from '../../logic/power.ts'
import type { Brooder, MeterReading } from '../../types.ts'
import {
  computeDailySummary,
  formatMonthLabel,
  sortActiveReadings,
} from './dailyHelpers.ts'
import { ReadingForm } from './ReadingForm.tsx'
import { ReadingHistory } from './ReadingHistory.tsx'

interface DailyViewProps {
  brooders: Brooder[]
  readings: MeterReading[]
  onChanged: (message: string) => Promise<void> | void
}

export function DailyView({ brooders, readings, onChanged }: DailyViewProps) {
  const [editingReading, setEditingReading] = useState<MeterReading | null>(
    null,
  )

  const sortedReadings = sortActiveReadings(readings)
  const periodList = periods(sortedReadings, today().slice(0, 7))
  const summary = computeDailySummary(periodList, sortedReadings, brooders)
  const monthLabel = formatMonthLabel(summary.month)
  const isEstimated = Boolean(
    summary.month &&
      periodList.some(
        (p) =>
          !p.invalid &&
          p.at.startsWith(summary.month) &&
          p.rate_estimated,
      ),
  )

  async function handleDeleteLast() {
    await removeLastReading()
    await onChanged('Reading deleted.')
  }

  return (
    <div className="stack">
      <SummaryBox
        items={[
          {
            label: monthLabel ? `Farm kWh (${monthLabel})` : 'Farm kWh',
            value: fmtNumber2(summary.farmKwh),
          },
          {
            label: isEstimated ? 'Farm cost (estimated)' : 'Farm cost',
            value: fmtMoney2(summary.farmCost),
          },
          {
            label: 'Running batches',
            value: fmtNumber(summary.runningBatches),
          },
        ]}
      />

      <Card title="Add meter reading">
        <ReadingForm
          lastReading={summary.lastReading}
          onSaved={() => {
            void onChanged('Reading saved.')
          }}
        />
      </Card>

      <Card title="Daily history">
        <ReadingHistory
          readings={sortedReadings}
          periodList={periodList}
          onEdit={setEditingReading}
          onDeleteLast={handleDeleteLast}
        />
      </Card>

      {editingReading && (
        <Modal
          title="Edit Reading"
          onClose={() => setEditingReading(null)}
        >
          <ReadingForm
            key={editingReading.id}
            initial={editingReading}
            onSaved={() => {
              setEditingReading(null)
              void onChanged('Reading updated.')
            }}
            onCancel={() => setEditingReading(null)}
          />
        </Modal>
      )}
    </div>
  )
}
