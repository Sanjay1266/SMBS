import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Banknote,
  CalendarDays,
  CheckCircle2,
  Edit3,
  FileDown,
  Plus,
  Printer,
  Scale,
  Search,
  Smartphone,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  apiFetch,
  formatAadhaar,
  formatCurrency,
  formatDateTime,
  validatePhoneNumber,
} from '../api';
import { useRealtimeRefresh, type RealtimeChangeEvent } from '../hooks/useRealtimeSync';
import type {
  BananaIntake,
  BananaPaymentMethod,
  BananaSettlement,
  BananaSummaryResponse,
  Customer,
  CustomerMatch,
  CustomerSuggestion,
  ShopSettings,
} from '../types';
import { exportBananaReceiptPdf } from '../utils/reportPdf';
import { BananaBillsSearchTab } from './BananaBillsSearchTab';
import { BananaFarmersTab } from './BananaFarmersTab';
import { BananaReportsTab } from './BananaReportsTab';
import { SearchSuggestInput } from './SearchSuggestInput';

function todayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface BananaBillingViewProps {
  settings: ShopSettings | null;
  realtimeEvent: RealtimeChangeEvent | null;
}

const VARIETIES = ['Banana', 'Poovan', 'Robusta (G9)', 'Rasthali', 'Karpooravalli', 'Nendran', 'Red Banana'];

interface VarietyLineInput {
  key: string;
  variety: string;
  bunches: string;
  grossWeight: string;
  deductionWeight: string;
  directNetWeight: string;
  ratePerKg: string;
}

function makeEmptyVarietyLine(defaultVariety = 'Banana'): VarietyLineInput {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    variety: defaultVariety,
    bunches: '',
    grossWeight: '',
    deductionWeight: '',
    directNetWeight: '',
    ratePerKg: '',
  };
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function computeLineStats(line: VarietyLineInput) {
  const grossNum = Number(line.grossWeight || 0);
  const tareNum = Number(line.deductionWeight || 0);
  const usingGross = line.grossWeight.trim() !== '' && grossNum > 0;
  const netKg = usingGross
    ? Math.max(0, round2(grossNum - (Number.isFinite(tareNum) ? tareNum : 0)))
    : Math.max(0, round2(Number(line.directNetWeight || 0) || 0));
  const rateNum = Number(line.ratePerKg || 0);
  const lineTotal = netKg > 0 && Number.isFinite(rateNum) && rateNum > 0 ? round2(netKg * rateNum) : 0;
  return { usingGross, grossNum, tareNum, netKg, rateNum, lineTotal };
}

