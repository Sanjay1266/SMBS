import { Printer, X } from 'lucide-react';
import { formatAadhaar, formatCurrency, formatDateTime, paymentMethodLabel } from '../api';
import type { Sale, ShopSettings } from '../types';

interface InvoiceModalProps {
  sale: Sale;
  settings: ShopSettings | null;
  onClose: () => void;
}

export function InvoiceModal({ sale, settings, onClose }: InvoiceModalProps) {
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-stone-200 bg-stone-50">
          <div>
            <h3 className="font-semibold text-stone-900">Sale Invoice</h3>
            <p className="text-xs text-stone-500">{sale.invoice_no}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Print Bill
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-stone-200 text-stone-600 cursor-pointer"
              aria-label="Close invoice"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-6">
          <div id="printable-invoice" className="border border-stone-200 rounded-xl p-6 bg-white">
            <div className="flex flex-wrap justify-between gap-4 pb-4 border-b border-stone-200">
              <div>
                <h2 className="text-xl font-bold text-emerald-900">
                  {settings?.shop_name || 'Sri Murugan Agro Agencies'}
                </h2>
                <p className="text-xs text-stone-600">
                  {settings?.tagline || 'Pesticides, Insecticides & Fertilizers'}
                </p>
                {settings?.address && <p className="text-xs text-stone-500 mt-1">{settings.address}</p>}
                {settings?.phone && <p className="text-xs text-stone-500">Ph: {settings.phone}</p>}
                {settings?.gstin && <p className="text-xs text-stone-500">GSTIN: {settings.gstin}</p>}
              </div>
              <div className="text-right">
                <div className="text-xs uppercase tracking-wider text-stone-400 font-semibold">
                  Invoice
                </div>
                <div className="font-mono font-bold text-stone-900">{sale.invoice_no}</div>
                <div className="text-xs text-stone-500 mt-1">{formatDateTime(sale.created_at)}</div>
                <div className="mt-2 inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                  {paymentMethodLabel(sale.payment_method)}
                </div>
              </div>
            </div>

            <div className="py-3 border-b border-stone-200 flex flex-wrap justify-between gap-4 text-sm">
              <div>
                <span className="text-stone-500 text-xs block">Billed To</span>
                <span className="font-semibold text-stone-900">
                  {sale.customer_name || 'Walk-in Cash Customer'}
                </span>
                {sale.customer_phone && (
                  <span className="text-stone-600 text-xs block">Phone: {sale.customer_phone}</span>
                )}
                {sale.customer_farmer_id && (
                  <span className="text-stone-600 text-xs block">
                    Farmer ID: {sale.customer_farmer_id}
                  </span>
                )}
                {sale.customer_aadhaar_number && (
                  <span className="text-stone-500 text-xs block">
                    Aadhaar: {formatAadhaar(sale.customer_aadhaar_number)}
                  </span>
                )}
                {sale.customer_address && (
                  <span className="text-stone-500 text-xs block">{sale.customer_address}</span>
                )}
              </div>
              {sale.customer_balance_due !== null && sale.customer_balance_due !== undefined && (
                <div className="text-right">
                  <span className="text-stone-500 text-xs block">Customer Total Balance Due</span>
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

            <table className="w-full text-sm mt-4">
              <thead>
                <tr className="border-b border-stone-200 text-left text-xs uppercase text-stone-500">
                  <th className="py-2">#</th>
                  <th className="py-2">Item</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Rate</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {(sale.items || []).map((item, idx) => (
                  <tr key={item.id}>
                    <td className="py-2 text-stone-400">{idx + 1}</td>
                    <td className="py-2">
                      <div className="font-medium text-stone-900">{item.product_name}</div>
                      {item.sold_price !== item.fixed_price && (
                        <div className="text-[11px] text-stone-400">
                          Fixed rate: {formatCurrency(item.fixed_price)}
                        </div>
                      )}
                    </td>
                    <td className="py-2 text-right">
                      {item.qty} {item.unit}
                    </td>
                    <td className="py-2 text-right">{formatCurrency(item.sold_price)}</td>
                    <td className="py-2 text-right font-semibold">{formatCurrency(item.line_total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-4 pt-4 border-t border-stone-200 flex flex-col items-end space-y-1 text-sm">
              <div className="flex justify-between w-56">
                <span className="text-stone-500">Subtotal:</span>
                <span>{formatCurrency(sale.subtotal)}</span>
              </div>
              {sale.discount_amount > 0 && (
                <div className="flex justify-between w-56 text-emerald-700">
                  <span>Discount:</span>
                  <span>-{formatCurrency(sale.discount_amount)}</span>
                </div>
              )}
              <div className="flex justify-between w-56 text-base font-bold text-stone-900 pt-1 border-t border-stone-200">
                <span>Bill Total:</span>
                <span>{formatCurrency(sale.total_amount)}</span>
              </div>
              <div className="flex justify-between w-56 text-xs text-stone-600">
                <span>Paid Now:</span>
                <span className="font-semibold text-emerald-700">{formatCurrency(sale.paid_amount)}</span>
              </div>
              {sale.credit_amount > 0 && (
                <div className="flex justify-between w-56 text-xs text-amber-700 font-semibold">
                  <span>Added to Balance:</span>
                  <span>{formatCurrency(sale.credit_amount)}</span>
                </div>
              )}
            </div>

            {sale.notes && (
              <div className="mt-4 pt-3 border-t border-stone-100 text-xs text-stone-500">
                Note: {sale.notes}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
