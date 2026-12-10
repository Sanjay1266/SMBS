import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  BananaDailyReportResponse,
  BananaDayDetailResponse,
  BananaIntake,
  DailyReportResponse,
  DayDetailResponse,
  Sale,
  ShopSettings,
} from '../types';
import { formatAadhaar, formatDateTime, paymentMethodLabel } from '../api';

function formatPdfRs(amount: number | null | undefined): string {
  const val = Number(amount || 0);
  const formatted = val.toLocaleString('en-IN', {
    minimumFractionDigits: val % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `Rs. ${formatted}`;
}

interface HeaderBannerOptions {
  doc: jsPDF;
  settings: ShopSettings | null;
  rightTitle: string;
  rightLine1: string;
  rightLine2: string;
  rightPill?: string;
}

function drawHeaderBanner({
  doc,
  settings,
  rightTitle,
  rightLine1,
  rightLine2,
  rightPill,
}: HeaderBannerOptions): { pageWidth: number; pageHeight: number; margin: number; contentWidth: number } {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  const shopName = settings?.shop_name || 'Sri Murugan Agro Agencies';
  const tagline = settings?.tagline || 'Pesticides, Insecticides & Fertilizers';

  doc.setFillColor(6, 95, 70); // Emerald-800
  doc.rect(0, 0, pageWidth, 35, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(shopName, margin, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(tagline, margin, 19);

  const contactParts = [
    settings?.address || '',
    settings?.phone ? `Ph: ${settings.phone}` : '',
    settings?.gstin ? `GSTIN: ${settings.gstin}` : '',
  ].filter(Boolean);
  if (contactParts.length > 0) {
    doc.setFontSize(8);
    doc.text(contactParts.join('  |  '), margin, 26, { maxWidth: 112 });
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(rightTitle, pageWidth - margin, 12.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(rightLine1, pageWidth - margin, 18.5, { align: 'right' });
  doc.text(rightLine2, pageWidth - margin, 24, { align: 'right' });
  if (rightPill) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(rightPill, pageWidth - margin, 29.5, { align: 'right' });
  }

  return { pageWidth, pageHeight, margin, contentWidth };
}

function drawPageFooters(doc: jsPDF, shopName: string, footerLabel: string): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(231, 229, 228);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(120, 113, 108);
    doc.text(`${shopName} • ${footerLabel}`, margin, pageHeight - 7);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 7, { align: 'right' });
  }
}

interface ExportPdfParams {
  report: DailyReportResponse;
  settings: ShopSettings | null;
  dayDetail?: DayDetailResponse | null;
  reportTitle?: string;
  fileNameTag?: string;
}

export function exportDayWiseReportPdf({
  report,
  settings,
  dayDetail,
  reportTitle = 'DAY-WISE SALES REPORT',
  fileNameTag,
}: ExportPdfParams): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const shopName = settings?.shop_name || 'Sri Murugan Agro Agencies';
  const rangeLabel = report.range.all
    ? 'All Time (Overall)'
    : report.range.from === report.range.to
      ? `Single Day: ${report.range.from || ''}`
      : `${report.range.from || ''} to ${report.range.to || ''}`;

  const generatedStr = `Generated: ${new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })}`;

  const { pageHeight, margin, contentWidth } = drawHeaderBanner({
    doc,
    settings,
    rightTitle: reportTitle,
    rightLine1: `Period: ${rangeLabel}`,
    rightLine2: generatedStr,
  });

  // 2. Executive Summary Cards (3 columns x 2 rows)
  let y = 43;
  doc.setTextColor(28, 25, 23);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('1. Executive Period Summary', margin, y);
  y += 4;

  const s = report.summary;
  const kpis = [
    {
      label: 'Total Sales Billed',
      value: formatPdfRs(s.total_sales),
      sub: `${s.bill_count} bills across ${s.days_with_activity} active days`,
      accent: [6, 95, 70] as [number, number, number],
    },
    {
      label: 'Total Cash + GPay Collected',
      value: formatPdfRs(s.total_collected),
      sub: `Cash: ${formatPdfRs(s.total_cash_received)} | GPay: ${formatPdfRs(s.total_gpay_received)}`,
      accent: [4, 120, 87] as [number, number, number],
    },
    {
      label: 'Estimated Margin / Profit',
      value: formatPdfRs(s.estimated_profit),
      sub: 'Sold rate minus product cost price',
      accent: [21, 128, 61] as [number, number, number],
    },
    {
      label: 'Cash Received (Bills + Settled)',
      value: formatPdfRs(s.total_cash_received),
      sub: `Direct sales: ${formatPdfRs(s.cash_sales)}`,
      accent: [15, 118, 110] as [number, number, number],
    },
    {
      label: 'GPay / UPI Received',
      value: formatPdfRs(s.total_gpay_received),
      sub: `Direct sales: ${formatPdfRs(s.gpay_sales)}`,
      accent: [3, 105, 161] as [number, number, number],
    },
    {
      label: 'Credit Given vs. Settled',
      value: formatPdfRs(s.credit_given),
      sub: `Old balances settled: ${formatPdfRs(s.total_settled)}`,
      accent: [180, 83, 9] as [number, number, number],
    },
  ];

  const gap = 3.5;
  const cardW = (contentWidth - gap * 2) / 3;
  const cardH = 18;

  kpis.forEach((kpi, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const x = margin + col * (cardW + gap);
    const cy = y + row * (cardH + gap);

    doc.setFillColor(250, 250, 249);
    doc.setDrawColor(231, 229, 228);
    doc.roundedRect(x, cy, cardW, cardH, 2, 2, 'FD');

    doc.setFillColor(...kpi.accent);
    doc.rect(x, cy + 2, 1.3, cardH - 4, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(120, 113, 108);
    doc.text(kpi.label.toUpperCase(), x + 3.5, cy + 5.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(28, 25, 23);
    doc.text(kpi.value, x + 3.5, cy + 11.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(87, 83, 78);
    doc.text(kpi.sub, x + 3.5, cy + 15.6, { maxWidth: cardW - 5.5 });
  });

  y += cardH * 2 + gap + 8;

  // 3. Payment Mix Breakdown Table
  doc.setTextColor(28, 25, 23);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('2. Payment & Collection Summary', margin, y);

  const cashSettledTotal = Math.max(0, s.total_cash_received - s.cash_sales);
  const gpaySettledTotal = Math.max(0, s.total_gpay_received - s.gpay_sales);

  autoTable(doc, {
    startY: y + 3,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: { fontSize: 8.2, cellPadding: 2.3, textColor: [28, 25, 23] },
    headStyles: { fillColor: [245, 245, 244], textColor: [68, 64, 60], fontStyle: 'bold' },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right', fontStyle: 'bold' },
    },
    head: [['Category', 'Cash', 'GPay / UPI', 'Total']],
    body: [
      [
        'Direct Bill Collections (Cash & GPay Sales)',
        formatPdfRs(s.cash_sales),
        formatPdfRs(s.gpay_sales),
        formatPdfRs(s.cash_sales + s.gpay_sales),
      ],
      [
        'Credit Given on Bills (Added to Customer Balance)',
        '-',
        '-',
        formatPdfRs(s.credit_given),
      ],
      [
        'Customer Credit Settlements Received',
        formatPdfRs(cashSettledTotal),
        formatPdfRs(gpaySettledTotal),
        formatPdfRs(s.total_settled),
      ],
      [
        'Net Cash & GPay Received in Period',
        formatPdfRs(s.total_cash_received),
        formatPdfRs(s.total_gpay_received),
        formatPdfRs(s.total_collected),
      ],
    ],
  });

  // 4. Day-Wise Breakdown Table
  const afterSummaryY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 34;
  y = afterSummaryY + 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(28, 25, 23);
  doc.text('3. Day-Wise Sales & Collection Breakdown', margin, y);

  autoTable(doc, {
    startY: y + 3,
    margin: { left: margin, right: margin },
    theme: 'striped',
    styles: { fontSize: 7.7, cellPadding: 2.1, textColor: [28, 25, 23] },
    headStyles: { fillColor: [6, 95, 70], textColor: [255, 255, 255], fontStyle: 'bold' },
    footStyles: { fillColor: [236, 253, 245], textColor: [6, 95, 70], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 249] },
    columnStyles: {
      0: { cellWidth: 22 },
      1: { halign: 'right', cellWidth: 11 },
      2: { halign: 'right', fontStyle: 'bold' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right', fontStyle: 'bold' },
      8: { halign: 'right' },
    },
    head: [
      [
        'Date',
        'Bills',
        'Sales Total',
        'Cash Recd',
        'GPay Recd',
        'Credit',
        'Settled',
        'Collected',
        'Est. Profit',
      ],
    ],
    body:
      report.days.length > 0
        ? report.days.map((d) => [
            d.date,
            String(d.bill_count),
            formatPdfRs(d.total_sales),
            formatPdfRs(d.total_cash_received),
            formatPdfRs(d.total_gpay_received),
            d.credit_given > 0 ? formatPdfRs(d.credit_given) : '-',
            d.total_settled > 0 ? formatPdfRs(d.total_settled) : '-',
            formatPdfRs(d.total_collected),
            formatPdfRs(d.estimated_profit),
          ])
        : [['No sales or credit settlements recorded for this period.', '-', '-', '-', '-', '-', '-', '-', '-']],
    foot: [
      [
        'TOTAL',
        String(s.bill_count),
        formatPdfRs(s.total_sales),
        formatPdfRs(s.total_cash_received),
        formatPdfRs(s.total_gpay_received),
        formatPdfRs(s.credit_given),
        formatPdfRs(s.total_settled),
        formatPdfRs(s.total_collected),
        formatPdfRs(s.estimated_profit),
      ],
    ],
  });

  // 5. Optional Selected Day Itemized Bills & Settlements
  if (dayDetail && (dayDetail.sales.length > 0 || dayDetail.settlements.length > 0)) {
    const afterTableY =
      (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 40;
    let detailY = afterTableY + 8;
    if (detailY > pageHeight - 40) {
      doc.addPage();
      detailY = 18;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(28, 25, 23);
    doc.text(`4. Detailed Transactions for ${dayDetail.date}`, margin, detailY);

    if (dayDetail.sales.length > 0) {
      autoTable(doc, {
        startY: detailY + 3,
        margin: { left: margin, right: margin },
        theme: 'grid',
        styles: { fontSize: 7.5, cellPadding: 2, textColor: [28, 25, 23] },
        headStyles: { fillColor: [41, 37, 36], textColor: [255, 255, 255], fontStyle: 'bold' },
        columnStyles: {
          4: { halign: 'right' },
          5: { halign: 'right' },
          6: { halign: 'right' },
        },
        head: [['Invoice #', 'Customer', 'Items', 'Mode', 'Total', 'Paid', 'Credit']],
        body: dayDetail.sales.map((sale) => [
          sale.invoice_no,
          sale.customer_name || 'Walk-in',
          (sale.items || []).map((i) => `${i.product_name} (${i.qty} ${i.unit})`).join(', ') || '-',
          paymentMethodLabel(sale.payment_method),
          formatPdfRs(sale.total_amount),
          formatPdfRs(sale.paid_amount),
          sale.credit_amount > 0 ? formatPdfRs(sale.credit_amount) : '-',
        ]),
      });
    }

    if (dayDetail.settlements.length > 0) {
      const afterSalesY =
        (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ||
        detailY + 20;
      autoTable(doc, {
        startY: afterSalesY + 4,
        margin: { left: margin, right: margin },
        theme: 'grid',
        styles: { fontSize: 7.5, cellPadding: 2, textColor: [28, 25, 23] },
        headStyles: { fillColor: [6, 95, 70], textColor: [255, 255, 255], fontStyle: 'bold' },
        columnStyles: { 4: { halign: 'right', fontStyle: 'bold' } },
        head: [['Customer', 'Phone', 'Method', 'Time', 'Amount Settled']],
        body: dayDetail.settlements.map((p) => [
          p.customer_name,
          p.customer_phone,
          p.payment_method,
          formatDateTime(p.created_at),
          formatPdfRs(p.amount),
        ]),
      });
    }
  }

  // Page numbers & footer on every page
  drawPageFooters(doc, shopName, reportTitle);

  const defaultTag = report.range.all
    ? 'overall-all-time'
    : report.range.from === report.range.to
      ? `day-${report.range.from}`
      : `${report.range.from}-to-${report.range.to}`;
  const fileName = `sales-report-${fileNameTag || defaultTag}.pdf`;
  doc.save(fileName);
}

export function exportInvoicePdf({
  sale,
  settings,
}: {
  sale: Sale;
  settings: ShopSettings | null;
}): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const shopName = settings?.shop_name || 'Sri Murugan Agro Agencies';

  const { pageWidth, margin, contentWidth } = drawHeaderBanner({
    doc,
    settings,
    rightTitle: 'SALES INVOICE',
    rightLine1: `Invoice #: ${sale.invoice_no}`,
    rightLine2: `Date: ${formatDateTime(sale.created_at)}`,
    rightPill: `Mode: ${paymentMethodLabel(sale.payment_method)}`,
  });

  // 1. Two-column Customer & Payment Cards
  let y = 43;
  const colGap = 4;
  const cardW = (contentWidth - colGap) / 2;

  const billedLines = [
    sale.customer_name || 'Walk-in Cash Customer',
    sale.customer_phone ? `Phone: ${sale.customer_phone}` : '',
    sale.customer_farmer_id ? `Farmer ID: ${sale.customer_farmer_id}` : '',
    sale.customer_aadhaar_number ? `Aadhaar: ${formatAadhaar(sale.customer_aadhaar_number)}` : '',
    sale.customer_address ? sale.customer_address : '',
  ].filter(Boolean);

  const paymentLines = [
    `Payment Mode: ${paymentMethodLabel(sale.payment_method)}`,
    `Bill Total: ${formatPdfRs(sale.total_amount)}`,
    `Paid Now: ${formatPdfRs(sale.paid_amount)}`,
    sale.credit_amount > 0 ? `Added to Balance: ${formatPdfRs(sale.credit_amount)}` : 'Balance Added: Rs. 0',
    sale.customer_balance_due !== null && sale.customer_balance_due !== undefined
      ? `Customer Total Due: ${formatPdfRs(sale.customer_balance_due)}`
      : '',
  ].filter(Boolean);

  const cardH = Math.max(28, Math.max(billedLines.length, paymentLines.length) * 4.7 + 11);

  const cards = [
    {
      x: margin,
      title: 'BILLED TO (CUSTOMER / FARMER)',
      lines: billedLines,
      accent: [6, 95, 70] as [number, number, number],
    },
    {
      x: margin + cardW + colGap,
      title: 'PAYMENT & BALANCE SUMMARY',
      lines: paymentLines,
      accent: (sale.credit_amount > 0 ? [180, 83, 9] : [4, 120, 87]) as [number, number, number],
    },
  ];

  cards.forEach((card) => {
    doc.setFillColor(250, 250, 249);
    doc.setDrawColor(231, 229, 228);
    doc.roundedRect(card.x, y, cardW, cardH, 2, 2, 'FD');

    doc.setFillColor(...card.accent);
    doc.rect(card.x, y + 2, 1.4, cardH - 4, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(120, 113, 108);
    doc.text(card.title, card.x + 4, y + 5.5);

    card.lines.forEach((line, idx) => {
      doc.setFont('helvetica', idx === 0 ? 'bold' : 'normal');
      doc.setFontSize(idx === 0 ? 9.5 : 8);
      doc.setTextColor(28, 25, 23);
      doc.text(line, card.x + 4, y + 10.5 + idx * 4.5, { maxWidth: cardW - 7 });
    });
  });

  y += cardH + 8;

  // 2. Itemized Purchase Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(28, 25, 23);
  doc.text('1. Itemized Purchase Details', margin, y);

  autoTable(doc, {
    startY: y + 3,
    margin: { left: margin, right: margin },
    theme: 'striped',
    styles: { fontSize: 8.5, cellPadding: 2.6, textColor: [28, 25, 23] },
    headStyles: { fillColor: [6, 95, 70], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 249] },
    columnStyles: {
      0: { cellWidth: 10 },
      2: { halign: 'right', cellWidth: 26 },
      3: { halign: 'right', cellWidth: 30 },
      4: { halign: 'right', fontStyle: 'bold', cellWidth: 34 },
    },
    head: [['#', 'Item / Product', 'Qty', 'Rate', 'Line Total']],
    body: (sale.items || []).map((item, idx) => [
      String(idx + 1),
      item.sold_price !== item.fixed_price
        ? `${item.product_name}\n(Fixed rate: ${formatPdfRs(item.fixed_price)})`
        : item.product_name,
      `${item.qty} ${item.unit}`,
      formatPdfRs(item.sold_price),
      formatPdfRs(item.line_total),
    ]),
  });

  const afterItemsY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 30;
  y = afterItemsY + 7;

  // 3. Bill Totals Summary Table (right-aligned card/table)
  const summaryBody: string[][] = [
    ['Subtotal', formatPdfRs(sale.subtotal)],
    ...(sale.discount_amount > 0 ? [['Discount', `-${formatPdfRs(sale.discount_amount)}`]] : []),
    ['Bill Total', formatPdfRs(sale.total_amount)],
    ['Paid Now', formatPdfRs(sale.paid_amount)],
    ...(sale.credit_amount > 0 ? [['Added to Customer Balance', formatPdfRs(sale.credit_amount)]] : []),
  ];

  autoTable(doc, {
    startY: y,
    margin: { left: pageWidth - margin - 82, right: margin },
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.3, textColor: [28, 25, 23] },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [250, 250, 249] },
      1: { halign: 'right', fontStyle: 'bold' },
    },
    body: summaryBody,
  });

  const afterTotalsY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 28;

  if (sale.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(87, 83, 78);
    doc.text('Notes / Remarks:', margin, afterTotalsY + 7);
    doc.setFont('helvetica', 'normal');
    doc.text(sale.notes, margin, afterTotalsY + 11.5, { maxWidth: contentWidth });
  }

  drawPageFooters(doc, shopName, `Invoice ${sale.invoice_no}`);
  doc.save(`invoice-${sale.invoice_no}.pdf`);
}

export function exportBananaReceiptPdf({
  intake,
  settings,
}: {
  intake: BananaIntake;
  settings: ShopSettings | null;
}): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const shopName = settings?.shop_name || 'Sri Murugan Agro Agencies';

  const modeLabels: Record<string, string> = {
    BANA_CREDIT: 'Added to bana_credit',
    DEBT_OFFSET: 'Adjusted to Agro Item Debt',
    CASH: 'Cash Paid Now',
    GPAY: 'GPay Paid Now',
    PARTIAL_CASH: 'Partial Cash + Credit',
    PARTIAL_GPAY: 'Partial GPay + Credit',
  };

  const { pageWidth, margin, contentWidth } = drawHeaderBanner({
    doc,
    settings,
    rightTitle: 'BANANA WEIGHT RECEIPT',
    rightLine1: `Bill #: ${intake.receipt_no}`,
    rightLine2: `Bill Date: ${intake.bill_date || formatDateTime(intake.created_at)}`,
    rightPill: `Mode: ${modeLabels[intake.payment_method] || intake.payment_method}`,
  });

  let y = 43;
  const colGap = 4;
  const cardW = (contentWidth - colGap) / 2;

  const farmerLines = [
    intake.customer_name || 'Farmer',
    intake.customer_phone ? `Phone: ${intake.customer_phone}` : '',
    intake.customer_farmer_id ? `Farmer ID: ${intake.customer_farmer_id}` : '',
    intake.customer_aadhaar_number ? `Aadhaar: ${formatAadhaar(intake.customer_aadhaar_number)}` : '',
    intake.customer_address || '',
  ].filter(Boolean);

  const ledgerLines = [
    `Total Value: ${formatPdfRs(intake.total_amount)}`,
    `Paid Cash / GPay Now: ${formatPdfRs(intake.paid_now)}`,
    `Offset to Agro Item Debt: ${formatPdfRs(intake.offset_to_debt)}`,
    `Added to bana_credit: ${formatPdfRs(intake.credited_amount)}`,
    intake.customer_bana_credit !== undefined
      ? `Current bana_credit: ${formatPdfRs(intake.customer_bana_credit)} | Item Debt: ${formatPdfRs(intake.customer_balance_due || 0)}`
      : '',
  ].filter(Boolean);

  const cardH = Math.max(28, Math.max(farmerLines.length, ledgerLines.length) * 4.7 + 11);
  [
    {
      x: margin,
      title: 'FARMER / SUPPLIER',
      lines: farmerLines,
      accent: [6, 95, 70] as [number, number, number],
    },
    {
      x: margin + cardW + colGap,
      title: 'SETTLEMENT & BANA_CREDIT SUMMARY',
      lines: ledgerLines,
      accent: [4, 120, 87] as [number, number, number],
    },
  ].forEach((card) => {
    doc.setFillColor(250, 250, 249);
    doc.setDrawColor(231, 229, 228);
    doc.roundedRect(card.x, y, cardW, cardH, 2, 2, 'FD');
    doc.setFillColor(...card.accent);
    doc.rect(card.x, y + 2, 1.4, cardH - 4, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(120, 113, 108);
    doc.text(card.title, card.x + 4, y + 5.5);

    card.lines.forEach((line, idx) => {
      doc.setFont('helvetica', idx === 0 ? 'bold' : 'normal');
      doc.setFontSize(idx === 0 ? 9.5 : 8);
      doc.setTextColor(28, 25, 23);
      doc.text(line, card.x + 4, y + 10.5 + idx * 4.5, { maxWidth: cardW - 7 });
    });
  });

  y += cardH + 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(28, 25, 23);
  doc.text('1. Banana Weight & Rate Calculation', margin, y);

  const pdfItems =
    intake.items && intake.items.length > 0
      ? intake.items
      : [
          {
            id: 0,
            intake_id: intake.id,
            variety: intake.variety || 'Banana',
            bunches: intake.bunches || 0,
            gross_weight_kg: intake.gross_weight_kg || 0,
            deduction_kg: intake.deduction_kg || 0,
            net_weight_kg: intake.net_weight_kg,
            rate_per_kg: intake.rate_per_kg,
            line_total: intake.total_amount,
          },
        ];

  autoTable(doc, {
    startY: y + 3,
    margin: { left: margin, right: margin },
    theme: 'striped',
    styles: { fontSize: 8.5, cellPadding: 2.6, textColor: [28, 25, 23] },
    headStyles: { fillColor: [6, 95, 70], textColor: [255, 255, 255], fontStyle: 'bold' },
    footStyles: { fillColor: [236, 253, 245], textColor: [6, 95, 70], fontStyle: 'bold' },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' },
    },
    head: [['Variety', 'Bunches', 'Gross (kg)', 'Tare (kg)', 'Net Wt (kg)', 'Rate / kg', 'Total Value']],
    body: pdfItems.map((line) => [
      line.variety || 'Banana',
      String(line.bunches || 0),
      line.gross_weight_kg > 0 ? `${line.gross_weight_kg}` : '-',
      line.deduction_kg > 0 ? `${line.deduction_kg}` : '-',
      `${line.net_weight_kg} kg`,
      formatPdfRs(line.rate_per_kg),
      formatPdfRs(line.line_total),
    ]),
    foot:
      pdfItems.length > 1
        ? [
            [
              `TOTAL (${pdfItems.length} varieties)`,
              String(intake.bunches || 0),
              intake.gross_weight_kg > 0 ? `${intake.gross_weight_kg}` : '-',
              intake.deduction_kg > 0 ? `${intake.deduction_kg}` : '-',
              `${intake.net_weight_kg} kg`,
              '-',
              formatPdfRs(intake.total_amount),
            ],
          ]
        : undefined,
  });

  const afterItemsY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 24;
  y = afterItemsY + 7;

  autoTable(doc, {
    startY: y,
    margin: { left: pageWidth - margin - 86, right: margin },
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.3, textColor: [28, 25, 23] },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [250, 250, 249] },
      1: { halign: 'right', fontStyle: 'bold' },
    },
    body: [
      ['Total Banana Value', formatPdfRs(intake.total_amount)],
      ['Paid Now (Cash/GPay)', formatPdfRs(intake.paid_now)],
      ['Applied to Agro Item Debt', formatPdfRs(intake.offset_to_debt)],
      ['Added to Farmer bana_credit', formatPdfRs(intake.credited_amount)],
    ],
  });

  const afterTotalsY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 28;
  if (intake.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(87, 83, 78);
    doc.text('Notes:', margin, afterTotalsY + 7);
    doc.setFont('helvetica', 'normal');
    doc.text(intake.notes, margin, afterTotalsY + 11.5, { maxWidth: contentWidth });
  }

  drawPageFooters(doc, shopName, `Banana Receipt ${intake.receipt_no}`);
  doc.save(`banana-receipt-${intake.receipt_no}.pdf`);
}

