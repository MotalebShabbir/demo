import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { Nav } from '../../components/Nav.tsx'
import { ToastProvider } from '../../components/Toast.tsx'
import type { Batch, Brooder, PowerSettings } from '../../types.ts'
import { BrooderForm } from './BrooderForm.tsx'
import { BrooderList } from './BrooderList.tsx'
import { MeterSettings } from './MeterSettings.tsx'
import {
  applyBatchSelection,
  calculateRateText,
  createBrooderFormValues,
  selectableBatches,
  validateBrooderValues,
  validateRateText,
} from './powerFormHelpers.ts'
import { PowerPage } from './PowerPage.tsx'

vi.mock('../../auth/AuthProvider.tsx', () => ({
  useAuth: () => ({
    user: { id: 'u-1', email: 'farmer@example.com' },
    farm: { id: 'f-1', owner_id: 'u-1', name: 'My Farm' },
    loading: false,
  }),
}))

vi.mock('../../sync/sync.ts', () => ({
  subscribeSync: vi.fn(() => () => {}),
}))

const BATCHES: Batch[] = [
  {
    id: 'b-1',
    farm_id: 'f-1',
    name: 'Winter Chicken',
    species: 'chicken',
    egg_count: 60,
    set_date: '2026-12-01',
    hatched_count: 48,
    status: 'active',
    updated_at: '2026-12-22T10:00:00.000Z',
    deleted: false,
  },
  {
    id: 'b-2',
    farm_id: 'f-1',
    name: 'Duck Batch 2',
    species: 'duck',
    egg_count: 40,
    set_date: '2026-12-10',
    hatched_count: null,
    status: 'active',
    updated_at: '2026-12-10T10:00:00.000Z',
    deleted: false,
  },
]

const BROODER: Brooder = {
  id: 'br-1',
  farm_id: 'f-1',
  name: 'Brooder A',
  batch_id: 'b-1',
  batch_name: 'Winter Chicken',
  watts: 200,
  hours: 24,
  chicks: 48,
  updated_at: '2026-12-28T08:00:00.000Z',
  deleted: false,
}

const SETTINGS: PowerSettings = {
  id: 'f-1',
  farm_id: 'f-1',
  rate: 8.93,
  meter_mode: 'shared',
  rate_mode: 'fixed',
  updated_at: '2026-12-28T08:00:00.000Z',
  deleted: false,
}

describe('Nav', () => {
  it('renders Batches, Ledger, Power, and Settings in order', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/power']}>
        <Nav />
      </MemoryRouter>,
    )

    const batchesIdx = html.indexOf('Batches')
    const ledgerIdx = html.indexOf('Ledger')
    const powerIdx = html.indexOf('Power')
    const settingsIdx = html.indexOf('Settings')
    expect(batchesIdx).toBeGreaterThan(-1)
    expect(batchesIdx).toBeLessThan(ledgerIdx)
    expect(ledgerIdx).toBeLessThan(powerIdx)
    expect(powerIdx).toBeLessThan(settingsIdx)
    expect(html).toContain('href="/power"')
  })
})

describe('powerFormHelpers', () => {
  it('filters closed batches out of brooder selection unless currently linked', () => {
    const mixed: Batch[] = [
      BATCHES[0],
      { ...BATCHES[1], status: 'closed' },
    ]
    expect(selectableBatches(mixed).map((b) => b.id)).toEqual(['b-1'])
    expect(selectableBatches(mixed, 'b-2').map((b) => b.id)).toEqual(['b-1', 'b-2'])
  })

  it('defaults hours to 24 for a new brooder', () => {
    expect(createBrooderFormValues()).toEqual({
      name: '',
      batchId: '',
      batchName: '',
      watts: '',
      hours: '24',
      chicks: '',
    })
  })

  it('populates batch name and hatched_count when selecting a batch', () => {
    const base = createBrooderFormValues()
    const picked = applyBatchSelection(base, 'b-1', BATCHES)
    expect(picked.batchId).toBe('b-1')
    expect(picked.batchName).toBe('Winter Chicken')
    expect(picked.chicks).toBe('48')

    // Null hatched_count clears chicks rather than keeping a previous batch value
    const pickedNull = applyBatchSelection(picked, 'b-2', BATCHES)
    expect(pickedNull.batchId).toBe('b-2')
    expect(pickedNull.batchName).toBe('Duck Batch 2')
    expect(pickedNull.chicks).toBe('')

    // Switching back to manual keeps editable batchName and clears batchId
    const manual = applyBatchSelection(picked, '', BATCHES)
    expect(manual.batchId).toBe('')
    expect(manual.batchName).toBe('Winter Chicken')
  })

  it('validates brooder inputs strictly', () => {
    const base = {
      name: 'Brooder A',
      batchId: '',
      batchName: 'Bought chicks',
      watts: '200',
      hours: '24',
      chicks: '50',
    }
    expect(validateBrooderValues(base)).toEqual({
      data: {
        name: 'Brooder A',
        batch_id: null,
        batch_name: 'Bought chicks',
        watts: 200,
        hours: 24,
        chicks: 50,
      },
    })
    expect(validateBrooderValues({ ...base, name: '   ' })).toEqual({
      error: 'Brooder name is required.',
    })
    expect(validateBrooderValues({ ...base, batchName: '' })).toEqual({
      error: 'Batch name is required.',
    })
    expect(validateBrooderValues({ ...base, watts: '' })).toEqual({
      error: 'Watts must be 0 or greater.',
    })
    expect(validateBrooderValues({ ...base, hours: '25' })).toEqual({
      error: 'Hours per day must be between 0 and 24.',
    })
    expect(validateBrooderValues({ ...base, chicks: '12.5' })).toEqual({
      error: 'Chicks must be a non-negative whole number.',
    })
  })

  it('calculates tariff rate rounded to 2 decimals and rejects units <= 0', () => {
    expect(calculateRateText('50')).toEqual({ rateText: '4.86' })
    expect(calculateRateText('100')).toEqual({ rateText: '6.37' })
    expect(calculateRateText('250')).toEqual({ rateText: '8.03' })
    expect(calculateRateText('0')).toEqual({ error: 'Units must be greater than 0.' })
    expect(calculateRateText('-10')).toEqual({ error: 'Units must be greater than 0.' })
    expect(calculateRateText('')).toEqual({ error: 'Units must be greater than 0.' })
  })

  it('validates electricity rate input', () => {
    expect(validateRateText('8.93')).toEqual({ rate: 8.93 })
    expect(validateRateText('0')).toEqual({ error: 'Rate must be greater than 0.' })
    expect(validateRateText('')).toEqual({ error: 'Rate must be greater than 0.' })
  })
})