export function BananaBillingView({ settings, realtimeEvent }: BananaBillingViewProps) {
  const [summary, setSummary] = useState<BananaSummaryResponse | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [intakes, setIntakes] = useState<BananaIntake[]>([]);
  const [settlements, setSettlements] = useState<BananaSettlement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Module sub-tabs
  const [moduleTab, setModuleTab] = useState<'billing' | 'search' | 'farmers' | 'reports'>('billing');

  // Farmer selection & intake weight form (supports multi-variety & editing)
  const [editingIntake, setEditingIntake] = useState<BananaIntake | null>(null);
  const [selectedFarmerId, setSelectedFarmerId] = useState<number | ''>('');
  const [farmerSearch, setFarmerSearch] = useState('');
  const [billDate, setBillDate] = useState(todayIsoLocal);
  const [receiptNo, setReceiptNo] = useState('');
  const [varietyLines, setVarietyLines] = useState<VarietyLineInput[]>(() => [
    makeEmptyVarietyLine('Banana'),
  ]);
  const [paymentMethod, setPaymentMethod] = useState<BananaPaymentMethod>('BANA_CREDIT');
  const [partialPaid, setPartialPaid] = useState('');
  const [applyToDebtAlso, setApplyToDebtAlso] = useState(true);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Quick Add Farmer Modal (same shared customers table)
  const [showNewFarmer, setShowNewFarmer] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newAadhaar, setNewAadhaar] = useState('');
  const [newFarmerId, setNewFarmerId] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newMatches, setNewMatches] = useState<CustomerMatch[]>([]);
  const [newError, setNewError] = useState('');
  const [creatingFarmer, setCreatingFarmer] = useState(false);

  // Right panel tabs inside Weight Billing
  const [rightTab, setRightTab] = useState<'receipts' | 'settlements'>('receipts');
  const [busyAction, setBusyAction] = useState(false);

  // Banana Receipt preview / print / PDF modal
  const [receiptModal, setReceiptModal] = useState<BananaIntake | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [sumRes, custRes, intRes, setRes] = await Promise.all([
        apiFetch<BananaSummaryResponse>('/api/banana/summary'),
        apiFetch<{ customers: Customer[] }>('/api/customers'),
        apiFetch<{ intakes: BananaIntake[] }>('/api/banana/intakes?limit=80'),
        apiFetch<{ settlements: BananaSettlement[] }>('/api/banana/settlements?limit=80'),
      ]);
      setSummary(sumRes);
      setCustomers(custRes.customers);
      setIntakes(intRes.intakes);
      setSettlements(setRes.settlements);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load banana billing data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useRealtimeRefresh(
    realtimeEvent,
    ['customers', 'banana_intakes', 'banana_settlements', 'sales'],
    loadAll
  );

  // Live duplicate check in Add Farmer modal
  useEffect(() => {
    if (!showNewFarmer) {
      setNewMatches([]);
      return;
    }
    const phoneDigits = newPhone.replace(/\D/g, '');
    const aadhaarDigits = newAadhaar.replace(/\D/g, '');
    const fId = newFarmerId.trim();
    const trimmedName = newName.trim();
    if (
      phoneDigits.length < 3 &&
      aadhaarDigits.length < 4 &&
      fId.length < 2 &&
      trimmedName.length < 2
    ) {
      setNewMatches([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams();
        if (phoneDigits.length >= 3) params.set('phone', phoneDigits);
        if (aadhaarDigits.length >= 4) params.set('aadhaar', aadhaarDigits);
        if (fId.length >= 2) params.set('farmer_id', fId);
        if (trimmedName.length >= 2) params.set('name', trimmedName);
        const res = await apiFetch<{ matches: CustomerMatch[] }>(
          `/api/customers/match?${params.toString()}`
        );
        setNewMatches(res.matches);
      } catch {
        setNewMatches([]);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [showNewFarmer, newPhone, newAadhaar, newFarmerId, newName]);

  const selectedFarmer = useMemo(
    () => customers.find((c) => c.id === Number(selectedFarmerId)) || null,
    [customers, selectedFarmerId]
  );

  const newPhoneCheck = useMemo(() => validatePhoneNumber(newPhone), [newPhone]);

  const lineStats = useMemo(() => varietyLines.map(computeLineStats), [varietyLines]);
  const computedNetKg = useMemo(
    () => round2(lineStats.reduce((sum, s) => sum + s.netKg, 0)),
    [lineStats]
  );
  const totalValue = useMemo(
    () => round2(lineStats.reduce((sum, s) => sum + s.lineTotal, 0)),
    [lineStats]
  );

  const isEditingSameFarmer =
    Boolean(editingIntake && selectedFarmer && editingIntake.customer_id === selectedFarmer.id);
  const effectiveFarmerDebt = selectedFarmer
    ? round2(
        selectedFarmer.balance_due + (isEditingSameFarmer ? editingIntake?.offset_to_debt || 0 : 0)
      )
    : 0;
  const effectiveFarmerBanaCreditBase = selectedFarmer
    ? round2(
        selectedFarmer.bana_credit - (isEditingSameFarmer ? editingIntake?.credited_amount || 0 : 0)
      )
    : 0;

  let paidNowPreview = 0;
  if (paymentMethod === 'CASH' || paymentMethod === 'GPAY') {
    paidNowPreview = totalValue;
  } else if (paymentMethod === 'PARTIAL_CASH' || paymentMethod === 'PARTIAL_GPAY') {
    paidNowPreview = Math.min(totalValue, Math.max(0, round2(Number(partialPaid) || 0)));
  }

  const unpaidRemainder = Math.max(0, round2(totalValue - paidNowPreview));
  const shouldOffsetDebt =
    (paymentMethod === 'DEBT_OFFSET' || applyToDebtAlso) && effectiveFarmerDebt > 0;
  const offsetPreview = shouldOffsetDebt ? Math.min(effectiveFarmerDebt, unpaidRemainder) : 0;
  const addedToBanaCredit = Math.max(0, round2(unpaidRemainder - offsetPreview));

  const formValidationError = useMemo(() => {
    if (!selectedFarmer) return 'Select or add a farmer from the database.';
    if (varietyLines.length === 0) return 'Add at least one banana variety line.';
    for (let idx = 0; idx < varietyLines.length; idx += 1) {
      const line = varietyLines[idx];
      const st = lineStats[idx];
      const label = varietyLines.length > 1 ? `Line ${idx + 1} (${line.variety || 'Banana'})` : `${line.variety || 'Banana'}`;
      if (!line.variety.trim()) {
        return `${label}: Enter variety name.`;
      }
      if (line.grossWeight.trim() !== '' && (!Number.isFinite(st.grossNum) || st.grossNum < 0)) {
        return `${label}: Gross weight cannot be negative.`;
      }
      if (line.deductionWeight.trim() !== '' && (!Number.isFinite(st.tareNum) || st.tareNum < 0)) {
        return `${label}: Tare / stalk deduction cannot be negative.`;
      }
      if (st.netKg <= 0) {
        return `${label}: Net weight (kg) must be greater than zero.`;
      }
      if (!Number.isFinite(st.rateNum) || st.rateNum <= 0) {
        return `${label}: Rate per kg must be greater than ₹0.`;
      }
    }
    if (paymentMethod === 'DEBT_OFFSET' && effectiveFarmerDebt <= 0) {
      return `${selectedFarmer.name} has ₹0 pending item debt to offset.`;
    }
    if (paymentMethod === 'PARTIAL_CASH' || paymentMethod === 'PARTIAL_GPAY') {
      const p = Number(partialPaid || 0);
      if (!Number.isFinite(p) || p <= 0 || p >= totalValue) {
        return `Partial payout must be more than ₹0 and less than ${formatCurrency(totalValue)}.`;
      }
    }
    return '';
  }, [
    selectedFarmer,
    varietyLines,
    lineStats,
    paymentMethod,
    effectiveFarmerDebt,
    partialPaid,
    totalValue,
  ]);

  const fetchFarmerSuggestions = useCallback(async (query: string) => {
    const params = new URLSearchParams({ q: query.trim(), limit: '8' });
    const res = await apiFetch<{ suggestions: CustomerSuggestion[] }>(
      `/api/customers/suggest?${params.toString()}`
    );
    return res.suggestions;
  }, []);

  async function handleCreateFarmer(e: FormEvent) {
    e.preventDefault();
    setNewError('');
    if (!newPhoneCheck.valid) {
      setNewError(newPhoneCheck.error);
      return;
    }
    const aadhaarDigits = newAadhaar.replace(/\D/g, '');
    if (aadhaarDigits && aadhaarDigits.length !== 12) {
      setNewError('Aadhaar card number must be exactly 12 digits.');
      return;
    }

    setCreatingFarmer(true);
    try {
      const res = await apiFetch<{ customer: Customer }>('/api/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          phone: newPhoneCheck.normalized,
          aadhaar_number: aadhaarDigits || null,
          farmer_id: newFarmerId.trim() || null,
          address: newAddress,
          notes: newNotes,
        }),
      });
      setCustomers((prev) => [res.customer, ...prev]);
      setSelectedFarmerId(res.customer.id);
      setFarmerSearch(res.customer.name);
      setShowNewFarmer(false);
      setNewName('');
      setNewPhone('');
      setNewAadhaar('');
      setNewFarmerId('');
      setNewAddress('');
      setNewNotes('');
      setSuccessMsg(`Farmer ${res.customer.name} added to shared database.`);
    } catch (err) {
      setNewError(err instanceof Error ? err.message : 'Failed to create farmer');
    } finally {
      setCreatingFarmer(false);
    }
  }

  function resetIntakeForm() {
    setEditingIntake(null);
    setReceiptNo('');
    setBillDate(todayIsoLocal());
    setVarietyLines([makeEmptyVarietyLine('Banana')]);
    setPaymentMethod('BANA_CREDIT');
    setPartialPaid('');
    setApplyToDebtAlso(true);
    setNotes('');
  }

  function startEditingBill(intake: BananaIntake) {
    setError('');
    setSuccessMsg('');
    setReceiptModal(null);
    setEditingIntake(intake);
    setSelectedFarmerId(intake.customer_id);
    setFarmerSearch(intake.customer_name || '');
    setBillDate(intake.bill_date || todayIsoLocal());
    setReceiptNo(intake.receipt_no);

    const sourceItems =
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

    setVarietyLines(
      sourceItems.map((it, idx) => ({
        key: `${intake.id}-${idx}-${Date.now()}`,
        variety: it.variety || 'Banana',
        bunches: it.bunches > 0 ? String(it.bunches) : '',
        grossWeight: it.gross_weight_kg > 0 ? String(it.gross_weight_kg) : '',
        deductionWeight: it.deduction_kg > 0 ? String(it.deduction_kg) : '',
        directNetWeight: it.gross_weight_kg > 0 ? '' : String(it.net_weight_kg),
        ratePerKg: String(it.rate_per_kg),
      }))
    );

    setPaymentMethod(intake.payment_method);
    setPartialPaid(intake.paid_now > 0 ? String(intake.paid_now) : '');
    setApplyToDebtAlso(intake.offset_to_debt > 0 || intake.payment_method === 'DEBT_OFFSET');
    setNotes(intake.notes || '');
    setModuleTab('billing');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function updateVarietyLine(key: string, patch: Partial<VarietyLineInput>) {
    setVarietyLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function addVarietyLine() {
    const used = new Set(varietyLines.map((l) => l.variety));
    const nextVariety = VARIETIES.find((v) => !used.has(v)) || 'Poovan';
    setVarietyLines((prev) => [...prev, makeEmptyVarietyLine(nextVariety)]);
  }

  function removeVarietyLine(key: string) {
    setVarietyLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  }

  async function handleSaveIntake(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (formValidationError || !selectedFarmer) {
      setError(formValidationError || 'Select a farmer first.');
      return;
    }

    const itemsPayload = varietyLines.map((line, idx) => {
      const st = lineStats[idx];
      return {
        variety: line.variety.trim() || 'Banana',
        bunches: line.bunches ? Number(line.bunches) : 0,
        gross_weight_kg: st.usingGross ? st.grossNum : 0,
        deduction_kg: st.usingGross ? (Number.isFinite(st.tareNum) ? st.tareNum : 0) : 0,
        net_weight_kg: st.netKg,
        rate_per_kg: round2(st.rateNum),
      };
    });

    setSubmitting(true);
    try {
      const isEdit = Boolean(editingIntake);
      const endpoint = isEdit
        ? `/api/banana/intakes/${editingIntake!.id}`
        : '/api/banana/intakes';
      const res = await apiFetch<{ intake: BananaIntake; customer: Customer }>(endpoint, {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify({
          customer_id: selectedFarmer.id,
          bill_date: billDate,
          receipt_no: receiptNo.trim() || undefined,
          items: itemsPayload,
          expected_total: totalValue,
          payment_method: paymentMethod,
          paid_now:
            paymentMethod === 'PARTIAL_CASH' || paymentMethod === 'PARTIAL_GPAY'
              ? paidNowPreview
              : undefined,
          apply_to_debt: paymentMethod === 'DEBT_OFFSET' || applyToDebtAlso,
          notes,
        }),
      });

      setReceiptModal(res.intake);
      resetIntakeForm();
      setSuccessMsg(
        `${isEdit ? 'Updated' : 'Saved'} ${res.intake.receipt_no} (${
          res.intake.items?.length || 1
        } ${res.intake.items && res.intake.items.length > 1 ? 'varieties' : 'variety'}, ${
          res.intake.net_weight_kg
        } kg = ${formatCurrency(res.intake.total_amount)}). ${
          res.intake.offset_to_debt > 0
            ? `Offset ${formatCurrency(res.intake.offset_to_debt)} item debt. `
            : ''
        }${
          res.intake.credited_amount > 0
            ? `Added ${formatCurrency(res.intake.credited_amount)} to bana_credit.`
            : ''
        }`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save banana billing entry');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConvertBanaCreditToDebt(
    farmer: Customer,
    _useCustomAmount = false,
    explicitAmount?: number
  ) {
    setError('');
    setSuccessMsg('');
    setBusyAction(true);
    try {
      const maxConvert = Math.min(farmer.bana_credit, farmer.balance_due);
      const requestedAmt = explicitAmount !== undefined ? explicitAmount : maxConvert;
      const res = await apiFetch<{ customer: Customer; settlement: BananaSettlement }>(
        `/api/banana/farmers/${farmer.id}/apply-credit-to-debt`,
        {
          method: 'POST',
          body: JSON.stringify({
            amount: requestedAmt,
          }),
        }
      );
      setSuccessMsg(
        `Converted ${formatCurrency(res.settlement.amount)} from ${farmer.name}'s bana_credit to settle item debt. Remaining bana_credit: ${formatCurrency(res.customer.bana_credit)} | Item Debt: ${formatCurrency(res.customer.balance_due)}.`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to convert bana_credit to item debt');
    } finally {
      setBusyAction(false);
    }
  }

  async function handlePayoutBanaCredit(farmer: Customer, method: 'CASH' | 'GPAY') {
    setError('');
    setSuccessMsg('');
    setBusyAction(true);
    try {
      const res = await apiFetch<{ customer: Customer; settlement: BananaSettlement }>(
        `/api/banana/farmers/${farmer.id}/payout`,
        {
          method: 'POST',
          body: JSON.stringify({
            payment_method: method,
            settle_full: true,
          }),
        }
      );
      setSuccessMsg(
        `Paid ${formatCurrency(res.settlement.amount)} (${method}) to ${farmer.name}. Remaining bana_credit: ${formatCurrency(res.customer.bana_credit)}.`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record payout');
    } finally {
      setBusyAction(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-stone-900">
          Banana Weight Billing &amp; <span className="font-mono text-emerald-800">bana_credit</span>
        </h1>
        <p className="text-sm text-stone-500">
          Separate procurement workspace: weigh bananas from farmers, credit their{' '}
          <code className="px-1 py-0.5 rounded bg-stone-200 text-xs">bana_credit</code>, search bills, and convert credit to agro debt.
        </p>
      </div>

      {/* KPI Cards */}
      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs">
            <div className="text-xs font-semibold uppercase text-stone-500 flex justify-between">
              <span>Today&apos;s Banana Intake</span>
              <Scale className="w-4 h-4 text-emerald-700" />
            </div>
            <div className="text-2xl font-bold text-stone-900 mt-1.5">
              {summary.today.total_net_kg} kg
            </div>
            <div className="text-xs text-stone-500 mt-0.5">
              {summary.today.intake_count} receipts • Value {formatCurrency(summary.today.total_amount)}
            </div>
          </div>

          <div className="bg-emerald-50/70 rounded-2xl border border-emerald-200 p-4 shadow-xs">
            <div className="text-xs font-semibold uppercase text-emerald-900 flex justify-between">
              <span>Total bana_credit Payable</span>
              <Wallet className="w-4 h-4 text-emerald-700" />
            </div>
            <div className="text-2xl font-bold text-emerald-800 mt-1.5">
              {formatCurrency(summary.overall.total_bana_credit)}
            </div>
            <div className="text-xs text-emerald-700 mt-0.5">
              Owed to {summary.overall.farmers_with_bana_credit} farmers for bananas supplied
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs">
            <div className="text-xs font-semibold uppercase text-stone-500 flex justify-between">
              <span>Converted to Item Debt</span>
              <ArrowRightLeft className="w-4 h-4 text-indigo-600" />
            </div>
            <div className="text-2xl font-bold text-indigo-700 mt-1.5">
              {formatCurrency(summary.overall.total_debt_offset)}
            </div>
            <div className="text-xs text-stone-500 mt-0.5">
              Item debt still due across shop: {formatCurrency(summary.overall.total_item_debt_due)}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs">
            <div className="text-xs font-semibold uppercase text-stone-500 flex justify-between">
              <span>Total Weight Bought (All)</span>
              <Banknote className="w-4 h-4 text-stone-600" />
            </div>
            <div className="text-2xl font-bold text-stone-900 mt-1.5">
              {summary.overall.total_net_kg} kg
            </div>
            <div className="text-xs text-stone-500 mt-0.5">
              Total paid out: {formatCurrency(summary.overall.total_cash_payout + summary.overall.total_gpay_payout + summary.overall.paid_now)}
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-xl text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Separate Procurement Sub-Tabs */}
      <div className="bg-white rounded-2xl border border-stone-200 p-2 flex flex-wrap gap-2 shadow-xs">
        <button
          type="button"
          onClick={() => setModuleTab('billing')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer transition ${
            moduleTab === 'billing'
              ? 'bg-amber-600 text-white shadow-xs'
              : 'text-stone-700 hover:bg-stone-100'
          }`}
        >
          <Scale className="w-4 h-4" />
          Weight Billing
        </button>
        <button
          type="button"
          onClick={() => setModuleTab('search')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer transition ${
            moduleTab === 'search'
              ? 'bg-emerald-700 text-white shadow-xs'
              : 'text-stone-700 hover:bg-stone-100'
          }`}
        >
          <Search className="w-4 h-4" />
          Search Bills ({intakes.length})
        </button>
        <button
          type="button"
          onClick={() => setModuleTab('farmers')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer transition ${
            moduleTab === 'farmers'
              ? 'bg-emerald-700 text-white shadow-xs'
              : 'text-stone-700 hover:bg-stone-100'
          }`}
        >
          <Users className="w-4 h-4" />
          Farmers &amp; Their Bills ({customers.length})
        </button>
        <button
          type="button"
          onClick={() => setModuleTab('reports')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer transition ${
            moduleTab === 'reports'
              ? 'bg-emerald-700 text-white shadow-xs'
              : 'text-stone-700 hover:bg-stone-100'
          }`}
        >
          <CalendarDays className="w-4 h-4" />
          Daily Reports
        </button>
      </div>

      {moduleTab === 'search' && (
        <BananaBillsSearchTab
          settings={settings}
          realtimeEvent={realtimeEvent}
          onEditBill={startEditingBill}
        />
      )}

      {moduleTab === 'farmers' && (
        <BananaFarmersTab
          realtimeEvent={realtimeEvent}
          onSelectReceipt={(intake) => setReceiptModal(intake)}
          onEditBill={startEditingBill}
          onFarmerAddedOrUpdated={() => loadAll()}
          onConvertCreditToDebt={(farmer, amount) =>
            handleConvertBanaCreditToDebt(farmer, amount !== undefined, amount)
          }
          onPayoutCredit={(farmer, method) => handlePayoutBanaCredit(farmer, method)}
          busyAction={busyAction}
        />
      )}

      {moduleTab === 'reports' && (
        <BananaReportsTab
          settings={settings}
          realtimeEvent={realtimeEvent}
          onSelectReceipt={(intake) => setReceiptModal(intake)}
        />
      )}

      {moduleTab === 'billing' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: New / Edit Banana Weight Billing Entry */}
        <form
          onSubmit={handleSaveIntake}
          className={`xl:col-span-5 bg-white rounded-2xl border p-5 space-y-4 shadow-xs ${
            editingIntake ? 'border-amber-400 ring-2 ring-amber-200' : 'border-stone-200'
          }`}
        >
          {editingIntake && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-950">
              <div>
                <span className="font-bold">Editing Bill: </span>
                <span className="font-mono font-bold">{editingIntake.receipt_no}</span>
              </div>
              <button
                type="button"
                onClick={resetIntakeForm}
                className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 font-semibold hover:bg-amber-100 cursor-pointer"
              >
                Cancel Edit
              </button>
            </div>
          )}

          <div className="flex items-center justify-between border-b border-stone-200 pb-3">
            <div className="flex items-center gap-2 font-bold text-stone-900">
              <Scale className="w-4 h-4 text-emerald-700" />
              {editingIntake ? 'Edit Banana Weight Bill' : 'New Banana Weight Billing'}
            </div>
            <button
              type="button"
              onClick={() => {
                setNewError('');
                setShowNewFarmer(true);
              }}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              + Farmer
            </button>
          </div>

          {/* Bill Date & Bill Number */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Bill Date *
              </label>
              <input
                type="date"
                required
                value={billDate}
                onChange={(e) => setBillDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-stone-300 bg-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Bill Number (opt. / auto)
              </label>
              <input
                type="text"
                value={receiptNo}
                onChange={(e) => setReceiptNo(e.target.value.toUpperCase())}
                placeholder={summary?.next_receipt_no || 'Auto (e.g. BAN-...)'}
                className="w-full px-3 py-2 rounded-xl border border-stone-300 bg-white text-sm font-mono uppercase"
              />
            </div>
          </div>

          {/* Shared Farmer Selection */}
          <div className="space-y-2 bg-stone-50 p-3 rounded-xl border border-stone-200">
            <label className="block text-xs font-semibold uppercase tracking-wide text-stone-600">
              Select Farmer (Shared Database) *
            </label>
            <SearchSuggestInput<CustomerSuggestion>
              value={farmerSearch}
              onChange={setFarmerSearch}
              fetchSuggestions={fetchFarmerSuggestions}
              onSelect={(item) => {
                setSelectedFarmerId(item.id);
                setFarmerSearch(item.name);
              }}
              getKey={(item) => item.id}
              placeholder="Search farmer name, phone, Farmer ID, or Aadhaar..."
              emptyText="No farmer found — click + Farmer to add."
              renderItem={(item) => (
                <div className="px-3 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-stone-900 truncate">{item.name}</div>
                    <div className="text-[11px] text-stone-500 truncate">
                      {item.phone}
                      {item.farmer_id ? ` • ID: ${item.farmer_id}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0 text-[10px] font-semibold space-y-0.5">
                    <div className="text-emerald-700">
                      bana_credit: {formatCurrency(item.bana_credit)}
                    </div>
                    {item.balance_due > 0 && (
                      <div className="text-amber-700">Debt: {formatCurrency(item.balance_due)}</div>
                    )}
                  </div>
                </div>
              )}
            />
            <select
              value={selectedFarmerId}
              onChange={(e) => {
                const id = e.target.value ? Number(e.target.value) : '';
                setSelectedFarmerId(id);
                const found = customers.find((c) => c.id === Number(id));
                if (found) setFarmerSearch(found.name);
              }}
              className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              <option value="">-- Choose Farmer / Customer --</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — {c.phone}
                  {c.farmer_id ? ` [${c.farmer_id}]` : ''}
                  {c.bana_credit > 0 ? ` • BananaCr: ${formatCurrency(c.bana_credit)}` : ''}
                  {c.balance_due > 0 ? ` • Debt: ${formatCurrency(c.balance_due)}` : ''}
                </option>
              ))}
            </select>

            {selectedFarmer && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1.5">
                  <div className="text-[10px] uppercase font-semibold text-emerald-800">
                    Current bana_credit
                  </div>
                  <div className="text-sm font-bold text-emerald-900">
                    {formatCurrency(selectedFarmer.bana_credit)}
                  </div>
                </div>
                <div
                  className={`rounded-lg border px-2.5 py-1.5 ${
                    selectedFarmer.balance_due > 0
                      ? 'bg-amber-50 border-amber-200'
                      : 'bg-white border-stone-200'
                  }`}
                >
                  <div className="text-[10px] uppercase font-semibold text-stone-600">
                    Agro Item Debt Due
                  </div>
                  <div
                    className={`text-sm font-bold ${
                      selectedFarmer.balance_due > 0 ? 'text-amber-800' : 'text-stone-700'
                    }`}
                  >
                    {formatCurrency(selectedFarmer.balance_due)}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Multi-Variety Weight & Rate Rows */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-stone-600">
                Banana Varieties ({varietyLines.length})
              </span>
              <button
                type="button"
                onClick={addVarietyLine}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Another Variety
              </button>
            </div>

            {varietyLines.map((line, idx) => {
              const st = lineStats[idx];
              const isPreset = VARIETIES.includes(line.variety);
              return (
                <div
                  key={line.key}
                  className="bg-stone-50 p-3 rounded-xl border border-stone-200 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase text-stone-500">
                      Variety #{idx + 1}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-emerald-800">
                        {st.netKg} kg • {formatCurrency(st.lineTotal)}
                      </span>
                      {varietyLines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeVarietyLine(line.key)}
                          className="p-1 rounded hover:bg-red-100 text-red-600 cursor-pointer"
                          title="Remove variety line"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-stone-700 mb-1">
                        Variety *
                      </label>
                      <select
                        value={isPreset ? line.variety : 'Custom'}
                        onChange={(e) =>
                          updateVarietyLine(line.key, {
                            variety: e.target.value === 'Custom' ? '' : e.target.value,
                          })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-xs"
                      >
                        {VARIETIES.map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                        <option value="Custom">Custom Variety...</option>
                      </select>
                      {!isPreset && (
                        <input
                          type="text"
                          value={line.variety}
                          onChange={(e) => updateVarietyLine(line.key, { variety: e.target.value })}
                          placeholder="Type variety name..."
                          className="mt-1.5 w-full px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-xs"
                        />
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-stone-700 mb-1">
                        Bunches / Crates (opt.)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={line.bunches}
                        onChange={(e) => updateVarietyLine(line.key, { bunches: e.target.value })}
                        placeholder="e.g. 12"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                        Gross Wt (kg, opt.)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={line.grossWeight}
                        onChange={(e) =>
                          updateVarietyLine(line.key, { grossWeight: e.target.value })
                        }
                        placeholder="Optional"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                        Tare / Stalk (kg)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        disabled={!st.usingGross}
                        value={line.deductionWeight}
                        onChange={(e) =>
                          updateVarietyLine(line.key, { deductionWeight: e.target.value })
                        }
                        placeholder="0"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white disabled:bg-stone-100 text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-stone-700 mb-1">
                        Net Weight (kg) *
                      </label>
                      <input
                        type="number"
                        min="0.1"
                        step="any"
                        readOnly={st.usingGross}
                        value={st.usingGross ? String(st.netKg) : line.directNetWeight}
                        onChange={(e) =>
                          updateVarietyLine(line.key, { directNetWeight: e.target.value })
                        }
                        placeholder="Enter net kg"
                        className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-bold ${
                          st.usingGross
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                            : 'bg-white border-stone-300 text-stone-900'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-stone-700 mb-1">
                        Rate per kg (₹) *
                      </label>
                      <input
                        type="number"
                        min="0.1"
                        step="any"
                        required
                        value={line.ratePerKg}
                        onChange={(e) =>
                          updateVarietyLine(line.key, { ratePerKg: e.target.value })
                        }
                        placeholder="e.g. 28"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-xs font-bold"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Settlement Mode */}
          <div className="space-y-2.5">
            <label className="block text-xs font-semibold uppercase tracking-wide text-stone-600">
              How to settle banana value?
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('BANA_CREDIT')}
                className={`py-2 px-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                  paymentMethod === 'BANA_CREDIT'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                }`}
              >
                Add to bana_credit
              </button>
              <button
                type="button"
                disabled={!selectedFarmer || effectiveFarmerDebt <= 0}
                onClick={() => setPaymentMethod('DEBT_OFFSET')}
                className={`py-2 px-2.5 rounded-xl border text-xs font-semibold cursor-pointer disabled:opacity-45 ${
                  paymentMethod === 'DEBT_OFFSET'
                    ? 'bg-indigo-700 text-white border-indigo-700'
                    : 'bg-white text-indigo-800 border-indigo-200 hover:bg-indigo-50'
                }`}
              >
                Offset Item Debt First
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('CASH')}
                className={`py-2 px-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                  paymentMethod === 'CASH'
                    ? 'bg-stone-800 text-white border-stone-800'
                    : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                }`}
              >
                Paid Cash Now
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('GPAY')}
                className={`py-2 px-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                  paymentMethod === 'GPAY'
                    ? 'bg-sky-700 text-white border-sky-700'
                    : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                }`}
              >
                Paid GPay Now
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('PARTIAL_CASH')}
                className={`py-1.5 px-2 rounded-lg border text-xs font-medium cursor-pointer ${
                  paymentMethod === 'PARTIAL_CASH'
                    ? 'bg-amber-50 border-amber-500 text-amber-900 font-semibold'
                    : 'bg-white border-stone-200 text-stone-600'
                }`}
              >
                Partial Cash + Credit
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('PARTIAL_GPAY')}
                className={`py-1.5 px-2 rounded-lg border text-xs font-medium cursor-pointer ${
                  paymentMethod === 'PARTIAL_GPAY'
                    ? 'bg-amber-50 border-amber-500 text-amber-900 font-semibold'
                    : 'bg-white border-stone-200 text-stone-600'
                }`}
              >
                Partial GPay + Credit
              </button>
            </div>

            {(paymentMethod === 'PARTIAL_CASH' || paymentMethod === 'PARTIAL_GPAY') && (
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Cash / GPay Paid Now to Farmer (₹)
                </label>
                <input
                  type="number"
                  min="1"
                  max={totalValue}
                  step="any"
                  value={partialPaid}
                  onChange={(e) => setPartialPaid(e.target.value)}
                  placeholder="Amount paid now"
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                />
              </div>
            )}

            {selectedFarmer &&
              effectiveFarmerDebt > 0 &&
              paymentMethod !== 'DEBT_OFFSET' &&
              paymentMethod !== 'CASH' &&
              paymentMethod !== 'GPAY' && (
                <label className="flex items-start gap-2 bg-indigo-50 border border-indigo-200 rounded-xl p-2.5 text-xs text-indigo-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyToDebtAlso}
                    onChange={(e) => setApplyToDebtAlso(e.target.checked)}
                    className="mt-0.5 rounded border-indigo-300 text-indigo-700"
                  />
                  <span>
                    Auto-apply towards {selectedFarmer.name}&apos;s pending item debt (
                    <strong>{formatCurrency(effectiveFarmerDebt)}</strong>) first, and put leftover into{' '}
                    <code>bana_credit</code>.
                  </span>
                </label>
              )}

            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional note (grade, quality, vehicle #...)"
              className="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs"
            />
          </div>

          {/* Calculation Preview */}
          <div className="bg-stone-50 rounded-xl p-3.5 border border-stone-200 space-y-1 text-xs">
            <div className="flex justify-between font-bold text-sm text-stone-900">
              <span>
                Total Banana Value ({varietyLines.length}{' '}
                {varietyLines.length > 1 ? 'varieties' : 'variety'} • {computedNetKg} kg)
              </span>
              <span>{formatCurrency(totalValue)}</span>
            </div>
            <div className="flex justify-between text-stone-600">
              <span>Paid Now (Cash/GPay)</span>
              <span>{formatCurrency(paidNowPreview)}</span>
            </div>
            {offsetPreview > 0 && (
              <div className="flex justify-between text-indigo-700 font-semibold">
                <span>Applied to Clear Agro Item Debt</span>
                <span>-{formatCurrency(offsetPreview)}</span>
              </div>
            )}
            <div className="flex justify-between text-emerald-700 font-semibold">
              <span>Added to Farmer bana_credit</span>
              <span>+{formatCurrency(addedToBanaCredit)}</span>
            </div>
            {selectedFarmer && (
              <div className="flex justify-between pt-1.5 border-t border-stone-200 text-[11px] font-semibold">
                <span className="text-emerald-900">
                  New bana_credit:{' '}
                  {formatCurrency(Math.max(0, effectiveFarmerBanaCreditBase + addedToBanaCredit))}
                </span>
                <span className="text-amber-800">
                  New Item Debt: {formatCurrency(Math.max(0, effectiveFarmerDebt - offsetPreview))}
                </span>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || Boolean(formValidationError)}
            className="w-full py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-semibold text-sm shadow-sm cursor-pointer"
          >
            {submitting
              ? 'Saving...'
              : editingIntake
                ? `Save Bill Changes • ${formatCurrency(totalValue)}`
                : `Save Banana Intake Receipt • ${formatCurrency(totalValue)}`}
          </button>
        </form>

        {/* Right: Quick Selected-Farmer Conversion + Recent Receipts & Settlements Log */}
        <div className="xl:col-span-7 space-y-4">
          {selectedFarmer && selectedFarmer.bana_credit > 0 && (
            <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
              <div>
                <div className="text-xs font-bold text-emerald-950">
                  {selectedFarmer.name} has{' '}
                  <span className="text-emerald-800">
                    {formatCurrency(selectedFarmer.bana_credit)} bana_credit
                  </span>
                  {selectedFarmer.balance_due > 0 && (
                    <span className="text-amber-800 ml-1">
                      &amp; {formatCurrency(selectedFarmer.balance_due)} Item Debt
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-emerald-800/80 mt-0.5">
                  Quickly convert bana_credit into item debt or pay out Cash/GPay without leaving this page.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {selectedFarmer.balance_due > 0 && (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => handleConvertBanaCreditToDebt(selectedFarmer, false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    Convert{' '}
                    {formatCurrency(
                      Math.min(selectedFarmer.bana_credit, selectedFarmer.balance_due)
                    )}{' '}
                    to Debt
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => handlePayoutBanaCredit(selectedFarmer, 'CASH')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Banknote className="w-3.5 h-3.5" />
                  Pay Cash
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => handlePayoutBanaCredit(selectedFarmer, 'GPAY')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  Pay GPay
                </button>
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-stone-200 p-2 flex flex-wrap items-center justify-between gap-2 shadow-xs">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setRightTab('receipts')}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                  rightTab === 'receipts'
                    ? 'bg-emerald-700 text-white'
                    : 'text-stone-600 hover:bg-stone-100'
                }`}
              >
                Recent Weight Bills ({intakes.length})
              </button>
              <button
                type="button"
                onClick={() => setRightTab('settlements')}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                  rightTab === 'settlements'
                    ? 'bg-emerald-700 text-white'
                    : 'text-stone-600 hover:bg-stone-100'
                }`}
              >
                Conversions &amp; Payouts Log ({settlements.length})
              </button>
            </div>
            <button
              type="button"
              onClick={() => setModuleTab('search')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-xs font-semibold text-stone-800 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-emerald-700" />
              Search by Bill ID / Name / Date
            </button>
          </div>

          {rightTab === 'receipts' && (
            <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
              <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between gap-3">
                <h2 className="font-semibold text-stone-900 text-sm">Recent Banana Intake Bills</h2>
                <span className="text-xs text-stone-400">Latest entries</span>
              </div>
              <div className="divide-y divide-stone-100 max-h-[64vh] overflow-y-auto">
                {loading ? (
                  <div className="p-8 text-center text-sm text-stone-500">Loading recent bills...</div>
                ) : intakes.length === 0 ? (
                  <div className="p-8 text-center text-sm text-stone-500">
                    No banana weight bills recorded yet.
                  </div>
                ) : (
                  intakes.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => setReceiptModal(item)}
                      className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-stone-50 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-stone-900">
                            {item.receipt_no}
                          </span>
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                            {item.variety}
                          </span>
                        </div>
                        <div className="text-xs font-medium text-stone-800 mt-0.5">
                          {item.customer_name} ({item.customer_phone})
                        </div>
                        <div className="text-[11px] text-stone-500">
                          Bill Date: {item.bill_date} • <strong>{item.net_weight_kg} kg</strong> @{' '}
                          {formatCurrency(item.rate_per_kg)}/kg
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <div className="font-bold text-sm text-stone-900">
                            {formatCurrency(item.total_amount)}
                          </div>
                          <div className="text-[11px] space-x-1.5">
                            {item.offset_to_debt > 0 && (
                              <span className="text-indigo-700 font-semibold">
                                Debt: -{formatCurrency(item.offset_to_debt)}
                              </span>
                            )}
                            {item.credited_amount > 0 && (
                              <span className="text-emerald-700 font-semibold">
                                +Cr: {formatCurrency(item.credited_amount)}
                              </span>
                            )}
                            {item.paid_now > 0 && (
                              <span className="text-stone-600">
                                Paid: {formatCurrency(item.paid_now)}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              startEditingBill(item);
                            }}
                            className="p-2 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 cursor-pointer"
                            title="Edit Bill"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setReceiptModal(item);
                            }}
                            className="p-2 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 cursor-pointer"
                            title="View / Print / Download Receipt PDF"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {rightTab === 'settlements' && (
            <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
              <div className="px-5 py-3.5 border-b border-stone-200">
                <h2 className="font-semibold text-stone-900 text-sm">
                  Banana Settlement &amp; Debt Conversion Log
                </h2>
              </div>
              <div className="divide-y divide-stone-100 max-h-[68vh] overflow-y-auto">
                {settlements.length === 0 ? (
                  <div className="p-8 text-center text-sm text-stone-500">
                    No conversions or payouts recorded yet.
                  </div>
                ) : (
                  settlements.map((s) => (
                    <div key={s.id} className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              s.settlement_type === 'DEBT_OFFSET'
                                ? 'bg-indigo-100 text-indigo-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {s.settlement_type === 'DEBT_OFFSET'
                              ? 'bana_credit → Item Debt'
                              : s.settlement_type === 'GPAY_PAYOUT'
                                ? 'GPay Payout'
                                : 'Cash Payout'}
                          </span>
                          <span className="text-xs font-semibold text-stone-900">
                            {s.customer_name} ({s.customer_phone})
                          </span>
                        </div>
                        <div className="text-[11px] text-stone-500 mt-0.5">
                          {formatDateTime(s.created_at)}
                        </div>
                        {s.note && <div className="text-xs text-stone-600 mt-0.5">{s.note}</div>}
                      </div>
                      <div className="font-bold text-sm text-stone-900">
                        {formatCurrency(s.amount)}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
      )}

      {/* Add Farmer Modal (shared DB) */}
      {showNewFarmer && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto">
            <h3 className="text-lg font-bold text-stone-900">Add Farmer (Shared Database)</h3>
            {newError && (
              <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-xl text-sm">
                {newError}
              </div>
            )}
            {newMatches.length > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-1.5">
                <div className="text-xs font-semibold text-amber-900">
                  Farmer already exists in database — select to reuse without duplication:
                </div>
                {newMatches.slice(0, 3).map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 bg-white rounded-lg px-2.5 py-1.5 border border-amber-200 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-stone-900 truncate">
                        {m.name} ({m.match_reason})
                      </div>
                      <div className="text-[11px] text-stone-500 truncate">
                        {m.phone}
                        {m.farmer_id ? ` • ID: ${m.farmer_id}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFarmerId(m.id);
                        setFarmerSearch(m.name);
                        setShowNewFarmer(false);
                      }}
                      className="px-2.5 py-1 rounded-md bg-emerald-700 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                    >
                      Use Farmer
                    </button>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleCreateFarmer} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                  placeholder="Farmer full name"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Mobile Number *
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={14}
                  required
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 ${
                    newPhone.trim()
                      ? newPhoneCheck.valid
                        ? 'border-emerald-400 focus:ring-emerald-600'
                        : 'border-red-300 focus:ring-red-500'
                      : 'border-stone-300 focus:ring-emerald-600'
                  }`}
                  placeholder="10-digit mobile number"
                />
                {newPhone.trim() && (
                  <div
                    className={`mt-1 flex items-center gap-1 text-xs font-medium ${
                      newPhoneCheck.valid ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {newPhoneCheck.valid ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Verified 10-digit mobile ({newPhoneCheck.normalized})</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{newPhoneCheck.error}</span>
                      </>
                    )}
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Aadhaar Number
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={14}
                    value={newAadhaar}
                    onChange={(e) => setNewAadhaar(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                    placeholder="12-digit Aadhaar"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Farmer ID
                  </label>
                  <input
                    type="text"
                    value={newFarmerId}
                    onChange={(e) => setNewFarmerId(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm uppercase"
                    placeholder="e.g. FM-1024"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Address / Village
                </label>
                <input
                  type="text"
                  value={newAddress}
                  onChange={(e) => setNewAddress(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                  placeholder="Village, taluk, landmark..."
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                  placeholder="Banana variety / farm remark"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewFarmer(false)}
                  className="px-4 py-2 rounded-xl border border-stone-300 text-sm font-medium text-stone-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingFarmer}
                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
                >
                  {creatingFarmer ? 'Saving...' : 'Save Farmer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Structured Banana Receipt Modal (matches PDF + Print) */}
      {receiptModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-stone-200 bg-stone-50">
              <div>
                <h3 className="font-semibold text-stone-900">Banana Weight Receipt</h3>
                <p className="text-xs text-stone-500 font-mono">{receiptModal.receipt_no}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => startEditingBill(receiptModal)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100 text-sm font-semibold cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" />
                  Edit Bill
                </button>
                <button
                  type="button"
                  onClick={() => exportBananaReceiptPdf({ intake: receiptModal, settings })}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-emerald-700 text-emerald-800 hover:bg-emerald-50 text-sm font-semibold cursor-pointer"
                >
                  <FileDown className="w-4 h-4" />
                  Download PDF
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptModal(null)}
                  className="p-2 rounded-xl hover:bg-stone-200 text-stone-600 cursor-pointer"
                  aria-label="Close receipt"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto p-6 bg-stone-100/60">
              <div
                id="printable-invoice"
                className="border border-stone-200 rounded-xl overflow-hidden bg-white shadow-xs"
              >
                <div className="bg-emerald-800 text-white px-6 py-5 flex flex-wrap justify-between gap-4">
                  <div>
                    <h2 className="text-xl font-bold tracking-tight">
                      {settings?.shop_name || 'Sri Murugan Agro Agencies'}
                    </h2>
                    <p className="text-xs text-emerald-100 mt-0.5">
                      {settings?.tagline || 'Pesticides, Insecticides & Fertilizers'}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-xs uppercase tracking-widest text-emerald-100 font-bold">
                      Banana Weight Receipt
                    </div>
                    <div className="font-mono font-bold text-sm mt-0.5">
                      Bill #: {receiptModal.receipt_no}
                    </div>
                    <div className="text-xs text-emerald-100 mt-0.5">
                      Bill Date: {receiptModal.bill_date}
                    </div>
                  </div>
                </div>

                <div className="p-6 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="rounded-lg border border-stone-200 bg-stone-50 p-3.5 border-l-4 border-l-emerald-800">
                      <div className="text-[10px] font-bold uppercase text-stone-500">
                        Farmer / Supplier
                      </div>
                      <div className="font-bold text-sm text-stone-900 mt-1">
                        {receiptModal.customer_name}
                      </div>
                      <div className="text-xs text-stone-700 mt-0.5">
                        Phone: {receiptModal.customer_phone}
                      </div>
                      {receiptModal.customer_farmer_id && (
                        <div className="text-xs text-stone-700 mt-0.5">
                          Farmer ID: {receiptModal.customer_farmer_id}
                        </div>
                      )}
                      {receiptModal.customer_aadhaar_number && (
                        <div className="text-xs text-stone-600 mt-0.5">
                          Aadhaar: {formatAadhaar(receiptModal.customer_aadhaar_number)}
                        </div>
                      )}
                    </div>

                    <div className="rounded-lg border border-stone-200 bg-stone-50 p-3.5 border-l-4 border-l-emerald-600">
                      <div className="text-[10px] font-bold uppercase text-stone-500">
                        Settlement Breakdown
                      </div>
                      <div className="text-xs text-stone-700 mt-1">
                        Paid Now: <strong>{formatCurrency(receiptModal.paid_now)}</strong>
                      </div>
                      <div className="text-xs text-indigo-700 mt-0.5">
                        Applied to Item Debt: <strong>{formatCurrency(receiptModal.offset_to_debt)}</strong>
                      </div>
                      <div className="text-xs text-emerald-800 mt-0.5">
                        Added to bana_credit: <strong>{formatCurrency(receiptModal.credited_amount)}</strong>
                      </div>
                    </div>
                  </div>

                  <div className="border border-stone-200 rounded-lg overflow-hidden">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-emerald-800 text-white text-left text-xs uppercase">
                          <th className="py-2 px-3">Variety</th>
                          <th className="py-2 px-3 text-right">Bunches</th>
                          <th className="py-2 px-3 text-right">Gross (kg)</th>
                          <th className="py-2 px-3 text-right">Tare (kg)</th>
                          <th className="py-2 px-3 text-right">Net Wt (kg)</th>
                          <th className="py-2 px-3 text-right">Rate/kg</th>
                          <th className="py-2 px-3 text-right">Total Value</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(receiptModal.items && receiptModal.items.length > 0
                          ? receiptModal.items
                          : [
                              {
                                id: 0,
                                intake_id: receiptModal.id,
                                variety: receiptModal.variety,
                                bunches: receiptModal.bunches,
                                gross_weight_kg: receiptModal.gross_weight_kg,
                                deduction_kg: receiptModal.deduction_kg,
                                net_weight_kg: receiptModal.net_weight_kg,
                                rate_per_kg: receiptModal.rate_per_kg,
                                line_total: receiptModal.total_amount,
                              },
                            ]
                        ).map((line, idx) => (
                          <tr key={`${line.id}-${idx}`} className="even:bg-stone-50/70">
                            <td className="py-2.5 px-3 font-medium text-stone-900">
                              {line.variety}
                            </td>
                            <td className="py-2.5 px-3 text-right">{line.bunches || '-'}</td>
                            <td className="py-2.5 px-3 text-right">
                              {line.gross_weight_kg > 0 ? `${line.gross_weight_kg}` : '-'}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              {line.deduction_kg > 0 ? `${line.deduction_kg}` : '-'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-semibold">
                              {line.net_weight_kg} kg
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              {formatCurrency(line.rate_per_kg)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold">
                              {formatCurrency(line.line_total)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      {receiptModal.items && receiptModal.items.length > 1 && (
                        <tfoot>
                          <tr className="bg-emerald-50 font-bold text-emerald-950 border-t border-emerald-200">
                            <td className="py-2 px-3">
                              Total ({receiptModal.items.length} varieties)
                            </td>
                            <td className="py-2 px-3 text-right">{receiptModal.bunches || '-'}</td>
                            <td className="py-2 px-3 text-right">
                              {receiptModal.gross_weight_kg > 0
                                ? `${receiptModal.gross_weight_kg}`
                                : '-'}
                            </td>
                            <td className="py-2 px-3 text-right">
                              {receiptModal.deduction_kg > 0
                                ? `${receiptModal.deduction_kg}`
                                : '-'}
                            </td>
                            <td className="py-2 px-3 text-right">
                              {receiptModal.net_weight_kg} kg
                            </td>
                            <td className="py-2 px-3 text-right">-</td>
                            <td className="py-2 px-3 text-right">
                              {formatCurrency(receiptModal.total_amount)}
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>

                  {receiptModal.notes && (
                    <div className="text-xs text-stone-600 bg-stone-50 border border-stone-200 rounded-lg px-3 py-2">
                      <strong>Notes: </strong>
                      {receiptModal.notes}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
