import { useRegisterSW } from 'virtual:pwa-register/react'
import { Button } from './Button.tsx'

export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError(error) {
      console.error('Service worker registration failed:', error)
    },
  })

  if (!needRefresh) return null

  return (
    <div className="update-prompt" role="status" aria-live="polite">
      <p className="update-prompt-text">New version available</p>
      <div className="update-prompt-actions">
        <Button
          variant="primary"
          onClick={() => {
            void updateServiceWorker(true)
          }}
        >
          Update
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setNeedRefresh(false)
          }}
        >
          Later
        </Button>
      </div>
    </div>
  )
}
