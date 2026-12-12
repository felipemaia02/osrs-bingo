import { describe, expect, it } from 'vitest'
import {
  emptyForm,
  cardToForm,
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

describe('exact quantity (090)', () => {
  const form = (exactQuantity: string) => ({
    ...emptyForm(),
    name: 'Tempoross',
    drops: [newDropRow({ name: 'Soaked page', exactQuantity })],
  })

  it('saves a whole number from 2 up, and nothing when empty', () => {
    expect(toRevisionPayload(form('25'))?.drops[0].exact_quantity).toBe(25)
    expect(toRevisionPayload(form(''))?.drops[0].exact_quantity).toBeNull()
  })

  it('refuses 1 and fractions', () => {
    expect(toRevisionPayload(form('1'))).toBeNull()
    expect(toRevisionPayload(form('2.5'))).toBeNull()
  })

  it('loads the stored exact quantity back into the form', () => {
    const drop = {
      key: 'soaked-page',
      name: 'Soaked page',
      progress_weight: 1,
      aliases: [],
      verification_note: null,
      counting_restriction: null,
      exact_quantity: 25,
    }
    const loaded = cardToForm({
      revision: { ...toRevisionPayload(form(''))!, drops: [drop] },
    } as never)
    expect(loaded.drops[0].exactQuantity).toBe('25')
  })
})

describe('manual submission mark (116)', () => {
  const form = (manualSubmission: boolean) => ({
    ...emptyForm(),
    name: 'Araxxor',
    drops: [newDropRow({ name: 'Nid', manualSubmission })],
  })

  it('is off by default and saved when ticked', () => {
    expect(newDropRow().manualSubmission).toBe(false)
    expect(toRevisionPayload(form(true))?.drops[0].manual_submission).toBe(true)
    expect(toRevisionPayload(form(false))?.drops[0].manual_submission).toBe(false)
  })

  it('loads the stored mark back into the form, off for older drops', () => {
    const payload = toRevisionPayload(form(true))!
    expect(cardToForm({ revision: payload } as never).drops[0].manualSubmission).toBe(true)
    const older = { ...payload.drops[0], manual_submission: undefined }
    expect(
      cardToForm({ revision: { ...payload, drops: [older] } } as never).drops[0].manualSubmission,
    ).toBe(false)
  })
})
