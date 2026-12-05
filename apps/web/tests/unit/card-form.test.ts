import { describe, expect, it } from 'vitest'
import {
  emptyForm,
  newDropRow,
  toAcceptedDrops,
  toRevisionPayload,
} from '../../src/features/cards/cardForm'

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

describe('collects board drops (088)', () => {
  it('is off by default and saved when ticked', () => {
    const form = { ...emptyForm(), name: 'Pets', drops: [newDropRow({ name: 'Olmlet' })] }
    expect(toRevisionPayload(form)?.collects_board_drops).toBe(false)
    expect(toRevisionPayload({ ...form, collectsBoardDrops: true })?.collects_board_drops).toBe(
      true,
    )
  })
})
