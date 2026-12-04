import { describe, expect, it } from 'vitest'
import { TIER_FILTERS } from '../../src/features/bingo/hooks/useTierOptions'

describe('board difficulty filter', () => {
  it('offers Raid but not MegaRare, which a board barely has', () => {
    expect(TIER_FILTERS).toEqual(['all', 'Low', 'Mid', 'High', 'Raid'])
  })
})
