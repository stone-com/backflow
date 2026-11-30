import { describe, expect, it } from 'vitest'
import { toCsv } from './csv'

describe('toCsv', () => {
  it('quotes what needs quoting and turns objects into JSON', () => {
    const out = toCsv([{ a: 'x', b: 'has, comma' }, { a: 'say "hi"', c: { k: 1 }, b: null }])
    expect(out.startsWith('﻿')).toBe(true)
    expect(out.slice(1).split('\r\n')).toEqual(['a,b,c', 'x,"has, comma",', '"say ""hi""",,"{""k"":1}"', ''])
  })
  it('handles no rows', () => {
    expect(toCsv([])).toBe('﻿\r\n')
  })
})
