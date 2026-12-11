import { jsPDF } from 'jspdf'
import { autoTable } from 'jspdf-autotable'
import { dateRange, place, registrationNo, type Registration } from '../lib'
import { type AdminWorkshop, regLabel } from './util'

// The participant list as a PDF to print or share with the team (A4, landscape): who registered, and where each
// registration stands: confirmed and paid, awaiting payment, waitlisted, interested, cancelled. Loaded only when the
// button is pressed.

const TERRACOTTA: [number, number, number] = [159, 87, 56]
const MOSS: [number, number, number] = [57, 61, 45]
const INK: [number, number, number] = [43, 38, 32]
const MUTED: [number, number, number] = [95, 87, 78]

const TONE: Partial<Record<Registration['status'], [number, number, number]>> = {
  confirmed: [70, 84, 42],
  held: TERRACOTTA,
  verifying: [127, 75, 0],
  waitlisted: [52, 98, 112],
  cancelled: MUTED,
  expired: MUTED,
}

// The PDF's built-in font covers Western European text only: other characters become "?" rather than garbage.
const WIN_ANSI = /[^\n\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/g
const safe = (v: string | null | undefined) => (v ?? '').replace(/₹\s?/g, 'Rs. ').normalize('NFC').replace(WIN_ANSI, '?').trim()

const money = (n: number) => `Rs. ${n.toLocaleString('en-IN')}`

function paid(r: Registration) {
  if (!r.amount_inr && !r.paid_inr) return r.status === 'confirmed' ? 'Free' : ''
  if (r.paid_inr > 0) return r.refunded_inr > 0 ? `${money(r.paid_inr)}\nrefunded ${money(r.refunded_inr)}` : money(r.paid_inr)
  // confirmed by hand in the admin: by the UPI reference they sent, or marked as paid
  if (r.status === 'confirmed') return `${money(r.amount_inr)}\n${r.payment_reference ? 'UPI' : 'marked paid'}`
  return r.status === 'held' || r.status === 'verifying' ? 'Not paid' : ''
}

const SUMMARY: [string, (r: Registration) => boolean][] = [
  ['Confirmed', (r) => r.status === 'confirmed'],
  ['Awaiting payment', (r) => r.status === 'held' || r.status === 'verifying'],
  ['Waitlist', (r) => r.status === 'waitlisted'],
  ['Interested', (r) => r.status === 'interested'],
  ['Cancelled or ended', (r) => r.status === 'cancelled' || r.status === 'expired'],
]

/** `rows`: the people to list (what the admin is looking at); `all`: everyone, for the counts at the top. */
export function participantsPdf(w: AdminWorkshop, rows: Registration[], all: Registration[], shown: string) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' })
  const width = doc.internal.pageSize.getWidth()
  const height = doc.internal.pageSize.getHeight()
  const left = 36

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(...TERRACOTTA)
  doc.text('HEARTISAN HOME  ·  PARTICIPANTS', left, 40)

  doc.setFontSize(19)
  doc.setTextColor(...INK)
  const title = doc.splitTextToSize(safe(w.title), width - left * 2) as string[]
  doc.text(title, left, 64)
  let y = 64 + (title.length - 1) * 22

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.setTextColor(...MUTED)
  const when = w.dates_tba ? 'Dates to be announced' : dateRange(w.starts_on, w.ends_on)
  doc.text(safe([when, place(w)].filter(Boolean).join('  ·  ')), left, (y += 18))

  const counts = SUMMARY.map(([label, test]) => `${label} ${all.filter(test).length}`).join('   ·   ')
  doc.setTextColor(...INK)
  doc.text(`${all.length} registered   ·   ${counts}`, left, (y += 16))

  const generated = new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
  doc.setTextColor(...MUTED)
  doc.text(`Showing: ${safe(shown)} (${rows.length})   ·   Made ${generated} IST`, left, (y += 14))

  autoTable(doc, {
    startY: y + 14,
    margin: { left, right: left, bottom: 40 },
    head: [['#', 'Reg. no.', 'Name', 'Phone', 'Email', 'City', 'Status', 'Paid', 'Stay', 'Food needs', 'Emergency contact', 'Here']],
    body: rows.map((r, i) => [
      String(i + 1),
      registrationNo(r),
      safe(r.name),
      safe(r.phone),
      safe(r.email),
      safe(r.city),
      r.status === 'waitlisted' && r.waitlist_position ? `Waitlist #${r.waitlist_position}` : regLabel(r),
      paid(r),
      r.needs_stay ? 'Yes' : '',
      safe(r.food_needs),
      safe([r.emergency_name, r.emergency_phone].filter(Boolean).join('\n')),
      '',
    ]),
    theme: 'grid',
    rowPageBreak: 'avoid', // a person's row stays on one page
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 4, textColor: INK, lineColor: [221, 213, 200], lineWidth: 0.5, valign: 'middle', overflow: 'linebreak' },
    headStyles: { fillColor: MOSS, textColor: [242, 235, 224], fontStyle: 'bold', fontSize: 8 },
    alternateRowStyles: { fillColor: [250, 246, 239] },
    columnStyles: {
      0: { cellWidth: 20, halign: 'right', textColor: MUTED },
      1: { cellWidth: 50, fontStyle: 'bold' },
      2: { cellWidth: 92, fontStyle: 'bold' },
      3: { cellWidth: 74 },
      4: { cellWidth: 118 },
      5: { cellWidth: 62 },
      6: { cellWidth: 70 },
      7: { cellWidth: 58 },
      8: { cellWidth: 30, halign: 'center' },
      9: { cellWidth: 'auto' },
      10: { cellWidth: 84 },
      11: { cellWidth: 30 },
    },
    didParseCell: (d) => {
      const r = rows[d.row.index]
      if (d.section !== 'body' || !r) return
      if (d.column.index === 6) {
        d.cell.styles.fontStyle = 'bold'
        d.cell.styles.textColor = TONE[r.status] ?? INK
      }
      if (d.column.index === 7 && d.cell.raw === 'Not paid') d.cell.styles.textColor = TERRACOTTA
    },
    // a box to tick at the door; already ticked for people checked in from the admin
    didDrawCell: (d) => {
      const r = rows[d.row.index]
      if (d.section !== 'body' || d.column.index !== 11 || !r) return
      const size = 9
      const x = d.cell.x + (d.cell.width - size) / 2
      const top = d.cell.y + (d.cell.height - size) / 2
      doc.setDrawColor(...MUTED)
      doc.setLineWidth(0.7)
      doc.rect(x, top, size, size)
      if (r.checked_in_at) {
        doc.setDrawColor(70, 84, 42)
        doc.setLineWidth(1.4)
        doc.lines([[2.6, 2.8], [5, -6]], x + 1.6, top + 4.6)
      }
    },
  })

  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(...MUTED)
    doc.text('Private: personal details of participants. Please do not share outside the team.', left, height - 20)
    doc.text(`Page ${p} of ${pages}`, width - left, height - 20, { align: 'right' })
  }

  const tab = shown.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  doc.save(`${w.slug}-${tab || 'participants'}.pdf`)
}
