import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useDropLabel } from '../../src/features/cards/hooks/useDropLabel'
import '../../src/lib/i18n'

describe('drop label (090)', () => {
  it('adds the exact quantity players must get', () => {
    const { result } = renderHook(() => useDropLabel())
    expect(result.current({ name: 'Soaked page', exact_quantity: 25 })).toBe(
      'Soaked page × 25 (exact)',
    )
    expect(result.current({ name: 'Soaked page', exact_quantity: null })).toBe('Soaked page')
  })
})
