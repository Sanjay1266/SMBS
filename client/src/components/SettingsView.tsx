import { useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Lock, Store } from 'lucide-react';
import { apiFetch, validatePhoneNumber } from '../api';
import type { AdminUser, ShopSettings } from '../types';

interface SettingsViewProps {
  admin: AdminUser;
  settings: ShopSettings | null;
  onSettingsUpdated: (settings: ShopSettings) => void;
}

export function SettingsView({ admin, settings, onSettingsUpdated }: SettingsViewProps) {
  const [shopForm, setShopForm] = useState({
    shop_name: settings?.shop_name || 'Sri Murugan Agro Agencies',
    tagline: settings?.tagline || 'Pesticides, Insecticides & Fertilizers',
    address: settings?.address || '',
    phone: settings?.phone || '',
    gstin: settings?.gstin || '',
  });
  const [shopSaved, setShopSaved] = useState('');
  const [shopError, setShopError] = useState('');

  const [pwForm, setPwForm] = useState({
    displayName: admin.displayName,
    currentPassword: '',
    newPassword: '',
  });
  const [pwSaved, setPwSaved] = useState('');
  const [pwError, setPwError] = useState('');

  const shopPhoneCheck = shopForm.phone.trim() ? validatePhoneNumber(shopForm.phone) : null;

  async function handleSaveShop(e: FormEvent) {
    e.preventDefault();
    setShopSaved('');
    setShopError('');
    if (shopPhoneCheck && !shopPhoneCheck.valid) {
      setShopError(shopPhoneCheck.error);
      return;
    }
    try {
      const res = await apiFetch<{ settings: ShopSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          ...shopForm,
          phone: shopPhoneCheck ? shopPhoneCheck.normalized : '',
        }),
      });
      onSettingsUpdated(res.settings);
      setShopSaved('Shop profile updated.');
    } catch (err) {
      setShopError(err instanceof Error ? err.message : 'Failed to update shop settings');
    }
  }

  async function handleSavePassword(e: FormEvent) {
    e.preventDefault();
    setPwSaved('');
    setPwError('');
    try {
      await apiFetch('/api/auth/password', {
        method: 'PUT',
        body: JSON.stringify(pwForm),
      });
      setPwSaved('Admin password updated successfully.');
      setPwForm({ ...pwForm, currentPassword: '', newPassword: '' });
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Failed to update password');
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-stone-900">Shop &amp; Admin Settings</h1>
        <p className="text-sm text-stone-500">
          Configure your shop header for printed bills and secure your admin login credentials.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <form
          onSubmit={handleSaveShop}
          className="bg-white rounded-2xl border border-stone-200 p-6 space-y-4 shadow-xs"
        >
          <div className="flex items-center gap-2 font-semibold text-stone-900">
            <Store className="w-5 h-5 text-emerald-700" />
            Shop Profile (Printed on Bills)
          </div>

          {shopError && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-xl text-sm">
              {shopError}
            </div>
          )}
          {shopSaved && (
            <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-2 rounded-xl text-sm">
              <CheckCircle2 className="w-4 h-4" />
              {shopSaved}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Shop Name *</label>
            <input
              type="text"
              required
              value={shopForm.shop_name}
              onChange={(e) => setShopForm({ ...shopForm, shop_name: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Tagline</label>
            <input
              type="text"
              value={shopForm.tagline}
              onChange={(e) => setShopForm({ ...shopForm, tagline: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Shop Address</label>
            <input
              type="text"
              value={shopForm.address}
              onChange={(e) => setShopForm({ ...shopForm, address: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Phone Number</label>
            <input
              type="tel"
              inputMode="numeric"
              maxLength={14}
              value={shopForm.phone}
              onChange={(e) => setShopForm({ ...shopForm, phone: e.target.value })}
              placeholder="10-digit shop mobile number"
              className={`w-full px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 ${
                shopPhoneCheck
                  ? shopPhoneCheck.valid
                    ? 'border-emerald-400 focus:ring-emerald-600'
                    : 'border-red-300 focus:ring-red-500'
                  : 'border-stone-300 focus:ring-emerald-600'
              }`}
            />
            {shopPhoneCheck && (
              <div
                className={`mt-1 flex items-center gap-1 text-xs font-medium ${
                  shopPhoneCheck.valid ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {shopPhoneCheck.valid ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Verified 10-digit mobile ({shopPhoneCheck.normalized})</span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{shopPhoneCheck.error}</span>
                  </>
                )}
              </div>
            )}
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">
              GSTIN / License No. (optional)
            </label>
            <input
              type="text"
              value={shopForm.gstin}
              onChange={(e) => setShopForm({ ...shopForm, gstin: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
            />
          </div>

          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
          >
            Save Shop Details
          </button>
        </form>

        <form
          onSubmit={handleSavePassword}
          className="bg-white rounded-2xl border border-stone-200 p-6 space-y-4 shadow-xs"
        >
          <div className="flex items-center gap-2 font-semibold text-stone-900">
            <Lock className="w-5 h-5 text-emerald-700" />
            Admin Account Security
          </div>

          {pwError && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-xl text-sm">
              {pwError}
            </div>
          )}
          {pwSaved && (
            <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-2 rounded-xl text-sm">
              <CheckCircle2 className="w-4 h-4" />
              {pwSaved}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Username</label>
            <input
              type="text"
              disabled
              value={admin.username}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-stone-50 text-stone-500 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Display Name</label>
            <input
              type="text"
              value={pwForm.displayName}
              onChange={(e) => setPwForm({ ...pwForm, displayName: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">
              Current Password *
            </label>
            <input
              type="password"
              required
              value={pwForm.currentPassword}
              onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">
              New Password (min 6 chars) *
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={pwForm.newPassword}
              onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
            />
          </div>

          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-stone-800 hover:bg-stone-900 text-white text-sm font-semibold cursor-pointer"
          >
            Update Admin Password
          </button>
        </form>
      </div>
    </div>
  );
}
