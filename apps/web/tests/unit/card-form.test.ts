import { describe, expect, it } from 'vitest'
import { newDropRow, toAcceptedDrops } from '../../src/features/cards/cardForm'

describe('toAcceptedDrops keys', () => {
  it('makes a key from the name of a new drop', () => {
    const [drop] = toAcceptedDrops([newDropRow({ name: "Tumeken's guardian" })])
    expect(drop.key).toBe('tumeken-s-guardian')
  })

  it('keeps the stored key of an existing drop', () => {
    const [drop] = toAcceptedDrops([newDropRow({ key: 'masori-piece-any', name: 'Masori mask' })])
    expect(drop.key).toBe('masori-piece-any')
  })

  it('never gives a new drop the key a renamed drop still holds', () => {
    const drops = toAcceptedDrops([
      newDropRow({ key: 'tumeken-s-guardian', name: "Tumeken's shadow (uncharged)" }),
      newDropRow({ name: "Tumeken's guardian" }),
    ])
    expect(drops.map((drop) => drop.key)).toEqual(['tumeken-s-guardian', 'tumeken-s-guardian-2'])
  })
})
