import { jsPDF } from 'jspdf';
import type { Organization, Sale, SupportedLanguage } from '@/src/types/domain';
import { formatDateTime } from '@/src/utils/money';

function sanitizePdfText(raw: string): string {
  return String(raw ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/\u00B7/g, '·')
    .replace(/ò/g, 'o')
    .replace(/Ò/g, 'O')
    .replace(/[\u2026]/g, '...');
}

const PAYMENT_LABELS: Record<string, string> = {
  CASH: 'Espèces',
  CARD: 'Carte',
  MONCASH: 'MonCash',
  NATCASH: 'NatCash',
  BANK_TRANSFER: 'Virement',
  CUSTOMER_CREDIT: 'Crédit client',
};

export function buildSaleReceiptPdf(
  sale: Sale,
  organization?: Organization | null,
  language: SupportedLanguage = 'fr'
): jsPDF {
  const widthMm = 80;
  const marginX = 5;
  const contentW = widthMm - marginX * 2;

  // Measure line count dynamically so ticket height matches content cleanly
  const probe = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [widthMm, 297] });
  probe.setFont('helvetica', 'normal');
  probe.setFontSize(8);

  let wrappedItemLines = 0;
  for (const item of sale.items) {
    const label = sanitizePdfText(`${item.quantity}x ${item.name}`);
    const split = probe.splitTextToSize(label, contentW - 22) as string[];
    wrappedItemLines += Math.max(1, split.length) + 1;
  }
  const hasEmbeddedLogo = Boolean(
    organization?.logoUrl && /^data:image\/(png|jpeg|jpg);base64,/i.test(organization.logoUrl)
  );
  const paymentLineCount = Math.max(1, sale.payments.length);
  const estimatedHeight = Math.max(
    118,
    (hasEmbeddedLogo ? 88 : 72) + wrappedItemLines * 4.2 + paymentLineCount * 4.5 + 24
  );

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [widthMm, estimatedHeight],
  });

  let y = 8;

  const drawDivider = () => {
    doc.setDrawColor(180, 185, 195);
    doc.setLineDashPattern([1, 1], 0);
    doc.line(marginX, y, widthMm - marginX, y);
    doc.setLineDashPattern([], 0);
    y += 4;
  };

  const drawRow = (left: string, right: string, bold = false, fontSize = 8) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    doc.text(sanitizePdfText(left), marginX, y);
    doc.text(sanitizePdfText(right), widthMm - marginX, y, { align: 'right' });
    y += fontSize >= 9.5 ? 4.8 : 4.1;
  };

  if (hasEmbeddedLogo && organization?.logoUrl) {
    try {
      const fmt = organization.logoUrl.toLowerCase().includes('png') ? 'PNG' : 'JPEG';
      doc.addImage(organization.logoUrl, fmt, widthMm / 2 - 7, y, 14, 14);
      y += 17;
    } catch {
      // Ignore invalid or unsupported embedded image bytes
    }
  }

  // Header
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(sanitizePdfText(organization?.name || 'POS ENTERPRISE'), widthMm / 2, y, {
    align: 'center',
  });
  y += 4.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  if (organization?.taxId) {
    doc.text(sanitizePdfText(`NIF: ${organization.taxId}`), widthMm / 2, y, { align: 'center' });
    y += 3.6;
  }
  doc.text(sanitizePdfText(`${sale.branchName} · ${sale.registerName}`), widthMm / 2, y, {
    align: 'center',
  });
  y += 5;

  drawDivider();

  // Receipt metadata
  drawRow('Reçu:', `${sale.receiptNumber}`, true, 8.5);
  drawRow('Statut:', sale.status);
  drawRow('Date:', formatDateTime(sale.createdAt, language));
  drawRow('Client:', sale.customerName || 'Client de passage');
  drawRow('Caissier:', sale.cashierName);
  y += 1;

  drawDivider();

  // Itemized lines
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('ARTICLES', marginX, y);
  doc.text('TOTAL', widthMm - marginX, y, { align: 'right' });
  y += 4;

  for (const item of sale.items) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    const titleLines = doc.splitTextToSize(
      sanitizePdfText(`${item.quantity}x ${item.name}`),
      contentW - 22
    ) as string[];
    titleLines.forEach((line, idx) => {
      doc.text(line, marginX, y);
      if (idx === 0) {
        doc.text(sanitizePdfText(`${item.lineTotal} ${sale.currency}`), widthMm - marginX, y, {
          align: 'right',
        });
      }
      y += 3.8;
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(90, 100, 115);
    const unitDetail = `PU: ${item.unitPrice} ${sale.currency} · TCA ${item.taxRate}%`;
    doc.text(sanitizePdfText(unitDetail), marginX + 2, y);
    doc.setTextColor(15, 23, 42);
    y += 3.8;
  }

  y += 1;
  drawDivider();

  // Totals
  drawRow('Sous-total', `${sale.subtotal} ${sale.currency}`);
  drawRow('Remises', `-${sale.totalDiscount} ${sale.currency}`);
  drawRow('Taxes (TCA)', `${sale.totalTax} ${sale.currency}`);
  y += 0.5;
  drawRow('TOTAL TTC', `${sale.grandTotal} ${sale.currency}`, true, 10);
  y += 1;

  drawDivider();

  // Payments
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('RÈGLEMENTS', marginX, y);
  y += 3.8;
  for (const p of sale.payments) {
    const methodLabel = PAYMENT_LABELS[p.method] || p.method;
    drawRow(methodLabel, `${p.amount} ${p.currency}`, false, 7.8);
  }
  drawRow('Montant encaissé', `${sale.paidAmount} ${sale.currency}`, true, 8);
  drawRow('Monnaie rendue', `${sale.changeDue} ${sale.currency}`, false, 8);

  y += 2;
  drawDivider();

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(100, 110, 125);
  doc.text(sanitizePdfText('Merci de votre confiance · Document officiel PDF'), widthMm / 2, y, {
    align: 'center',
  });

  return doc;
}

export function downloadSaleReceiptPdf(
  sale: Sale,
  organization?: Organization | null,
  language: SupportedLanguage = 'fr'
): string {
  const doc = buildSaleReceiptPdf(sale, organization, language);
  const filename = `${sale.receiptNumber}.pdf`;
  doc.save(filename);
  return filename;
}
