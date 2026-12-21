import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

// Baca info link login/reset dari URL SEBELUM supabase-js memprosesnya, karena supabase-js
// langsung menghapus token dari URL dan event PASSWORD_RECOVERY-nya bisa terkirim sebelum
// komponen React sempat berlangganan.
interface AuthRedirect {
  hasToken: boolean;      // URL membawa token login (magic link / recovery)
  isRecovery: boolean;    // khusus link reset password
  error: string | null;   // link tidak valid / kedaluwarsa
}

const NO_REDIRECT: AuthRedirect = { hasToken: false, isRecovery: false, error: null };

const readAuthRedirect = (): AuthRedirect => {
  if (typeof window === 'undefined') return NO_REDIRECT;
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const hasToken = params.has('access_token');
  return {
    hasToken,
    isRecovery: hasToken && params.get('type') === 'recovery',
    error: params.get('error_description') || params.get('error'),
  };
};

let pendingAuthRedirect = readAuthRedirect();

// Dipanggil sekali oleh halaman utama setelah sesi siap.
export const consumeAuthRedirect = () => {
  const result = pendingAuthRedirect;
  pendingAuthRedirect = NO_REDIRECT;
  return result;
};

// Hapus token / pesan error dari address bar supaya tidak tersimpan di riwayat browser.
export const clearAuthRedirectFromUrl = () => {
  if (typeof window === 'undefined' || !window.location.hash) return;
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
