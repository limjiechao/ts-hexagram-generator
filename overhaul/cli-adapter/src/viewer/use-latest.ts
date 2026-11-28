import { useEffect, useRef } from 'react'

/**
 * A ref always holding the latest `value`, so a timer or an effect reads
 * the caller's latest callback without starting again when its identity
 * changes.
 */
export function useLatest<Value>(value: Value): { readonly current: Value } {
  const ref = useRef(value)
  useEffect(() => {
    ref.current = value
  })
  return ref
}
