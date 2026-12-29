import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

let mockNeedRefresh = false
const mockSetNeedRefresh = vi.fn()
const mockUpdateServiceWorker = vi.fn(async () => {})

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({
    needRefresh: [mockNeedRefresh, mockSetNeedRefresh],
    offlineReady: [false, vi.fn()],
    updateServiceWorker: mockUpdateServiceWorker,
  }),
}))

const { UpdatePrompt } = await import('./UpdatePrompt.tsx')

describe('UpdatePrompt', () => {
  beforeEach(() => {
    mockNeedRefresh = false
    mockSetNeedRefresh.mockClear()
    mockUpdateServiceWorker.mockClear()
  })

  it('renders nothing when no update is waiting', () => {
    expect(renderToStaticMarkup(<UpdatePrompt />)).toBe('')
  })

  it('renders prompt message with Update and Later buttons when an update is waiting', () => {
    mockNeedRefresh = true

    const html = renderToStaticMarkup(<UpdatePrompt />)

    expect(html).toContain('New version available')
    expect(html).toContain('Update')
    expect(html).toContain('Later')
    expect(html).toContain('btn-primary')
    expect(html).toContain('btn-secondary')
    expect(mockUpdateServiceWorker).not.toHaveBeenCalled()
  })
})
