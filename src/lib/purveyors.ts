import type { Purveyor, PurveyorSettings, SubmissionMethod } from './types'

// Organization settings override the purveyor's public defaults.
export function effectiveMethod(p: Purveyor, s?: PurveyorSettings): SubmissionMethod {
  return s?.submission_method ?? p.default_submission_method
}
export function effectiveEmail(p: Purveyor, s?: PurveyorSettings): string | null {
  return s?.submission_email_override || p.submission_email
}
