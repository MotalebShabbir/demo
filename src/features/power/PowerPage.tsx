import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider.tsx'
import { Card } from '../../components/Card.tsx'
import { Modal } from '../../components/Modal.tsx'
import { useToast } from '../../components/Toast.tsx'
import { listBatches } from '../../data/batchRepo.ts'
import {
  DEFAULT_METER_MODE,
  DEFAULT_RATE,
  DEFAULT_RATE_MODE,
  getPowerSettings,
  listBrooders,
  listReadings,
  removeBrooder,
} from '../../data/powerRepo.ts'
import { subscribeSync } from '../../sync/sync.ts'
import type { Batch, Brooder, MeterReading, PowerSettings } from '../../types.ts'
import { BatchCostView } from './BatchCostView.tsx'
import { BrooderForm } from './BrooderForm.tsx'
import { BrooderList } from './BrooderList.tsx'
import { DailyView } from './DailyView.tsx'
import { MeterSettings } from './MeterSettings.tsx'
import { selectableBatches } from './powerFormHelpers.ts'
import { ReportView } from './ReportView.tsx'

export type PowerTab = 'daily' | 'batches' | 'reports' | 'settings'

const POWER_TABS: { key: PowerTab; label: string }[] = [
  { key: 'daily', label: 'Daily' },
  { key: 'batches', label: 'Batches' },
  { key: 'reports', label: 'Reports' },
  { key: 'settings', label: 'Settings' },
]

function fallbackSettings(farmId: string): PowerSettings {
  return {
    id: farmId,
    farm_id: farmId,
    rate: DEFAULT_RATE,
    meter_mode: DEFAULT_METER_MODE,
    rate_mode: DEFAULT_RATE_MODE,
    updated_at: '',
    deleted: false,
  }
}

async function fetchPowerData(targetFarmId: string) {
  const [brooderRows, batchRows, readingRows, loadedSettings] = await Promise.all([
    listBrooders(),
    listBatches(),
    listReadings(),
    getPowerSettings(targetFarmId),
  ])
  return { brooderRows, batchRows, readingRows, loadedSettings }
}

interface PowerPageProps {
  defaultTab?: PowerTab
}

export function PowerPage({ defaultTab = 'daily' }: PowerPageProps) {
  const { farm } = useAuth()
  const showToast = useToast()
  const farmId = farm?.id ?? ''
  const reqIdRef = useRef(0)
  const [tab, setTab] = useState<PowerTab>(defaultTab)
  const [brooders, setBrooders] = useState<Brooder[]>([])
  const [batches, setBatches] = useState<Batch[]>([])
  const [readings, setReadings] = useState<MeterReading[]>([])
  const [settings, setSettings] = useState<PowerSettings>(() => fallbackSettings(farmId))
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [editingBrooder, setEditingBrooder] = useState<Brooder | null>(null)

  const loadData = useCallback(async (targetFarmId: string) => {
    if (!targetFarmId) return
    const reqId = ++reqIdRef.current
    try {
      const data = await fetchPowerData(targetFarmId)
      if (reqId !== reqIdRef.current) return
      setBrooders(data.brooderRows)
      setBatches(data.batchRows)
      setReadings(data.readingRows)
      setSettings(data.loadedSettings)
      setLoadError('')
    } catch (err) {
      if (reqId !== reqIdRef.current) return
      setLoadError(err instanceof Error ? err.message : 'Failed to load power data.')
    } finally {
      if (reqId === reqIdRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const reqId = ++reqIdRef.current

    async function load() {
      if (!farmId) {
        await Promise.resolve()
        if (!cancelled && reqId === reqIdRef.current) setLoading(false)
        return
      }
      try {
        const data = await fetchPowerData(farmId)
        if (cancelled || reqId !== reqIdRef.current) return
        setBrooders(data.brooderRows)
        setBatches(data.batchRows)
        setReadings(data.readingRows)
        setSettings(data.loadedSettings)
        setLoadError('')
      } catch (err) {
        if (cancelled || reqId !== reqIdRef.current) return
        setLoadError(err instanceof Error ? err.message : 'Failed to load power data.')
      } finally {
        if (!cancelled && reqId === reqIdRef.current) setLoading(false)
      }
    }

    void load()
    const unsub = subscribeSync((result) => {
      if (result.pulled === 0 && result.failed.length === 0) return
      void loadData(farmId)
    })
    return () => {
      cancelled = true
      reqIdRef.current += 1
      unsub()
    }
  }, [farmId, loadData])

  async function handleBrooderSaved(message: string) {
    showToast(message)
    await loadData(farmId)
  }

  async function handleDeleteBrooder(brooder: Brooder) {
    try {
      await removeBrooder(brooder.id)
      showToast('Brooder deleted.')
      await loadData(farmId)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete brooder.')
    }
  }

  return (
    <div className="stack">
      <div className="tabs" role="tablist" aria-label="Power sections">
        {POWER_TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            className={tab === item.key ? 'tab active' : 'tab'}
            onClick={() => setTab(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" className="stack">
        {tab === 'daily' && (
          <>
            {loadError && (
              <p className="tone-expense" role="alert">
                {loadError}
              </p>
            )}
            {loading ? (
              <p className="tone-muted">Loading power readings...</p>
            ) : (
              <DailyView
                brooders={brooders}
                readings={readings}
                onChanged={handleBrooderSaved}
              />
            )}
          </>
        )}
        {tab === 'batches' && (
          <>
            {loadError && (
              <p className="tone-expense" role="alert">
                {loadError}
              </p>
            )}
            {loading ? (
              <p className="tone-muted">Loading batch costs...</p>
            ) : (
              <BatchCostView brooders={brooders} readings={readings} />
            )}
          </>
        )}
        {tab === 'reports' && (
          <>
            {loadError && (
              <p className="tone-expense" role="alert">
                {loadError}
              </p>
            )}
            {loading ? (
              <p className="tone-muted">Loading electricity reports...</p>
            ) : (
              <ReportView readings={readings} />
            )}
          </>
        )}
        {tab === 'settings' && (
          <>
            <p className="notice-warning" role="note">
              Before changing watts, hours or batches, save a meter reading.
            </p>
            {loadError && (
              <p className="tone-expense" role="alert">
                {loadError}
              </p>
            )}
            {loading ? (
              <p className="tone-muted">Loading power settings...</p>
            ) : (
              <>
                <Card title="Add Brooder">
                  <BrooderForm
                    batches={selectableBatches(batches)}
                    onSaved={() => {
                      void handleBrooderSaved('Brooder added.')
                    }}
                  />
                </Card>
                <div className="stack">
                  <h2 className="card-title">Brooders</h2>
                  <BrooderList
                    brooders={brooders}
                    onEdit={setEditingBrooder}
                    onDelete={handleDeleteBrooder}
                  />
                </div>
                <MeterSettings
                  settings={settings}
                  onSaved={(saved) => {
                    setSettings(saved)
                    showToast('Meter settings saved.')
                  }}
                />
              </>
            )}
          </>
        )}
      </div>

      {editingBrooder && (
        <Modal
          title="Edit Brooder"
          onClose={() => setEditingBrooder(null)}
        >
          <BrooderForm
            key={editingBrooder.id}
            batches={selectableBatches(batches, editingBrooder.batch_id)}
            initial={editingBrooder}
            onSaved={() => {
              setEditingBrooder(null)
              void handleBrooderSaved('Brooder updated.')
            }}
            onCancel={() => setEditingBrooder(null)}
          />
        </Modal>
      )}
    </div>
  )
}
