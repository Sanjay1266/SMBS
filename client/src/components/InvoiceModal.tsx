import { FileDown, Printer, X } from 'lucide-react';
import { formatAadhaar, formatCurrency, formatDateTime, paymentMethodLabel } from '../api';
import type { Sale, ShopSettings } from '../types';
import { exportInvoicePdf } from '../utils/reportPdf';

interface InvoiceModalProps {
  sale: Sale;
  settings: ShopSettings | null;
  onClose: () => void;
}

export function InvoiceModal({ sale, settings, onClose }: InvoiceModalProps) {
  const shopName = settings?.shop_name || 'Sri Murugan Agro Agencies';

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="glass-panel-elevated rounded-2xl shadow-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-[var(--border-subtle)]">
          <div>
            <h3 className="font-semibold text-[var(--text-primary)]">Sale Invoice</h3>
            <p className="text-xs text-[var(--text-muted)] font-mono">{sale.invoice_no}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => exportInvoicePdf({ sale, settings })}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[var(--border-accent)] bg-[var(--accent-soft)] text-[var(--accent-emerald)] hover:bg-[var(--accent-soft-hover)] text-sm font-semibold cursor-pointer transition-all"
            >
              <FileDown className="w-4 h-4" />
              Download PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[var(--accent-forest)] hover:brightness-110 text-white text-sm font-semibold cursor-pointer transition-all"
            >
              <Printer className="w-4 h-4" />
              Print Bill
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-[var(--bg-glass-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
              aria-label="Close invoice"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-6 bg-[var(--bg-deep)]/60">
          <div
            id="printable-invoice"
            className="border border-stone-200 rounded-xl overflow-hidden bg-white shadow-xs"
          >
            {/* Structured Emerald Header Banner matching PDF */}
            <div className="bg-emerald-800 text-white px-6 py-5 flex flex-wrap justify-between gap-4">
              <div>
                <h2 className="text-xl font-bold tracking-tight">{shopName}</h2>
                <p className="text-xs text-emerald-100 mt-0.5">
                  {settings?.tagline || 'Pesticides, Insecticides & Fertilizers'}
                </p>
                {(settings?.address || settings?.phone || settings?.gstin) && (
                  <p className="text-[11px] text-emerald-100/90 mt-2">
                    {[
                      settings?.address || '',
                      settings?.phone ? `Ph: ${settings.phone}` : '',
                      settings?.gstin ? `GSTIN: ${settings.gstin}` : '',
                    ]
                      .filter(Boolean)
                      .join('  |  ')}
                  </p>
                )}
              </div>
              <div className="text-right">
                <div className="text-xs uppercase tracking-widest text-emerald-100 font-bold">
                  Sales Invoice
                </div>
                <div className="font-mono font-bold text-sm mt-0.5">
                  Invoice #: {sale.invoice_no}
                </div>
                <div className="text-xs text-emerald-100 mt-0.5">
                  Date: {formatDateTime(sale.created_at)}
                </div>
                <div className="mt-2 inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white/15 text-white border border-white/25">
                  Mode: {paymentMethodLabel(sale.payment_method)}
                </div>
              </div>
            </div>

            <div className="p-6 space-y-5">
              {/* Two Structured Summary Cards matching PDF */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="rounded-lg border border-stone-200 bg-stone-50 p-3.5 border-l-4 border-l-emerald-800">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
                    Billed To (Customer / Farmer)
                  </div>
                  <div className="font-bold text-sm text-stone-900 mt-1">
                    {sale.customer_name || 'Walk-in Cash Customer'}
                  </div>
                  {sale.customer_phone && (
                    <div className="text-xs text-stone-700 mt-0.5">
                      Phone: {sale.customer_phone}
                    </div>
                  )}
                  {sale.customer_farmer_id && (
                    <div className="text-xs text-stone-700 mt-0.5">
                      Farmer ID: {sale.customer_farmer_id}
                    </div>
                  )}
                  {sale.customer_aadhaar_number && (
                    <div className="text-xs text-stone-600 mt-0.5">
                      Aadhaar: {formatAadhaar(sale.customer_aadhaar_number)}
                    </div>
                  )}
                  {sale.customer_address && (
                    <div className="text-xs text-stone-500 mt-0.5">{sale.customer_address}</div>
                  )}
                </div>

                <div
                  className={`rounded-lg border border-stone-200 bg-stone-50 p-3.5 border-l-4 ${
                    sale.credit_amount > 0 ? 'border-l-amber-600' : 'border-l-emerald-600'
                  }`}
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
                    Payment &amp; Balance Summary
                  </div>
                  <div className="text-sm font-bold text-stone-900 mt-1">
                    Payment Mode: {paymentMethodLabel(sale.payment_method)}
                  </div>
                  <div className="text-xs text-stone-700 mt-0.5">
                    Bill Total: <span className="font-semibold">{formatCurrency(sale.total_amount)}</span>
                  </div>
                  <div className="text-xs text-emerald-700 mt-0.5 font-medium">
                    Paid Now: {formatCurrency(sale.paid_amount)}
                  </div>
                  <div
                    className={`text-xs mt-0.5 font-medium ${
                      sale.credit_amount > 0 ? 'text-amber-700' : 'text-stone-600'
                    }`}
                  >
                    {sale.credit_amount > 0
                      ? `Added to Balance: ${formatCurrency(sale.credit_amount)}`
                      : 'Balance Added: ₹0'}
                  </div>
                  {sale.customer_balance_due !== null && sale.customer_balance_due !== undefined && (
                    <div className="text-xs mt-1 pt-1 border-t border-stone-200 flex justify-between">
                      <span className="text-stone-500">Customer Total Due:</span>
                      <span
                        className={`font-bold ${
                          sale.customer_balance_due > 0 ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {formatCurrency(sale.customer_balance_due)}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Section 1: Itemized Purchase Table matching PDF */}
              <div>
                <div className="text-xs font-bold text-stone-800 uppercase tracking-wide mb-2">
                  1. Itemized Purchase Details
                </div>
                <div className="border border-stone-200 rounded-lg overflow-hidden">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-emerald-800 text-white text-left text-xs uppercase">
                        <th className="py-2 px-3 w-10">#</th>
                        <th className="py-2 px-3">Item / Product</th>
                        <th className="py-2 px-3 text-right">Qty</th>
                        <th className="py-2 px-3 text-right">Rate</th>
                        <th className="py-2 px-3 text-right">Line Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {(sale.items || []).map((item, idx) => (
                        <tr key={item.id} className="even:bg-stone-50/80">
                          <td className="py-2 px-3 text-stone-500">{idx + 1}</td>
                          <td className="py-2 px-3">
                            <div className="font-medium text-stone-900">{item.product_name}</div>
                            {item.sold_price !== item.fixed_price && (
                              <div className="text-[11px] text-stone-500">
                                Fixed rate: {formatCurrency(item.fixed_price)}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right whitespace-nowrap">
                            {item.qty} {item.unit}
                          </td>
                          <td className="py-2 px-3 text-right whitespace-nowrap">
                            {formatCurrency(item.sold_price)}
                          </td>
                          <td className="py-2 px-3 text-right font-semibold whitespace-nowrap">
                            {formatCurrency(item.line_total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Right-aligned structured Totals Table matching PDF */}
              <div className="flex flex-wrap justify-between items-end gap-4">
                <div className="text-xs text-stone-500 max-w-sm">
                  {sale.notes && (
                    <div className="bg-stone-50 border border-stone-200 rounded-lg px-3 py-2">
                      <span className="font-semibold text-stone-700">Notes / Remarks: </span>
                      <span>{sale.notes}</span>
                    </div>
                  )}
                </div>

                <table className="w-64 text-xs border border-stone-200 rounded-lg overflow-hidden">
                  <tbody className="divide-y divide-stone-200">
                    <tr>
                      <td className="px-3 py-1.5 bg-stone-50 font-semibold text-stone-700">
                        Subtotal
                      </td>
                      <td className="px-3 py-1.5 text-right font-semibold text-stone-900">
                        {formatCurrency(sale.subtotal)}
                      </td>
                    </tr>
                    {sale.discount_amount > 0 && (
                      <tr>
                        <td className="px-3 py-1.5 bg-stone-50 font-semibold text-emerald-700">
                          Discount
                        </td>
                        <td className="px-3 py-1.5 text-right font-semibold text-emerald-700">
                          -{formatCurrency(sale.discount_amount)}
                        </td>
                      </tr>
                    )}
                    <tr className="bg-emerald-50/70">
                      <td className="px-3 py-2 font-bold text-stone-900 text-sm">Bill Total</td>
                      <td className="px-3 py-2 text-right font-bold text-stone-900 text-sm">
                        {formatCurrency(sale.total_amount)}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3 py-1.5 bg-stone-50 font-semibold text-stone-700">
                        Paid Now
                      </td>
                      <td className="px-3 py-1.5 text-right font-bold text-emerald-700">
                        {formatCurrency(sale.paid_amount)}
                      </td>
                    </tr>
                    {sale.credit_amount > 0 && (
                      <tr>
                        <td className="px-3 py-1.5 bg-amber-50 font-semibold text-amber-800">
                          Added to Customer Balance
                        </td>
                        <td className="px-3 py-1.5 text-right font-bold text-amber-800">
                          {formatCurrency(sale.credit_amount)}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="pt-3 border-t border-stone-200 flex justify-between text-[11px] text-stone-500">
                <span>{shopName} • Sales Invoice</span>
                <span>Thank you for your business!</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
