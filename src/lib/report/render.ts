// Renders a test report PDF from a layout and report data (spec M8, 10.6). Pure: no network, so it
// runs the same in the browser (preview and approval) and in tests.
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib'
import { readingGroups, type ReadingField, type Readings } from '../readings'
import type { FieldSpec, Layout, ReportData, Section, Value } from './types'

const W = 612, H = 792, M = 32, CW = W - 2 * M
const INK = rgb(0.1, 0.12, 0.16), GREY = rgb(0.42, 0.45, 0.5), LINE = rgb(0.78, 0.8, 0.84), BAND = rgb(0.93, 0.95, 0.97)
const BRAND = rgb(0.043, 0.31, 0.424)

/** Standard PDF fonts only cover Windows-1252; swap the usual typographic characters and drop the rest. */
export function pdfSafe(s: string): string {
  return s
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
    .replace(/…/g, '...').replace(/[≥]/g, '>=').replace(/[≤]/g, '<=').replace(/·/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '?')
}

function text(v: Value): string {
  if (v === null || v === undefined || v === '') return ''
  if (v === true) return 'Yes'
  if (v === false) return 'No'
  return String(v)
}

function readingText(f: ReadingField, r: Readings): string {
  if (f.orFlag && r[f.orFlag.key] === true) return f.orFlag.label
  const v = r[f.key]
  if (v === null || v === undefined || v === '') return ''
  if (f.kind === 'yesno') return v === true ? (f.yesLabel ?? 'Yes') : (f.noLabel ?? 'No')
  if (f.kind === 'psid') return `${v} psid`
  if (f.kind === 'inches') return `${v} in`
  return String(v)
}

class Writer {
  doc: PDFDocument
  page!: PDFPage
  y = 0
  font!: PDFFont
  bold!: PDFFont
  images: { logo?: PDFImage; sig: Record<string, PDFImage | undefined> } = { sig: {} }
  layout: Layout
  data: ReportData
  constructor(doc: PDFDocument, layout: Layout, data: ReportData) { this.doc = doc; this.layout = layout; this.data = data }

  async init() {
    this.font = await this.doc.embedFont(StandardFonts.Helvetica)
    this.bold = await this.doc.embedFont(StandardFonts.HelveticaBold)
    const { logo, signatures } = this.data
    if (logo) {
      try { this.images.logo = logo.type === 'png' ? await this.doc.embedPng(logo.bytes) : await this.doc.embedJpg(logo.bytes) } catch { /* unreadable logo: skip it */ }
    }
    for (const k of ['initial', 'final'] as const) {
      const s = signatures[k]
      if (s?.startsWith('data:image/png;base64,')) {
        try { this.images.sig[k] = await this.doc.embedPng(s) } catch { /* skip */ }
      }
    }
  }

  newPage(first = false) {
    this.page = this.doc.addPage([W, H])
    this.y = H - M
    if (first) this.header()
    else {
      this.t(pdfSafe(`${this.layout.title} (continued)`), M, this.y - 9, 9, this.bold, GREY)
      this.y -= 18
    }
  }

  need(h: number) { if (this.y - h < M + 24) this.newPage() }

  t(s: string, x: number, y: number, size: number, font = this.font, color = INK) {
    this.page.drawText(pdfSafe(s), { x, y, size, font, color })
  }

  /** Text cut to fit a width, with an ellipsis. */
  fit(s: string, width: number, size: number, font = this.font): string {
    let out = pdfSafe(s)
    if (font.widthOfTextAtSize(out, size) <= width) return out
    while (out.length > 1 && font.widthOfTextAtSize(out + '...', size) > width) out = out.slice(0, -1)
    return out + '...'
  }

  wrap(s: string, width: number, size: number, font = this.font): string[] {
    const lines: string[] = []
    for (const para of pdfSafe(s).split('\n')) {
      let line = ''
      for (const word of para.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word
        if (font.widthOfTextAtSize(next, size) > width && line) { lines.push(line); line = word } else line = next
      }
      lines.push(line)
    }
    return lines
  }

  box(x: number, y: number, w: number, h: number, fill?: ReturnType<typeof rgb>) {
    this.page.drawRectangle({ x, y, width: w, height: h, borderColor: LINE, borderWidth: 0.6, color: fill })
  }

  checkbox(x: number, y: number, on: boolean, label: string): number {
    this.page.drawRectangle({ x, y, width: 8, height: 8, borderColor: INK, borderWidth: 0.7 })
    if (on) {
      this.page.drawLine({ start: { x: x + 1.5, y: y + 1.5 }, end: { x: x + 6.5, y: y + 6.5 }, thickness: 1.1, color: INK })
      this.page.drawLine({ start: { x: x + 1.5, y: y + 6.5 }, end: { x: x + 6.5, y: y + 1.5 }, thickness: 1.1, color: INK })
    }
    this.t(label, x + 11, y + 1, 8, on ? this.bold : this.font)
    return x + 11 + this.font.widthOfTextAtSize(pdfSafe(label), 8) + 10
  }

