export type ProductCategory =
  | 'Pesticide'
  | 'Insecticide'
  | 'Fertilizer'
  | 'Herbicide'
  | 'Fungicide'
  | 'Seeds'
  | 'Other';

export type PaymentMethod = 'CASH' | 'GPAY' | 'CREDIT' | 'PARTIAL_CASH' | 'PARTIAL_GPAY';

export interface AdminUser {
  id: number;
  username: string;
  displayName: string;
}

export interface ShopSettings {
  id: number;
  shop_name: string;
  tagline: string;
  address: string;
  phone: string;
  gstin: string;
  updated_at: string;
}

export interface Product {
  id: number;
  name: string;
  category: ProductCategory;
  brand: string;
  sku: string;
  unit: string;
  pack_size: string;
  batch_no: string;
  expiry_date: string;
  cost_price: number;
  selling_price: number;
  stock_qty: number;
  low_stock_threshold: number;
  image_url: string;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface ProductSuggestion {
  id: number;
  name: string;
  category: ProductCategory;
  brand: string;
  sku: string;
  unit: string;
  pack_size: string;
  selling_price: number;
  stock_qty: number;
  low_stock_threshold: number;
  image_url: string;
}

export interface CustomerSuggestion {
  id: number;
  name: string;
  phone: string;
  aadhaar_number: string | null;
  farmer_id: string | null;
  address: string;
  balance_due: number;
  bana_credit: number;
}

export interface CustomerMatch extends CustomerSuggestion {
  match_reason: string;
}

export interface StockMovement {
  id: number;
  product_id: number;
  product_name?: string;
  category?: string;
  unit?: string;
  movement_type: 'IN' | 'OUT' | 'ADJUSTMENT';
  qty_change: number;
  qty_after: number;
  unit_cost: number;
  reference_type: string;
  reference_id: number | null;
  supplier_or_note: string;
  created_at: string;
}

export interface Customer {
  id: number;
  name: string;
  phone: string;
  aadhaar_number: string | null;
  farmer_id: string | null;
  address: string;
  notes: string;
  balance_due: number;
  bana_credit: number;
  total_purchased: number;
  total_paid: number;
  last_purchase_at: string | null;
  created_at: string;
  updated_at: string;
  last_sale_id?: number | null;
  last_invoice_no?: string | null;
  last_sale_total?: number | null;
  last_items_summary?: string | null;
}

export interface SaleItem {
  id: number;
  sale_id: number;
  product_id: number;
  product_name: string;
  unit: string;
  qty: number;
  fixed_price: number;
  sold_price: number;
  line_total: number;
}

export interface Sale {
  id: number;
  invoice_no: string;
  customer_id: number | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  customer_address?: string | null;
  customer_aadhaar_number?: string | null;
  customer_farmer_id?: string | null;
  customer_balance_due?: number | null;
  customer_bana_credit?: number | null;
  banana_offset_applied?: number;
  subtotal: number;
  discount_amount: number;
  total_amount: number;
  payment_method: PaymentMethod;
  cash_paid: number;
  gpay_paid: number;
  paid_amount: number;
  credit_amount: number;
  notes: string;
  created_at: string;
  items?: SaleItem[];
}

export interface CustomerPayment {
  id: number;
  customer_id: number;
  sale_id: number | null;
  amount: number;
  payment_method: 'CASH' | 'GPAY';
  is_full_settlement: number;
  note: string;
  created_at: string;
}

export interface DashboardData {
  today: {
    bill_count: number;
    total_sales: number;
    cash_collected: number;
    gpay_collected: number;
    credit_given: number;
    cash_settled: number;
    gpay_settled: number;
    total_settled: number;
  };
  overview: {
    active_products: number;
    inventory_cost_value: number;
    inventory_retail_value: number;
    low_stock_count: number;
    total_customers: number;
    customers_with_balance: number;
    total_outstanding_balance: number;
  };
  lowStockProducts: Product[];
  expiringSoon: Product[];
  topDebtors: Customer[];
  recentSales: Sale[];
}

export interface DailyReportRow {
  date: string;
  bill_count: number;
  items_qty: number;
  subtotal: number;
  discount_total: number;
  total_sales: number;
  cash_sales: number;
  gpay_sales: number;
  credit_given: number;
  settlement_count: number;
  cash_settled: number;
  gpay_settled: number;
  total_settled: number;
  total_cash_received: number;
  total_gpay_received: number;
  total_collected: number;
  estimated_profit: number;
}

export interface DailyReportSummary {
  days_with_activity: number;
  bill_count: number;
  total_sales: number;
  cash_sales: number;
  gpay_sales: number;
  credit_given: number;
  total_settled: number;
  total_cash_received: number;
  total_gpay_received: number;
  total_collected: number;
  estimated_profit: number;
}

export interface DailyReportResponse {
  range: { from: string | null; to: string | null; all: boolean };
  summary: DailyReportSummary;
  days: DailyReportRow[];
}

export interface DayDetailResponse {
  date: string;
  sales: Sale[];
  settlements: (CustomerPayment & { customer_name: string; customer_phone: string })[];
}

export type BananaPaymentMethod =
  | 'BANA_CREDIT'
  | 'DEBT_OFFSET'
  | 'CASH'
  | 'GPAY'
  | 'PARTIAL_CASH'
  | 'PARTIAL_GPAY';

export interface BananaIntakeItem {
  id: number;
  intake_id: number;
  variety: string;
  bunches: number;
  gross_weight_kg: number;
  deduction_kg: number;
  net_weight_kg: number;
  rate_per_kg: number;
  line_total: number;
}

export interface BananaIntake {
  id: number;
  receipt_no: string;
  bill_date: string;
  customer_id: number;
  customer_name?: string;
  customer_phone?: string;
  customer_farmer_id?: string | null;
  customer_aadhaar_number?: string | null;
  customer_address?: string;
  customer_balance_due?: number;
  customer_bana_credit?: number;
  variety: string;
  bunches: number;
  gross_weight_kg: number;
  deduction_kg: number;
  net_weight_kg: number;
  rate_per_kg: number;
  total_amount: number;
  payment_method: BananaPaymentMethod;
  paid_now: number;
  offset_to_debt: number;
  credited_amount: number;
  notes: string;
  created_at: string;
  items?: BananaIntakeItem[];
}

export interface BananaSettlement {
  id: number;
  customer_id: number;
  customer_name?: string;
  customer_phone?: string;
  customer_farmer_id?: string | null;
  settlement_type: 'DEBT_OFFSET' | 'CASH_PAYOUT' | 'GPAY_PAYOUT';
  amount: number;
  sale_id: number | null;
  note: string;
  created_at: string;
}

export interface BananaSummaryResponse {
  next_receipt_no?: string;
  today: {
    intake_count: number;
    total_net_kg: number;
    total_amount: number;
    paid_now: number;
    offset_to_debt: number;
    credited_amount: number;
  };
  overall: {
    intake_count: number;
    total_net_kg: number;
    total_amount: number;
    paid_now: number;
    offset_to_debt: number;
    credited_amount: number;
    total_debt_offset: number;
    total_cash_payout: number;
    total_gpay_payout: number;
    farmers_with_bana_credit: number;
    total_bana_credit: number;
    total_item_debt_due: number;
  };
  activeFarmers: Customer[];
}

export interface BananaFarmerSummaryRow extends Customer {
  banana_bill_count: number;
  banana_total_kg: number;
  banana_total_amount: number;
  last_banana_bill_date: string | null;
}

export interface BananaFarmersDirectoryResponse {
  farmers: BananaFarmerSummaryRow[];
  totals: {
    total_farmers: number;
    farmers_with_bills: number;
    total_banana_bills: number;
    total_banana_kg: number;
    total_bana_credit: number;
    total_item_debt_due: number;
  };
}

export interface BananaFarmerBillsResponse {
  farmer: Customer;
  bills: BananaIntake[];
  settlements: BananaSettlement[];
}

export interface BananaDailyReportRow {
  date: string;
  bill_count: number;
  farmer_count: number;
  total_bunches: number;
  total_net_kg: number;
  total_amount: number;
  paid_now: number;
  offset_to_debt: number;
  credited_amount: number;
  settlement_count: number;
  cash_payout: number;
  gpay_payout: number;
  total_payout: number;
}

export interface BananaDailyReportSummary {
  days_with_activity: number;
  bill_count: number;
  total_bunches: number;
  total_net_kg: number;
  total_amount: number;
  paid_now: number;
  offset_to_debt: number;
  credited_amount: number;
  cash_payout: number;
  gpay_payout: number;
  total_payout: number;
}

export interface BananaDailyReportResponse {
  range: { from: string | null; to: string | null; all: boolean };
  summary: BananaDailyReportSummary;
  days: BananaDailyReportRow[];
}

export interface BananaDayDetailResponse {
  date: string;
  intakes: BananaIntake[];
  settlements: BananaSettlement[];
}
