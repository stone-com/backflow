// Row types for the tables the app uses. Keep in sync with supabase/migrations.
// (Can be replaced later by `npx supabase gen types typescript --local`.)

export type Role = 'owner' | 'tester'

export interface Organization {
  id: string
  name: string
  legal_name: string | null
  logo_path: string | null
  address_line1: string | null
  address_line2: string | null
  city: string | null
  state: string | null
  zip: string | null
  phone: string | null
  email: string | null
  website: string | null
  contractor_license_number: string | null
  business_license_numbers: Record<string, string>
  default_invoice_terms: string | null
  report_footer_text: string | null
  timezone: string
  jurisdiction: string
  default_start_address: string | null
  owner_notification_email: string | null
}

export interface Profile {
  id: string
  organization_id: string
  name: string
  email: string
  phone: string | null
  role: Role
  active: boolean
  bat_cert_number: string | null
  bat_cert_expiry: string | null
  bat_cert_card_path: string | null
  permissions: Record<string, boolean>
  deleted_at: string | null
}

export interface TestKit {
  id: string
  organization_id: string
  user_id: string | null
  make: string
  model: string | null
  serial_number: string
  last_lab_verification_date: string | null
  lab_document_path: string | null
  is_primary: boolean
  active: boolean
  notes: string | null
  deleted_at: string | null
}

export type SubmissionMethod = 'email' | 'portal_assist'

export interface Purveyor {
  id: string
  organization_id: string | null
  name: string
  pws_id: string | null
  type: 'city' | 'pud' | 'water_company' | 'district' | 'other' | null
  address: string | null
  phone: string | null
  website: string | null
  ccs_contact_name: string | null
  ccs_contact_email: string | null
  default_submission_method: SubmissionMethod
  submission_email: string | null
  portal_name: string | null
  portal_url: string | null
  report_template_id: string | null
  requires_cert_and_kit_docs: boolean
  failed_test_rule: string | null
  file_failed_tests_immediately: boolean
  failed_repair_notice_days: number | null
  due_rule_text: string | null
  requires_test_tag: boolean
  notes: string | null
  verification_status: 'verified' | 'unverified'
  deleted_at: string | null
}

export interface PurveyorSettings {
  id: string
  organization_id: string
  purveyor_id: string
  submission_method: SubmissionMethod | null
  submission_email_override: string | null
  report_template_id: string | null
  cc_customer_default: boolean
  attach_cert_and_kit_docs: boolean | null
  batch_sending: 'immediate' | 'daily'
  live_sending: boolean
  tester_account_notes: string | null
  active: boolean
}

export interface ReportTemplate {
  id: string
  organization_id: string | null
  code: string
  name: string
  layout_type: 'pdf_overlay' | 'rendered'
}

export interface RequiredField {
  key: string
  label: string
  group: string
  optional?: boolean
  applies_to?: string[]
}

export interface RuleSet {
  id: string
  organization_id: string | null
  jurisdiction: string
  name: string
  version: string
  effective_date: string
  assembly_types: string[]
  required_report_fields: RequiredField[]
  calibration_max_age_days: number
  cert_expiry_rule: string
  expiry_alert_days: number[]
  certification_statement: string
  record_retention_years: number
  source_notes: string | null
}

export interface AssemblyType {
  code: string
  name: string
  testable: boolean
  reading_schema: string
  sort_order: number
}

export interface PassFailThreshold {
  id: string
  rule_set_id: string
  assembly_type: string
  reading_key: string
  operator: '>=' | '>' | '<=' | '<'
  value: number
  unit: string
  confirmed_by: string | null
  confirmed_at: string | null
  notes: string | null
}

export interface AuditEntry {
  id: number
  actor_id: string | null
  action: string
  entity: string
  entity_id: string | null
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  created_at: string
}
