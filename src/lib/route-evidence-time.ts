import { useEffect, useState } from 'react'

export function useRouteEvidenceTime(updatedAt: string): Date {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  const snapshotTime = Date.parse(updatedAt)
  return new Date(snapshotTime > now ? snapshotTime : now)
}
