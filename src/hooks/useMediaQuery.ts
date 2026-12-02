import { useEffect, useState } from 'react'

/** True while the CSS media query matches (e.g. phones: '(max-width: 767px)'). */
export function useMediaQuery(query: string) {
  const get = () => typeof window !== 'undefined' && window.matchMedia(query).matches
  const [match, setMatch] = useState(get)
  useEffect(() => {
    const m = window.matchMedia(query)
    const on = () => setMatch(m.matches)
    on()
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return match
}

export const useIsPhone = () => useMediaQuery('(max-width: 767px)')
