import { closeReasonOf } from '../admin-today/close-reason.js';
import {
  dsShareOf,
  isCancelledOrder,
  isDeliveredOrder,
  type AdminReportResponse,
  type ReportOrderRow,
} from './aggregate.js';
import type { ReportQuery } from './query.js';

/** Pure CSV (Excel-compatible UTF-8 BOM + CRLF) formatter with formula-injection protection. */

const TASHKENT_MS = 5 * 3_600_000;

function formatTashkentStamp(d: Date): string {
  return new Date(d.getTime() + TASHKENT_MS).toISOString().slice(0, 16).replace('T', ' ');
}

export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  let text = String(value);
  // Neutralize spreadsheet formula injection unless it is a plain signed integer.
  if (/^[=+\-@\t\r]/.test(text) && !/^-\d+$/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

const csvRow = (cells: Array<string | number | null | undefined>): string => cells.map(csvCell).join(',');

function paymentLabel(method: string | undefined): string {
  switch (method) {
    case 'CASH': return 'Naqd';
    case 'CARD': return 'Karta';
    case 'CARD_MANUAL': return 'Karta (restoran)';
    default: return method ?? '';
  }
}

function deliveryLabel(mode: string): string {
  switch (mode) {
    case 'TAXI': return 'Taksi';
    case 'COURIER': return 'DS Kuryer';
    case 'SELF': return 'Restoran özi';
    case 'PICKUP': return 'Olib ketiş';
    default: return mode;
  }
}

function statusLabel(status: string): string {
  if (isDeliveredOrder(status)) return 'Yetkazilgan';
  if (isCancelledOrder(status)) return 'Bekor qilingan';
  return 'Jarayonda';
}

export function reportCsvFilename(query: ReportQuery): string {
  if (query.all || !query.from || !query.to) return 'ds-hisobot-hammasi.csv';
  if (query.from === query.to) return `ds-hisobot-${query.from}.csv`;
  return `ds-hisobot-${query.from}_${query.to}.csv`;
}

export function formatReportCsv(report: AdminReportResponse, rows: ReportOrderRow[]): string {
  const s = report.summary;
  const periodText = report.range.all
    ? 'Hammasi'
    : report.range.from === report.range.to
      ? (report.range.from ?? '')
      : `${report.range.from} — ${report.range.to}`;
  const restName = report.range.restaurantId
    ? (report.restaurantsFilter.find(r => r.id === report.range.restaurantId)?.name ?? report.range.restaurantId)
    : 'Barça restoranlar';

  const lines: string[] = [
    csvRow(['DS Delivery — Hisobot']),
    csvRow(['Davr', periodText]),
    csvRow(['Restoran', restName]),
    csvRow(['Jami buyurtmalar', s.total]),
    csvRow(['Yetkazilgan', s.delivered]),
    csvRow(['Bekor qilingan', s.cancelled]),
    csvRow(['Aylanma (söm)', s.revenueSom]),
    csvRow(['DS uluşi (söm)', s.dsShareSom]),
    csvRow(['Karta (söm)', s.cardSom]),
    csvRow(['Naqd (söm)', s.cashSom]),
    csvRow(['Örtaça çek (söm)', s.avgCheckSom]),
    '',
    csvRow([
      'Kod',
      'Sana va vaqt',
      'Restoran',
      'Holat',
      'Tölov',
      'Yetkaziş',
      'Taomlar',
      'Aylanma (söm)',
      'DS uluşi (söm)',
      'Mijoz',
      'Telefon',
      'Manzil',
      'Bekor sababi',
    ]),
  ];

  for (const o of rows) {
    const delivered = isDeliveredOrder(o.status);
    const itemsText = o.items.map(it => `${it.name} x${it.quantity}`).join('; ');
    const phone = o.phoneSnapshot ?? o.customer.phone ?? '';
    lines.push(csvRow([
      `#${o.code}`,
      formatTashkentStamp(o.createdAt),
      o.restaurant.name,
      statusLabel(o.status),
      paymentLabel(o.payment?.method),
      deliveryLabel(o.deliveryMode),
      itemsText,
      delivered ? o.totalSom : 0,
      delivered ? dsShareOf(o) : 0,
      o.customer.displayName ?? '',
      phone,
      o.addressText,
      isCancelledOrder(o.status) ? (closeReasonOf(o) ?? '') : '',
    ]));
  }

  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}
