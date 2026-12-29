import { useEffect, useState } from 'react'
import { Card } from '../../components/Card.tsx'
import { SummaryBox } from '../../components/SummaryBox.tsx'
import { listBrooders, listReadings } from '../../data/powerRepo.ts'
import { today } from '../../lib/dates.ts'
import { fmtMoney2, fmtNumber2 } from '../../lib/format.ts'
import { batchCosts, periods } from '../../logic/power.ts'
import { subscribeSync } from '../../sync/sync.ts'

type Cost = ReturnType<typeof batchCosts>[number]

export function Electricity({ batchId }: { batchId: string }) {
  const [cost, setCost] = useState<Cost | null>(null)

  useEffect(() => {
    const load = () =>
      Promise.all([listReadings(), listBrooders()])
        .then(([readings, brooders]) => {
          const list = batchCosts(periods(readings, today().slice(0, 7)), readings, brooders)
          setCost(list.find((c) => c.batch_id === batchId) ?? null)
        })
        .catch(() => setCost(null))
    void load()
    return subscribeSync(() => void load())
  }, [batchId])

  if (!cost) return null
  return (
    <Card title="Electricity (estimate)">
      <SummaryBox items={[
        { label: 'kWh', value: fmtNumber2(cost.units) },
        { label: 'Cost', value: fmtMoney2(cost.cost) },
        { label: 'Per chick', value: cost.chicks > 0 ? fmtMoney2(cost.cost / cost.chicks) : '-' },
      ]} />
    </Card>
  )
}