  header() {
    const v = this.data.values
    let top = this.y
    if (this.images.logo) {
      const s = this.images.logo.scaleToFit(150, 54)
      this.page.drawImage(this.images.logo, { x: M, y: top - s.height, width: s.width, height: s.height })
    }
    const right = [text(v['org.name']), text(v['org.address']), [text(v['org.phone']), text(v['org.email'])].filter(Boolean).join('   '),
      v['org.license'] ? `License # ${text(v['org.license'])}` : ''].filter(Boolean)
    right.forEach((line, i) => {
      const size = i === 0 ? 11 : 8, f = i === 0 ? this.bold : this.font
      const w = f.widthOfTextAtSize(pdfSafe(line), size)
      this.t(line, W - M - w, top - 11 - i * 11, size, f, i === 0 ? INK : GREY)
    })
    top -= 64
    const tw = this.bold.widthOfTextAtSize(pdfSafe(this.layout.title), 15)
    this.t(this.layout.title, (W - tw) / 2, top, 15, this.bold, BRAND)
    if (this.layout.subtitle) {
      const sw = this.font.widthOfTextAtSize(pdfSafe(this.layout.subtitle), 9)
      this.t(this.layout.subtitle, (W - sw) / 2, top - 13, 9, this.font, GREY)
    }
    this.y = top - 24
    if (this.data.amendedNote) {
      this.page.drawRectangle({ x: M, y: this.y - 18, width: CW, height: 18, color: rgb(1, 0.95, 0.85) })
      this.t(this.fit(`AMENDED REPORT: ${this.data.amendedNote}`, CW - 12, 9, this.bold), M + 6, this.y - 12.5, 9, this.bold)
      this.y -= 24
    }
  }

  /** Section band; keeps at least `keep` points of the section's content on the same page. */
  sectionTitle(title: string, keep = 26) {
    this.need(14 + keep)
    this.page.drawRectangle({ x: M, y: this.y - 14, width: CW, height: 14, color: BAND })
    this.t(title.toUpperCase(), M + 4, this.y - 10.5, 8, this.bold, BRAND)
    this.y -= 14
  }

  fields(spec: Extract<Section, { type: 'fields' }>) {
    const colW = CW / spec.columns, rowH = 24
    if (spec.title) this.sectionTitle(spec.title, rowH)
    let col = 0
    this.need(rowH)
    for (const f of spec.fields.filter((x) => !x.types || x.types.includes(this.data.typeCode))) {
      const span = Math.min(f.span ?? 1, spec.columns)
      if (col + span > spec.columns) { col = 0; this.y -= rowH; this.need(rowH) }
      this.cell(f, M + col * colW, this.y - rowH, colW * span, rowH)
      col += span
    }
    this.y -= rowH + 4
  }

  cell(f: FieldSpec, x: number, y: number, w: number, h: number) {
    const v = this.data.values[f.key]
    this.box(x, y, w, h)
    this.t(this.fit(f.label, w - 6, 6.5), x + 3, y + h - 8, 6.5, this.font, GREY)
    const by = y + 4
    switch (f.kind ?? 'text') {
      case 'text': this.t(this.fit(text(v), w - 6, 9), x + 3, by, 9); break
      case 'check': this.checkbox(x + 3, by, v === true, ''); break
      case 'yesno': { const nx = this.checkbox(x + 3, by, v === true, 'Yes'); this.checkbox(nx, by, v === false, 'No'); break }
      case 'result': { const nx = this.checkbox(x + 3, by, v === 'pass', 'Pass'); this.checkbox(nx, by, v === 'fail', 'Fail'); break }
      case 'choice': { let nx = x + 3; for (const [val, label] of f.options ?? []) nx = this.checkbox(nx, by, v === val, label); break }
    }
  }

  readings(spec: Extract<Section, { type: 'readings' }>) {
    const final = spec.which === 'final'
    if (final && !this.data.hasFinal) return
    const r = final ? this.data.finalReadings : this.data.initialReadings
    const groups = readingGroups(this.data.typeCode)
    const colW = CW / 2, lineH = 12
    this.sectionTitle(spec.title, 14 + Math.max(0, ...groups.slice(0, 2).map((g) => g.fields.length)) * lineH + 4)
    for (let i = 0; i < groups.length; i += 2) {
      const pair = groups.slice(i, i + 2)
      const h = 14 + Math.max(...pair.map((g) => g.fields.length)) * lineH + 4
      this.need(h)
      pair.forEach((g, j) => {
        const x = M + j * colW
        this.box(x, this.y - h, colW, h)
        this.t(this.fit(g.title, colW - 8, 8, this.bold), x + 4, this.y - 11, 8, this.bold)
        g.fields.forEach((f, k) => {
          const ly = this.y - 24 - k * lineH
          this.t(this.fit(f.label, colW * 0.55, 8), x + 4, ly, 8, this.font, GREY)
          const val = readingText(f, r)
          this.t(this.fit(val || '-', colW * 0.4, 9, this.bold), x + colW * 0.58, ly, 9, this.bold)
        })
      })
      this.y -= h
    }
    this.need(20)
    this.box(M, this.y - 18, CW, 18)
    this.t('Result:', M + 4, this.y - 12, 8, this.bold)
    const v = this.data.values[spec.resultKey]
    const nx = this.checkbox(M + 44, this.y - 13, v === 'pass', 'Pass')
    this.checkbox(nx, this.y - 13, v === 'fail', 'Fail')
    this.y -= 22
  }

