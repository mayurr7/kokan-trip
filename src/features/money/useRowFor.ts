import { useState } from 'react'
import { newRow, useTrip } from '../../lib/store'

/**
 * Gives the same new row id for the same entry until it is saved. If a save reached the server
 * but the reply was lost, pressing Save again then cannot record the money twice.
 */
export function useRowFor() {
  const { me } = useTrip()
  const [rows] = useState(() => new Map<string, ReturnType<typeof newRow>>())
  return {
    get: (key: string) => { const row = rows.get(key) ?? newRow(me.id); rows.set(key, row); return row },
    done: (key: string) => { rows.delete(key) },
  }
}
