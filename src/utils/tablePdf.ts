import { jsPDF } from 'jspdf';

export interface PdfTableColumn {
  header: string;
  align?: 'left' | 'right' | 'center';
}

export interface ExportTablePdfOptions {
  title: string;
  fileName: string;
  columns: PdfTableColumn[];
  rows: Array<Array<string | number>>;
  subtitle?: string;
}

function sanitizePdfText(raw: string | number): string {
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

function formatReadableTitle(raw: string): string {
  return raw
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

export function buildTablePdf(options: ExportTablePdfOptions): jsPDF {
  const { columns, rows } = options;
  const orientation = columns.length >= 6 ? 'landscape' : 'portrait';
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const marginBottom = 14;
  const usableWidth = pageWidth - marginX * 2;
  const lineHeight = 4.0;
  const cellPadX = 2.0;
  const cellPadY = 2.0;

  // Compute proportional column widths from header & cell lengths
  const colWeights = columns.map((col, colIdx) => {
    let maxLen = sanitizePdfText(col.header).length;
    const sampleLimit = Math.min(rows.length, 60);
    for (let r = 0; r < sampleLimit; r++) {
      const len = sanitizePdfText(rows[r]?.[colIdx] ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return Math.min(Math.max(maxLen, 6), 34);
  });
  const totalWeight = colWeights.reduce((acc, w) => acc + w, 0) || 1;
  const colWidths = colWeights.map((w) => (w / totalWeight) * usableWidth);

  let y = 14;

  // Document Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  const displayTitle = sanitizePdfText(`POS ENTERPRISE — ${formatReadableTitle(options.title)}`);
  doc.text(displayTitle, marginX, y);
  y += 5.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  const exportStamp = new Date().toLocaleString('fr-FR');
  const subtitleText = options.subtitle
    ? `${options.subtitle} · ${rows.length} ligne(s) · Exporté le ${exportStamp}`
    : `${rows.length} ligne(s) exportée(s) · ${exportStamp}`;
  doc.text(sanitizePdfText(subtitleText), marginX, y);
  y += 3.5;

  doc.setDrawColor(37, 99, 235);
  doc.setLineWidth(0.5);
  doc.line(marginX, y, pageWidth - marginX, y);
  doc.setLineWidth(0.2);
  y += 5;

  const drawTableHeader = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);

    const headerLinesPerCol = columns.map((col, idx) =>
      doc.splitTextToSize(sanitizePdfText(col.header), Math.max(8, colWidths[idx] - cellPadX * 2)) as string[]
    );
    const maxHeaderLines = Math.max(1, ...headerLinesPerCol.map((l) => l.length));
    const headerHeight = maxHeaderLines * lineHeight + cellPadY * 2;

    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.rect(marginX, y, usableWidth, headerHeight, 'FD');

    doc.setTextColor(30, 41, 59);
    let x = marginX;
    columns.forEach((col, idx) => {
      const w = colWidths[idx];
      const lines = headerLinesPerCol[idx];
      lines.forEach((line, lIdx) => {
        const textY = y + cellPadY + 3 + lIdx * lineHeight;
        if (col.align === 'right') {
          doc.text(line, x + w - cellPadX, textY, { align: 'right' });
        } else if (col.align === 'center') {
          doc.text(line, x + w / 2, textY, { align: 'center' });
        } else {
          doc.text(line, x + cellPadX, textY);
        }
      });
      x += w;
    });
    y += headerHeight;
  };

  drawTableHeader();

  if (rows.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('Aucune donnée à exporter.', marginX + 2, y + 7);
  } else {
    rows.forEach((row, rowIdx) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);

      const cellLinesPerCol = columns.map((_, idx) =>
        doc.splitTextToSize(
          sanitizePdfText(row[idx] ?? ''),
          Math.max(8, colWidths[idx] - cellPadX * 2)
        ) as string[]
      );
      const maxLines = Math.max(1, ...cellLinesPerCol.map((l) => l.length));
      const rowHeight = maxLines * lineHeight + cellPadY * 2;

      if (y + rowHeight > pageHeight - marginBottom) {
        doc.addPage();
        y = 14;
        drawTableHeader();
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
      }

      if (rowIdx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, y, usableWidth, rowHeight, 'F');
      }

      doc.setDrawColor(226, 232, 240);
      doc.line(marginX, y + rowHeight, pageWidth - marginX, y + rowHeight);

      doc.setTextColor(15, 23, 42);
      let x = marginX;
      columns.forEach((col, idx) => {
        const w = colWidths[idx];
        const lines = cellLinesPerCol[idx];
        lines.forEach((line, lIdx) => {
          const textY = y + cellPadY + 2.9 + lIdx * lineHeight;
          if (col.align === 'right') {
            doc.text(line, x + w - cellPadX, textY, { align: 'right' });
          } else if (col.align === 'center') {
            doc.text(line, x + w / 2, textY, { align: 'center' });
          } else {
            doc.text(line, x + cellPadX, textY);
          }
        });
        x += w;
      });

      y += rowHeight;
    });
  }

  // Footer with page numbers across all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(sanitizePdfText('POS ENTERPRISE — Export PDF'), marginX, pageHeight - 7);
    doc.text(`Page ${p} / ${totalPages}`, pageWidth - marginX, pageHeight - 7, { align: 'right' });
  }

  return doc;
}

export function exportTablePdf(options: ExportTablePdfOptions): string {
  const doc = buildTablePdf(options);
  const safeName = (options.fileName || 'export').replace(/\.pdf$/i, '');
  const filename = `${safeName}.pdf`;
  doc.save(filename);
  return filename;
}