  paragraph(title: string, body: string[]) {
    this.sectionTitle(title)
    const lines = body.flatMap((b) => this.wrap(b, CW - 8, 9))
    for (const line of lines.length ? lines : ['-']) {
      this.need(12)
      this.t(line, M + 4, this.y - 11, 9)
      this.y -= 12
    }
    this.y -= 6
  }

  tester(spec: Extract<Section, { type: 'tester' }>) {
    if (spec.which === 'final' && !this.data.hasFinal) return
    const p = spec.which === 'final' ? 'final' : 'initial'
    const v = this.data.values
    const h = 48
    this.sectionTitle(spec.title, h)
    const fields: FieldSpec[] = [
      { label: 'BAT name', key: `${p}.tester_name` }, { label: 'BAT cert #', key: `${p}.tester_cert` },
      { label: 'Phone', key: `${p}.tester_phone` }, { label: 'Date / time', key: `${p}.date_time` },
      { label: 'Test kit (make, model)', key: `${p}.kit` }, { label: 'Kit serial #', key: `${p}.kit_serial` },
      { label: 'Kit accuracy verified', key: `${p}.kit_verified` }, { label: 'Company', key: 'org.name' },
    ]
    const sigW = 150, colW = (CW - sigW) / 4
    fields.forEach((f, i) => this.cell(f, M + (i % 4) * colW, this.y - 24 * (Math.floor(i / 4) + 1), colW, 24))
    this.box(M + CW - sigW, this.y - h, sigW, h)
    this.t('Signature', M + CW - sigW + 3, this.y - 8, 6.5, this.font, GREY)
    const img = this.images.sig[p]
    if (img) {
      const s = img.scaleToFit(sigW - 10, h - 12)
      this.page.drawImage(img, { x: M + CW - sigW + 5, y: this.y - h + 3, width: s.width, height: s.height })
    }
    void v
    this.y -= h + 4
  }

  certification() {
    const statement = this.wrap(this.data.certificationStatement, CW - 8, 8.5)
    this.sectionTitle('Certification', statement.length * 11 + 22)
    for (const line of statement) { this.t(line, M + 4, this.y - 11, 8.5); this.y -= 11 }
    this.y -= 4
    const v = this.data.values
    this.t(pdfSafe(`Signed electronically by ${text(v['initial.tester_name'])}, BAT cert # ${text(v['initial.tester_cert'])}, ${text(v['test.signed_at'])}`),
      M + 4, this.y - 10, 8.5, this.bold)
    this.y -= 18
  }

  footers() {
    const pages = this.doc.getPages()
    pages.forEach((pg, i) => {
      const left = pdfSafe(`Report version ${this.data.version}, generated ${this.data.generatedAt}${this.data.footerText ? `  |  ${this.data.footerText}` : ''}`)
      pg.drawText(this.fit(left, CW - 70, 7), { x: M, y: M - 12, size: 7, font: this.font, color: GREY })
      const right = `Page ${i + 1} of ${pages.length}`
      pg.drawText(right, { x: W - M - this.font.widthOfTextAtSize(right, 7), y: M - 12, size: 7, font: this.font, color: GREY })
    })
  }
}

export async function renderReport(layout: Layout, data: ReportData): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(pdfSafe(`${layout.title} - ${text(data.values['assembly.serial']) || text(data.values['site.address'])}`))
  doc.setCreator('Lacey Backflow app')
  doc.setProducer('pdf-lib')
  const w = new Writer(doc, layout, data)
  await w.init()
  w.newPage(true)
  for (const s of layout.sections) {
    switch (s.type) {
      case 'fields': w.fields(s); break
      case 'readings': w.readings(s); break
      case 'repairs': if (data.repairLines.length) w.paragraph(s.title, data.repairLines); break
      case 'remarks': w.paragraph(s.title, [text(data.values[s.key]) || 'None.']); break
      case 'tester': w.tester(s); break
      case 'certification': w.certification(); break
    }
  }
  w.footers()
  return doc.save()
}