export function exportBananaDailyReportPdf({
  report,
  settings,
  dayDetail,
  reportTitle = 'BANANA PROCUREMENT DAILY REPORT',
  fileNameTag,
}: {
  report: BananaDailyReportResponse;
  settings: ShopSettings | null;
  dayDetail?: BananaDayDetailResponse | null;
  reportTitle?: string;
  fileNameTag?: string;
}): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const shopName = settings?.shop_name || 'Sri Murugan Agro Agencies';
  const rangeLabel = report.range.all
    ? 'All Time (Overall)'
    : report.range.from === report.range.to
      ? `Single Day: ${report.range.from || ''}`
      : `${report.range.from || ''} to ${report.range.to || ''}`;

  const generatedStr = `Generated: ${new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })}`;

  const { pageHeight, margin, contentWidth } = drawHeaderBanner({
    doc,
    settings,
    rightTitle: reportTitle,
    rightLine1: `Period: ${rangeLabel}`,
    rightLine2: generatedStr,
  });

  let y = 43;
  doc.setTextColor(28, 25, 23);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('1. Banana Procurement Period Summary', margin, y);
  y += 4;

  const s = report.summary;
  const kpis = [
    {
      label: 'Total Weight Bought',
      value: `${s.total_net_kg} kg`,
      sub: `${s.bill_count} bills • ${s.total_bunches} bunches`,
      accent: [6, 95, 70] as [number, number, number],
    },
    {
      label: 'Total Banana Value',
      value: formatPdfRs(s.total_amount),
      sub: `${s.days_with_activity} active days`,
      accent: [4, 120, 87] as [number, number, number],
    },
    {
      label: 'Credited to bana_credit',
      value: formatPdfRs(s.credited_amount),
      sub: 'Added to farmer payable balance',
      accent: [180, 83, 9] as [number, number, number],
    },
    {
      label: 'Applied to Item Debt',
      value: formatPdfRs(s.offset_to_debt),
      sub: 'Auto-offset at intake billing',
      accent: [67, 56, 202] as [number, number, number],
    },
    {
      label: 'Paid at Intake (Cash/GPay)',
      value: formatPdfRs(s.paid_now),
      sub: 'Immediate settlement at scale',
      accent: [41, 37, 36] as [number, number, number],
    },
    {
      label: 'Subsequent Farmer Payouts',
      value: formatPdfRs(s.total_payout),
      sub: `Cash: ${formatPdfRs(s.cash_payout)} | GPay: ${formatPdfRs(s.gpay_payout)}`,
      accent: [3, 105, 161] as [number, number, number],
    },
  ];

  const gap = 3.5;
  const cardW = (contentWidth - gap * 2) / 3;
  const cardH = 18;
  kpis.forEach((kpi, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const x = margin + col * (cardW + gap);
    const cy = y + row * (cardH + gap);

    doc.setFillColor(250, 250, 249);
    doc.setDrawColor(231, 229, 228);
    doc.roundedRect(x, cy, cardW, cardH, 2, 2, 'FD');
    doc.setFillColor(...kpi.accent);
    doc.rect(x, cy + 2, 1.3, cardH - 4, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(120, 113, 108);
    doc.text(kpi.label.toUpperCase(), x + 3.5, cy + 5.2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(28, 25, 23);
    doc.text(kpi.value, x + 3.5, cy + 11.2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(87, 83, 78);
    doc.text(kpi.sub, x + 3.5, cy + 15.6, { maxWidth: cardW - 5.5 });
  });

  y += cardH * 2 + gap + 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(28, 25, 23);
  doc.text('2. Day-Wise Banana Intake & Payout Breakdown', margin, y);

  autoTable(doc, {
    startY: y + 3,
    margin: { left: margin, right: margin },
    theme: 'striped',
    styles: { fontSize: 7.7, cellPadding: 2.1, textColor: [28, 25, 23] },
    headStyles: { fillColor: [6, 95, 70], textColor: [255, 255, 255], fontStyle: 'bold' },
    footStyles: { fillColor: [236, 253, 245], textColor: [6, 95, 70], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 249] },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right', fontStyle: 'bold' },
      4: { halign: 'right', fontStyle: 'bold' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right' },
    },
    head: [['Date', 'Bills', 'Farmers', 'Net kg', 'Total Value', 'Paid Now', 'Debt Offset', '+ bana_credit', 'Payouts']],
    body:
      report.days.length > 0
        ? report.days.map((d) => [
            d.date,
            String(d.bill_count),
            String(d.farmer_count),
            `${d.total_net_kg}`,
            formatPdfRs(d.total_amount),
            formatPdfRs(d.paid_now),
            d.offset_to_debt > 0 ? formatPdfRs(d.offset_to_debt) : '-',
            d.credited_amount > 0 ? formatPdfRs(d.credited_amount) : '-',
            d.total_payout > 0 ? formatPdfRs(d.total_payout) : '-',
          ])
        : [['No banana bills or payouts recorded for this period.', '-', '-', '-', '-', '-', '-', '-', '-']],
    foot: [
      [
        'TOTAL',
        String(s.bill_count),
        '-',
        `${s.total_net_kg}`,
        formatPdfRs(s.total_amount),
        formatPdfRs(s.paid_now),
        formatPdfRs(s.offset_to_debt),
        formatPdfRs(s.credited_amount),
        formatPdfRs(s.total_payout),
      ],
    ],
  });

  if (dayDetail && (dayDetail.intakes.length > 0 || dayDetail.settlements.length > 0)) {
    const afterY =
      (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 40;
    let detailY = afterY + 8;
    if (detailY > pageHeight - 40) {
      doc.addPage();
      detailY = 18;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text(`3. Detailed Banana Bills & Payouts on ${dayDetail.date}`, margin, detailY);

    if (dayDetail.intakes.length > 0) {
      autoTable(doc, {
        startY: detailY + 3,
        margin: { left: margin, right: margin },
        theme: 'grid',
        styles: { fontSize: 7.5, cellPadding: 2, textColor: [28, 25, 23] },
        headStyles: { fillColor: [41, 37, 36], textColor: [255, 255, 255], fontStyle: 'bold' },
        columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right', fontStyle: 'bold' }, 6: { halign: 'right' } },
        head: [['Bill #', 'Farmer', 'Variety', 'Net kg', 'Rate/kg', 'Total', '+ bana_credit']],
        body: dayDetail.intakes.map((b) => [
          b.receipt_no,
          b.customer_name || 'Farmer',
          b.variety,
          `${b.net_weight_kg}`,
          formatPdfRs(b.rate_per_kg),
          formatPdfRs(b.total_amount),
          b.credited_amount > 0 ? formatPdfRs(b.credited_amount) : '-',
        ]),
      });
    }
  }

  drawPageFooters(doc, shopName, reportTitle);
  const defaultTag = report.range.all
    ? 'overall-all-time'
    : report.range.from === report.range.to
      ? `day-${report.range.from}`
      : `${report.range.from}-to-${report.range.to}`;
  doc.save(`banana-report-${fileNameTag || defaultTag}.pdf`);
}