describe('Power P5 components', () => {
  it('renders PowerPage with 4 tabs and Settings warning', () => {
    const settingsHtml = renderToStaticMarkup(
      <ToastProvider>
        <PowerPage defaultTab="settings" />
      </ToastProvider>,
    )
    expect(settingsHtml).toContain('Daily')
    expect(settingsHtml).toContain('Batches')
    expect(settingsHtml).toContain('Reports')
    expect(settingsHtml).toContain('Settings')
    expect(settingsHtml).toContain(
      'Before changing watts, hours or batches, save a meter reading.',
    )

    const dailyHtml = renderToStaticMarkup(
      <ToastProvider>
        <PowerPage defaultTab="daily" />
      </ToastProvider>,
    )
    expect(dailyHtml).toContain('aria-selected="true"')
    expect(dailyHtml).not.toContain('Daily meter readings will be added soon.')
    expect(dailyHtml).toContain('Loading power readings...')

    const defaultTabHtml = renderToStaticMarkup(
      <ToastProvider>
        <PowerPage />
      </ToastProvider>,
    )
    expect(defaultTabHtml).toContain('Loading power readings...')

    const batchesHtml = renderToStaticMarkup(
      <ToastProvider>
        <PowerPage defaultTab="batches" />
      </ToastProvider>,
    )
    expect(batchesHtml).not.toContain('Batch electricity costs will be added soon.')
    expect(batchesHtml).toContain('Loading batch costs...')

    const reportsHtml = renderToStaticMarkup(
      <ToastProvider>
        <PowerPage defaultTab="reports" />
      </ToastProvider>,
    )
    expect(reportsHtml).not.toContain('Electricity reports will be added soon.')
    expect(reportsHtml).toContain('Loading electricity reports...')
  })

  it('renders BrooderForm with manual option, batches, and default 24 hours', () => {
    const html = renderToStaticMarkup(
      <BrooderForm batches={BATCHES} onSaved={() => {}} />,
    )
    expect(html).toContain('Manual / bought chicks')
    expect(html).toContain('Winter Chicken')
    expect(html).toContain('Duck Batch 2')
    expect(html).toContain('value="24"')
    expect(html).toContain('Add Brooder')
  })

  it('renders BrooderList empty state and brooder rows with Edit/Delete', () => {
    const emptyHtml = renderToStaticMarkup(
      <BrooderList brooders={[]} onEdit={() => {}} onDelete={() => {}} />,
    )
    expect(emptyHtml).toContain('No brooders yet. Add one above.')

    const listHtml = renderToStaticMarkup(
      <BrooderList brooders={[BROODER]} onEdit={() => {}} onDelete={() => {}} />,
    )
    expect(listHtml).toContain('Brooder A')
    expect(listHtml).toContain('Winter Chicken')
    expect(listHtml).toContain('200 W')
    expect(listHtml).toContain('24 h/day')
    expect(listHtml).toContain('48 chicks')
    expect(listHtml).toContain('Edit')
    expect(listHtml).toContain('Delete')
  })

  it('renders MeterSettings with meter modes, rate mode, rate, and tariff calculator', () => {
    const html = renderToStaticMarkup(
      <MeterSettings settings={SETTINGS} onSaved={() => {}} />,
    )
    expect(html).toContain('Home and farm together')
    expect(html).toContain('Farm only')
    expect(html).toContain('Rate mode')
    expect(html).toContain('Fixed rate')
    expect(html).toContain('Auto (monthly bill slab)')
    expect(html).toContain('Price per unit (with VAT)')
    expect(html).toContain('value="8.93"')
    expect(html).toContain('Save Settings')
    expect(html).toContain('Rate calculator')
    expect(html).toContain('Residential LT-A (BERC)')
    expect(html).toContain('1 June 2026')
    expect(html).toContain('Calculate rate')

    const autoHtml = renderToStaticMarkup(
      <MeterSettings settings={{ ...SETTINGS, rate_mode: 'auto' }} onSaved={() => {}} />,
    )
    expect(autoHtml).toContain('current month is marked as estimated')
  })
})
