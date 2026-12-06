import { useEffect, useRef } from 'react'

// Reading progress only. Protection status belongs to the enforcing device.
export function SiteChrome() {
  const progressRef = useRef<HTMLSpanElement | null>(null)
  useEffect(() => {
    const onScroll = () => {
      const scrollable = document.documentElement.scrollHeight - window.innerHeight
      const progress = scrollable > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollable)) : 0
      if (progressRef.current) progressRef.current.style.transform = `scaleX(${progress})`
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [])
  return <div className="scroll-progress" aria-hidden="true"><span ref={progressRef} /></div>
}
