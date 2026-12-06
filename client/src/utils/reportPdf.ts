import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  DailyReportResponse,
  DayDetailResponse,
  ShopSettings,
} from '../types';
import { formatDateTime, paymentMethodLabel } from '../api';

function formatPdfRs(amount: number | null | undefined): string {
  const val = Number(amount || 0);
  const formatted = val.toLocaleString('en-IN', {
    minimumFractionDigits: val % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `Rs. ${formatted}`;
}

interface ExportPdfParams {
  report: DailyReportResponse;
  settings: ShopSettings | null;
  dayDetail?: DayDetailResponse | null;
}

export function exportDayWiseReportPdf({ report, settings, dayDetail }: ExportPdfParams): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  const shopName = settings?.shop_name || 'Sri Murugan Agro Agencies';
  const tagline = settings?.tagline || 'Pesticides, Insecticides & Fertilizers';
  const rangeLabel = report.range.all
    ? 'All Time'
    : `${report.range.from || ''} to ${report.range.to || ''}`;

  // 1. Header Banner
  doc.setFillColor(6, 95, 70); // Emerald-800
  doc.rect(0, 0, pageWidth, 34, 'F');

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

  // Right side header metadata
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('DAY-WISE SALES REPORT', pageWidth - margin, 13, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Period: ${rangeLabel}`, pageWidth - margin, 19.5, { align: 'right' });
  doc.text(
    `Generated: ${new Date().toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })}`,
    pageWidth - margin,
    25.5,
    { align: 'right' }
  );

  // 2. Executive Summary Cards (3 columns x 2 rows)
  let y = 42;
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
    body: report.days.map((d) => [
      d.date,
      String(d.bill_count),
      formatPdfRs(d.total_sales),
      formatPdfRs(d.total_cash_received),
      formatPdfRs(d.total_gpay_received),
      d.credit_given > 0 ? formatPdfRs(d.credit_given) : '-',
      d.total_settled > 0 ? formatPdfRs(d.total_settled) : '-',
      formatPdfRs(d.total_collected),
      formatPdfRs(d.estimated_profit),
    ]),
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
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(231, 229, 228);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(120, 113, 108);
    doc.text(`${shopName} • Day-Wise Sales & Collection Report`, margin, pageHeight - 7);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 7, { align: 'right' });
  }

  const fileName = `sales-report-${report.range.all ? 'all-time' : `${report.range.from}-to-${report.range.to}`}.pdf`;
  doc.save(fileName);
}
