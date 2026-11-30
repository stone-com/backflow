import { describe, expect, it } from 'vitest'
import { missingReadings, numericReadings, readingGroups, repairComponents, suggestResult, unansweredReadings } from './readings'

const t = (assembly_type: string, reading_key: string, operator: '>=' | '>' | '<=' | '<', value: number) =>
  ({ assembly_type, reading_key, operator, value, unit: 'psid' })

describe('reading forms', () => {
  it('has a form for all 8 assembly types', () => {
    for (const code of ['DCVA', 'RPBA', 'PVBA', 'SVBA', 'DCDA', 'RPDA', 'AVB', 'AG']) expect(readingGroups(code).length).toBeGreaterThan(0)
  })
  it('detector assemblies have main and bypass readings', () => {
    const keys = numericReadings('RPDA').map((r) => r.key)
    expect(keys).toContain('main_relief_valve_opened_at_psid')
    expect(keys).toContain('bypass_cv1_held_psid')
    expect(numericReadings('DCDA').map((r) => r.key)).not.toContain('main_relief_valve_opened_at_psid')
  })
  it('AVB and air gap have no thresholdable readings', () => {
    expect(numericReadings('AVB')).toEqual([])
    expect(numericReadings('AG')).toEqual([])
  })
})

describe('missingReadings', () => {
  it('needs a number or the leaked flag for each check valve', () => {
    expect(missingReadings('DCVA', {})).toHaveLength(2)
    expect(missingReadings('DCVA', { cv1_held_psid: 2.1, cv2_leaked: true })).toEqual([])
  })
  it('zero is a reading, not a blank', () => {
    expect(missingReadings('PVBA', { air_inlet_opened_at_psid: 0, check_held_psid: 1.1 })).toEqual([])
  })
  it('RPBA needs the backpressure answer', () => {
    expect(missingReadings('RPBA', { relief_valve_opened_at_psid: 2.5, cv1_held_psid: 6 })).toEqual(['Check valve 2 (backpressure): under backpressure'])
    expect(missingReadings('RPBA', { relief_valve_opened_at_psid: 2.5, cv1_held_psid: 6, cv2_closed_tight: false })).toEqual([])
  })
  it('air gap needs its measurements', () => {
    expect(missingReadings('AG', { supply_pipe_diameter_in: 1 })).toHaveLength(2)
  })
  it('lists unanswered optional yes/no fields separately', () => {
    expect(unansweredReadings('DCVA', { cv1_held_psid: 2 })).toEqual(['Check valve 1: closed tight', 'Check valve 2: closed tight'])
  })
})

describe('suggestResult', () => {
  it('suggests nothing without thresholds (tester decides)', () => {
    expect(suggestResult('DCVA', { cv1_held_psid: 0.2 }, [])).toBeNull()
  })
  it('suggests nothing when only other types have thresholds', () => {
    expect(suggestResult('DCVA', { cv1_held_psid: 0.2 }, [t('RPBA', 'cv1_held_psid', '>=', 5)])).toBeNull()
  })
  it('uses owner thresholds when present', () => {
    const th = [t('DCVA', 'cv1_held_psid', '>=', 1), t('DCVA', 'cv2_held_psid', '>=', 1)]
    expect(suggestResult('DCVA', { cv1_held_psid: 2.3, cv2_held_psid: 1.0 }, th)?.result).toBe('pass')
    const fail = suggestResult('DCVA', { cv1_held_psid: 2.3, cv2_held_psid: 0.4 }, th)
    expect(fail?.result).toBe('fail')
    expect(fail?.reasons[0]).toContain('Check valve 2')
  })
  it('a leaked flag fails a thresholded reading', () => {
    expect(suggestResult('DCVA', { cv1_leaked: true }, [t('DCVA', 'cv1_held_psid', '>=', 1)])?.result).toBe('fail')
  })
})

describe('repairComponents', () => {
  it('RPBA includes the relief valve; PVBA the air inlet', () => {
    expect(repairComponents('RPBA').map((c) => c.key)).toContain('relief_valve')
    expect(repairComponents('PVBA').map((c) => c.key)).toContain('air_inlet')
    expect(repairComponents('AG')).toEqual([])
  })
})
