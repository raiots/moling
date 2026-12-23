import { useEffect, useState } from 'react'

export function usePeek(enabled: boolean) {
  const [peek, setPeek] = useState(false)
  useEffect(() => {
    if (!enabled) return
    const reset = () => setPeek(false)
    function down(event: KeyboardEvent) {
      if (event.repeat && event.key === 'Alt') return
      setPeek(event.key === 'Alt' && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.shiftKey)
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', reset, true)
    window.addEventListener('blur', reset)
    document.addEventListener('visibilitychange', reset)
    return () => {
      reset()
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', reset, true)
      window.removeEventListener('blur', reset)
      document.removeEventListener('visibilitychange', reset)
    }
  }, [enabled])
  return { peek: enabled && peek, setPeek }
}
