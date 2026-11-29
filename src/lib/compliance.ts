// Compliance checks driven by the rule set (spec M7, section 8.2). No hardcoded WA values here:
// the limits come from rule_sets (calibration_max_age_days, cert_expiry_rule, expiry_alert_days).
import { addDays, daysBetween } from './dates'

export type ComplianceStatus = 'ok' | 'expiring' | 'expired' | 'missing'

export interface ComplianceResult {
  status: ComplianceStatus
  /** Last valid date (inclusive). Null when the source date is missing. */
  validThrough: string | null
  /** Days from `onDate` to `validThrough`; negative once expired. */
  daysLeft: number | null
}

export interface ComplianceRules {
  calibration_max_age_days: number
  expiry_alert_days: number[]
}

function classify(validThrough: string | null, onDate: string, alertDays: number[]): ComplianceResult {
  if (!validThrough) return { status: 'missing', validThrough: null, daysLeft: null }
  const daysLeft = daysBetween(onDate, validThrough)
  const alertWindow = Math.max(0, ...alertDays)
  const status: ComplianceStatus = daysLeft < 0 ? 'expired' : daysLeft <= alertWindow ? 'expiring' : 'ok'
  return { status, validThrough, daysLeft }
}

/**
 * Test kit accuracy verification: valid if the last lab verification was no more than
 * `calibration_max_age_days` before the test date (WAC 246-292-034(6) → 365 in the WA rule set).
 */
export function kitCalibrationStatus(
  lastVerification: string | null, onDate: string, rules: ComplianceRules,
): ComplianceResult {
  const validThrough = lastVerification ? addDays(lastVerification, rules.calibration_max_age_days) : null
  return classify(validThrough, onDate, rules.expiry_alert_days)
}

/** BAT certification: valid through its expiry date (inclusive). */
export function certStatus(expiry: string | null, onDate: string, rules: ComplianceRules): ComplianceResult {
  return classify(expiry, onDate, rules.expiry_alert_days)
}

/** Default expiry for a certificate under the rule set's cert_expiry_rule. */
export function defaultCertExpiry(rule: string, onDate: string): string | null {
  if (rule === 'dec31') return `${onDate.slice(0, 4)}-12-31`
  return null
}

export interface SignCheckInput {
  testDate: string
  certExpiry: string | null
  certNumber: string | null
  kitLastVerification: string | null
  rules: ComplianceRules
}

/** Whether a tester may sign a test on `testDate`, and why not. */
export function signingBlockers(input: SignCheckInput): string[] {
  const reasons: string[] = []
  if (!input.certNumber) reasons.push('No BAT certification number on file.')
  const cert = certStatus(input.certExpiry, input.testDate, input.rules)
  if (cert.status === 'missing') reasons.push('No BAT certification expiry date on file.')
  if (cert.status === 'expired') reasons.push(`BAT certification expired on ${cert.validThrough}.`)
  const kit = kitCalibrationStatus(input.kitLastVerification, input.testDate, input.rules)
  if (kit.status === 'missing') reasons.push('Test kit has no lab verification date.')
  if (kit.status === 'expired') {
    reasons.push(`Test kit verification is more than ${input.rules.calibration_max_age_days} days old (valid through ${kit.validThrough}).`)
  }
  return reasons
}
