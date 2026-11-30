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

// ---- M-B records ----

export type CustomerType = 'residential_owner' | 'business' | 'hoa' | 'property_manager' | 'other'

export interface Customer {
  id: string
  organization_id: string
  name: string
  type: CustomerType
  contact_name: string | null
  phone: string | null
  phone_alt: string | null
  email: string | null
  email_alt: string | null
  billing_street: string | null
  billing_city: string | null
  billing_state: string | null
  billing_zip: string | null
  mailing_street: string | null
  mailing_city: string | null
  mailing_state: string | null
  mailing_zip: string | null
  auto_renew_annual_service: boolean
  consolidated_billing: boolean
  preferred_contact_method: 'email' | 'phone' | 'text' | 'mail' | null
  reminder_opt_out_email: boolean
  reminder_opt_out_sms: boolean
  legacy_id: string | null
  notes: string | null
  created_at: string
  deleted_at: string | null
}

export interface Site {
  id: string
  organization_id: string
  customer_id: string
  facility_name: string | null
  street: string
  city: string | null
  state: string | null
  zip: string | null
  lat: number | null
  lng: number | null
  geocode_status: 'pending' | 'ok' | 'failed' | 'manual'
  site_class: 'commercial' | 'residential'
  purveyor_id: string | null
  purveyor_account_number: string | null
  pws_id_override: string | null
  meter_numbers: string | null
  contact_name: string | null
  contact_phone: string | null
  contact_email: string | null
  access_notes: string | null
  gate_code: string | null
  hazard_warnings: string | null
  confined_space: boolean
  preferred_time_window: string | null
  notes: string | null
  created_at: string
  deleted_at: string | null
}

export interface Assembly {
  id: string
  organization_id: string
  site_id: string
  assembly_type: string
  manufacturer: string | null
  model: string | null
  serial_number: string | null
  size: string | null
  location: string | null
  hazard_type: string | null
  hazard_degree: 'high' | 'low' | 'unknown'
  protection: 'premises' | 'in_premises' | 'unknown'
  wa_approved: boolean | null
  usc_approved: boolean | null
  proper_installation: boolean | null
  proper_orientation: boolean | null
  installation_status: 'existing' | 'new' | 'replacement'
  install_date: string | null
  old_serial_number: string | null
  replaces_assembly_id: string | null
  replaced_by_assembly_id: string | null
  meter_number: string | null
  purveyor_assembly_id: string | null
  bypass_manufacturer: string | null
  bypass_model: string | null
  bypass_serial_number: string | null
  bypass_size: string | null
  status: 'active' | 'replaced' | 'removed'
  service_month: number | null
  next_due_date: string | null
  test_frequency_months: number
  legacy_status_flag: string | null
  notes: string | null
  created_at: string
  deleted_at: string | null
}

export interface LegacyTestRecord {
  id: string
  assembly_id: string
  test_date: string | null
  result: 'pass' | 'fail' | null
  tester_name: string | null
  legacy_job_number: string | null
  notes: string | null
  raw: Record<string, string>
}

export interface SearchHit {
  kind: 'customer' | 'site' | 'assembly'
  id: string
  title: string
  subtitle: string
  customer_id: string
  site_id: string | null
}

export interface ImportRowResult {
  row: number
  status: 'ok' | 'skipped' | 'error'
  messages: string[]
  customer_id?: string
  site_id?: string
  assembly_id?: string
}

export interface ImportResult {
  batch_id: string | null
  dry_run: boolean
  summary: Record<string, number>
  rows: ImportRowResult[]
}

export interface ImportBatch {
  id: string
  file_name: string | null
  status: 'committed' | 'rolled_back'
  row_count: number
  summary: Record<string, number>
  created_at: string
  rolled_back_at: string | null
}
