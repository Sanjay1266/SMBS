export const API_BASE = String(import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export function apiUrl(path: string): string {
  if (!API_BASE) return path;
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const targetUrl = apiUrl(url);
  let res: Response;

  try {
    res = await fetch(targetUrl, {
      credentials: 'include',
      ...options,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
  } catch (err) {
    if (import.meta.env.DEV) {
      console.error('Network error while calling API:', { url: targetUrl, err });
    }
    throw new Error(
      'Unable to reach the server. Please verify the backend is running and try again.'
    );
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const text = await res.text();

  if (text && !contentType.includes('application/json')) {
    if (import.meta.env.DEV) {
      console.error('Unexpected non-JSON server response:', {
        url: targetUrl,
        status: res.status,
        contentType,
        response: text.slice(0, 500),
      });
    }

    if (res.status === 404) {
      throw new Error(
        'API service was not found (404). Please ensure the backend server and /api routing are configured.'
      );
    }

    throw new Error('The server returned an unexpected response. Please try again later.');
  }

  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch (parseErr) {
      if (import.meta.env.DEV) {
        console.error('Malformed JSON response from API:', {
          url: targetUrl,
          status: res.status,
          contentType,
          response: text.slice(0, 500),
          parseErr,
        });
      }
      throw new Error('The server returned an invalid response. Please try again later.');
    }
  }

  if (!res.ok) {
    const serverMessage =
      typeof data.error === 'string'
        ? data.error
        : typeof data.message === 'string'
        ? data.message
        : '';
    throw new Error(serverMessage || `Request failed with status ${res.status}.`);
  }

  return data as T;
}

export function formatCurrency(amount: number | null | undefined): string {
  const val = Number(amount || 0);
  return `₹${val.toLocaleString('en-IN', {
    minimumFractionDigits: val % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const normalized = iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function normalizePhoneNumber(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

export function validatePhoneNumber(raw: string): {
  valid: boolean;
  normalized: string;
  error: string;
} {
  const normalized = normalizePhoneNumber(raw);
  if (!normalized) {
    return { valid: false, normalized: '', error: 'Mobile number is required.' };
  }
  if (normalized.length < 10) {
    return {
      valid: false,
      normalized,
      error: `Enter 10 digits (${normalized.length}/10 entered).`,
    };
  }
  if (normalized.length > 10) {
    return {
      valid: false,
      normalized,
      error: 'Mobile number must be exactly 10 digits.',
    };
  }
  if (!/^[6-9]\d{9}$/.test(normalized) || /^(\d)\1{9}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Enter a valid 10-digit Indian mobile starting with 6–9.',
    };
  }
  return { valid: true, normalized, error: '' };
}

export function formatAadhaar(aadhaar: string | null | undefined): string {
  const digits = String(aadhaar || '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ').trim();
}

export function paymentMethodLabel(method: string): string {
  switch (method) {
    case 'CASH':
      return 'Cash';
    case 'GPAY':
      return 'GPay / UPI';
    case 'CREDIT':
      return 'Credit (Pay Later)';
    case 'PARTIAL_CASH':
      return 'Partial Cash + Credit';
    case 'PARTIAL_GPAY':
      return 'Partial GPay + Credit';
    default:
      return method;
  }
}
