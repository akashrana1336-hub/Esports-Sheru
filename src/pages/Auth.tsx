import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Mail,
  Lock,
  Phone,
  User as UserIcon,
  Ticket,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  ShieldAlert,
  Send,
} from 'lucide-react';
import SafeImage from '../components/SafeImage';
import { useBranding } from '../context/BrandingContext';
import { auth, db } from '../lib/firebase';
import {
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
} from 'firebase/auth';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { getUserReferralCode } from '../utils/formatBalance';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface AuthProps {
  onLogin: () => void;
  externalError?: string | null;
}

const DEFAULT_USER_DATA = {
  wallet: {
    deposit: 0,
    winnings: 0,
    bonus: 0,
  },
  isKycVerified: false,
  isAdmin: false,
  stats: {
    matchesPlayed: 0,
    totalWins: 0,
    totalKills: 0,
    totalWinnings: 0,
  },
};

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.24 0-5.99-2.19-6.97-5.14H1.04v3.14C3.05 21.17 7.21 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.03 14.03c-.25-.74-.39-1.54-.39-2.36 0-.82.14-1.62.39-2.36V6.17H1.04C.38 7.5 0 9.01 0 11.67c0 2.66.38 4.17 1.04 5.5l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.83 1.04 6.83l3.99 3.14c.98-2.95 3.73-5.22 6.97-5.22Z"
      />
    </svg>
  );
}

function detectEmbeddedWebView(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isStandalonePwa = (() => {
    try {
      return (
        window.matchMedia?.('(display-mode: standalone)')?.matches ||
        window.matchMedia?.('(display-mode: fullscreen)')?.matches ||
        (window.navigator as unknown as { standalone?: boolean }).standalone === true
      );
    } catch {
      return false;
    }
  })();
  if (isStandalonePwa) return false;

  const isWvToken = /;\s*wv\)|WebView/i.test(ua);
  const isWrapperBridge = Boolean(
    (window as any).ReactNativeWebView ||
    (window as any).Android ||
    (window as any).webkit?.messageHandlers
  );
  return isWvToken || isWrapperBridge;
}

export default function Auth({ onLogin, externalError }: AuthProps) {
  const { appName, logoUrl } = useBranding();

  const [isLogin, setIsLogin] = useState(true);
  const [loading, setLoading] = useState(false);
  const [checkingRedirect, setCheckingRedirect] = useState(false);
  const [forgotPasswordLoading, setForgotPasswordLoading] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isApkWebView] = useState<boolean>(() => detectEmbeddedWebView());
  const { isInstalled: isPwaInstalled, isAppMode } = usePWAInstall();
  const emailInputRef = React.useRef<HTMLInputElement>(null);

  // Form State
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [autoAppliedReferral, setAutoAppliedReferral] = useState(false);

  // Error State
  const [errors, setErrors] = useState<{ [key: string]: string }>({});

  // IP Multi-Account Limit & Admin Permission Request State
  const [ipBlockedInfo, setIpBlockedInfo] = useState<{
    code: string;
    message: string;
    accountCount?: number;
    maxAllowed?: number;
    ipMasked?: string;
    requestStatus?: string;
  } | null>(null);
  const [permReason, setPermReason] = useState('');
  const [permSubmitting, setPermSubmitting] = useState(false);
  const [permFeedback, setPermFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const readReferralCookie = (): string => {
    if (typeof document === 'undefined') return '';
    const match = document.cookie
      .split('; ')
      .find((row) => row.startsWith('sheru_ref='));
    return match ? decodeURIComponent(match.split('=').slice(1).join('=')) : '';
  };

  useEffect(() => {
    try {
      const savedBlock = sessionStorage.getItem('sheru_ip_limit_block');
      if (savedBlock) {
        const parsed = JSON.parse(savedBlock);
        sessionStorage.removeItem('sheru_ip_limit_block');
        if (parsed && parsed.message) {
          setIsLogin(false);
          setIpBlockedInfo({
            code: parsed.code || 'IP_LIMIT_REACHED',
            message: parsed.message,
            accountCount: parsed.accountCount,
            maxAllowed: parsed.maxAllowed,
            ipMasked: parsed.ipMasked,
            requestStatus: parsed.requestStatus,
          });
          if (parsed.email) setEmail(parsed.email);
          if (parsed.username) setUsername(parsed.username);
        }
      }
    } catch {
      // ignore storage errors
    }

    const params = new URLSearchParams(window.location.search);
    const inviteMatch = window.location.pathname.match(/^\/invite\/([^/]+)/i);
    const pathRef = inviteMatch?.[1] ? decodeURIComponent(inviteMatch[1]).trim() : '';
    const urlRef = params.get('ref')?.trim() || pathRef;
    let storedRef = '';
    try {
      storedRef = localStorage.getItem('sheru_esports_ref')?.trim() || '';
    } catch {
      storedRef = '';
    }
    const savedRef = storedRef || readReferralCookie().trim();

    if (urlRef) {
      try {
        localStorage.setItem('sheru_esports_ref', urlRef);
      } catch {
        // ignore storage errors
      }
      try {
        document.cookie = `sheru_ref=${encodeURIComponent(urlRef)}; max-age=604800; path=/; SameSite=Lax`;
      } catch {
        // ignore cookie errors
      }
      setReferralCode(urlRef);
      setAutoAppliedReferral(true);
      setIsLogin(false);
    } else if (savedRef) {
      try {
        localStorage.setItem('sheru_esports_ref', savedRef);
      } catch {
        // ignore storage errors
      }
      setReferralCode(savedRef);
      setAutoAppliedReferral(true);
    }

    if (window.location.pathname === '/signup' || Boolean(pathRef)) {
      setIsLogin(false);
    }

    let cancelled = false;
    if (!isApkWebView) {
      setCheckingRedirect(true);
      Promise.race([
        getRedirectResult(auth),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
      ])
        .then((result) => {
          if (!cancelled && result?.user) {
            onLogin();
          }
        })
        .catch((error: any) => {
          if (cancelled) return;
          const code = error?.code || '';
          if (
            code === 'auth/missing-initial-state' ||
            code === 'auth/web-storage-unsupported' ||
            code === 'auth/no-auth-event' ||
            code === 'auth/null-user'
          ) {
            return;
          }
          console.warn('Google redirect login failed:', code || error);
          setErrors({ general: mapGoogleAuthError(error) });
        })
        .finally(() => {
          if (!cancelled) setCheckingRedirect(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, []);

  const mapGoogleAuthError = (error: any) => {
    const code = error?.code || '';
    const rawMsg = String(error?.message || '').toLowerCase();
    if (code === 'auth/disallowed-useragent' || rawMsg.includes('disallowed_useragent')) {
      return 'Google Sign-In is blocked inside in-app browsers. Please use Email Sign In / Create Account here or open in Chrome/Safari.';
    }
    if (code === 'auth/unauthorized-domain') {
      return `Domain "${window.location.hostname}" is not authorized in Firebase Console → Authentication → Settings → Authorized domains. Use Email Sign In / Create Account right here instead.`;
    }
    if (code === 'auth/operation-not-allowed') {
      return 'Google Sign-In is disabled. Use Email Sign In / Create Account right above.';
    }
    if (code === 'auth/popup-closed-by-user') {
      return 'Google sign-in was closed before completing. You can sign in directly with Email & Password above.';
    }
    if (code === 'auth/cancelled-popup-request') {
      return 'Sign-in request was cancelled. Please try again.';
    }
    if (code === 'auth/network-request-failed') {
      return 'Network error during Google sign-in. Check your connection.';
    }
    return error?.message ? `Google login failed (${code || 'error'}): ${error.message}` : 'Google login failed.';
  };

  const validatePhone = (p: string) => p.length === 10 && /^\d+$/.test(p);

  const withTimeout = async <T,>(promise: Promise<T>, ms: number, errorMessage: string): Promise<T> => {
    const timeout = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error(errorMessage)), ms);
    });
    return Promise.race([promise, timeout]);
  };

  const getReferrerFromUrl = () => {
    const params = new URLSearchParams(window.location.search);
    let storedRef: string | undefined;
    try {
      storedRef = localStorage.getItem('sheru_esports_ref')?.trim();
    } catch {
      storedRef = undefined;
    }
    return (
      referralCode.trim() ||
      params.get('ref')?.trim() ||
      storedRef ||
      readReferralCookie().trim() ||
      null
    );
  };

  const mapAuthError = (codeOrMessage: string) => {
    switch (codeOrMessage) {
      case 'auth/email-already-in-use':
        return 'Email already registered';
      case 'auth/weak-password':
        return 'Password must be at least 6 characters';
      case 'auth/network-request-failed':
        return 'Check your internet connection';
      case 'auth/invalid-email':
        return 'Enter a valid email address';
      case 'auth/user-not-found':
      case 'auth/wrong-password':
      case 'auth/invalid-credential':
        return 'Invalid email or password';
      case 'auth/too-many-requests':
        return 'Too many attempts. Please wait a minute and try again.';
      default:
        if (codeOrMessage && !codeOrMessage.startsWith('auth/')) {
          return codeOrMessage;
        }
        return 'Sign-in failed. Please check your internet connection and try again.';
    }
  };

  const handleForgotPassword = async () => {
    setErrors({});
    setSuccessMsg('');

    if (!email) {
      setErrors({ email: 'Enter your email address first' });
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      setErrors({ email: 'Invalid email format' });
      return;
    }

    setForgotPasswordLoading(true);
    try {
      await withTimeout(sendPasswordResetEmail(auth, email), 20000, 'Request timed out. Please try again.');
      setSuccessMsg('Password reset link sent to your email.');
    } catch (error: any) {
      console.error(error);
      setErrors({ email: mapAuthError(error.code || error.message) });
    } finally {
      setForgotPasswordLoading(false);
    }
  };

  const handleRequestIpPermission = async () => {
    if (permSubmitting) return;
    if (!permReason.trim() || permReason.trim().length < 4) {
      setPermFeedback({ type: 'error', text: 'Please explain why you need an extra account on this network.' });
      return;
    }
    setPermSubmitting(true);
    setPermFeedback(null);
    try {
      const res = await fetch('/api/auth/ip-guard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'request-permission',
          email: email.trim(),
          username: username.trim(),
          reason: permReason.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) {
        setPermFeedback({
          type: 'success',
          text: json.message || 'Permission request sent to Admin! Try creating your account again after approval.',
        });
        setIpBlockedInfo((prev) => (prev ? { ...prev, requestStatus: 'pending' } : prev));
      } else {
        setPermFeedback({
          type: 'error',
          text: json.error || 'Could not submit request. Please try again.',
        });
      }
    } catch {
      setPermFeedback({ type: 'error', text: 'Network error while sending permission request.' });
    } finally {
      setPermSubmitting(false);
    }
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    setErrors({});
    setSuccessMsg('');
    setIpBlockedInfo(null);

    const newErrors: { [key: string]: string } = {};
    if (!email) newErrors.email = 'Email is required';
    if (!password) newErrors.password = 'Password is required';
    if (password && password.length < 6) newErrors.password = 'Minimum 6 characters required';

    if (!isLogin) {
      if (!username.trim()) newErrors.username = 'Username is required';
      if (!phone) {
        newErrors.phone = '10-digit phone number is required';
      } else if (!validatePhone(phone)) {
        newErrors.phone = 'Enter a valid 10-digit mobile number';
      }
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setLoading(true);
    try {
      if (isLogin) {
        try {
          await withTimeout(
            signInWithEmailAndPassword(auth, email, password),
            25000,
            'Login taking too long. Check internet connection.'
          );
          onLogin();
        } catch (error: any) {
          setErrors({ general: mapAuthError(error.code || error.message) });
        }
      } else {
        const cleanEmail = email.trim().toLowerCase();
        const isAdminEmail = cleanEmail === 'akashrana1736@gmail.com';

        if (!isAdminEmail) {
          try {
            const checkRes = await fetch('/api/auth/ip-guard', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'check' }),
            });
            if (checkRes.ok) {
              const checkJson = await checkRes.json();
              if (checkJson.allowed === false) {
                const blockCode = checkJson.isBlocked ? 'IP_BLOCKED' : 'IP_LIMIT_REACHED';
                const blockMsg = checkJson.isBlocked
                  ? 'New account creation on this IP / device has been blocked by Admin.'
                  : `Maximum ${checkJson.maxAllowed || 2} accounts allowed per IP / mobile (${checkJson.accountCount}/${checkJson.maxAllowed || 2} used). Request Admin permission below to create another account.`;
                setIpBlockedInfo({
                  code: blockCode,
                  message: blockMsg,
                  accountCount: checkJson.accountCount,
                  maxAllowed: checkJson.maxAllowed,
                  ipMasked: checkJson.ipMasked,
                  requestStatus: checkJson.requestStatus,
                });
                setErrors({ general: blockMsg });
                setLoading(false);
                return;
              }
            }
          } catch {
            // Do not crash signup if offline check endpoint is unreachable; server register enforces when available
          }
        }

        try {
          const userCredential = await withTimeout(
            createUserWithEmailAndPassword(auth, email, password),
            25000,
            'Signup taking too long. Check internet connection.'
          );
          const firebaseUser = userCredential.user;

          let ipRegisterData: { ipMasked?: string; ipDocId?: string } = {};
          if (!isAdminEmail && firebaseUser.uid !== 'GPKoi6Urg4gAHDsqyH4ohwrtgCn1') {
            try {
              const idToken = await firebaseUser.getIdToken();
              const regRes = await fetch('/api/auth/ip-guard', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({
                  action: 'register',
                  email: cleanEmail,
                  username: username.trim(),
                }),
              });
              const regJson = await regRes.json().catch(() => ({}));
              if (regRes.status === 403 && (regJson.code === 'IP_LIMIT_REACHED' || regJson.code === 'IP_BLOCKED')) {
                await firebaseUser.delete().catch(() => {});
                await auth.signOut().catch(() => {});
                const blockMsg = regJson.error || 'Maximum accounts per IP limit reached. Admin permission required.';
                setIpBlockedInfo({
                  code: regJson.code,
                  message: blockMsg,
                  accountCount: regJson.accountCount,
                  maxAllowed: regJson.maxAllowed,
                  ipMasked: regJson.ipMasked,
                  requestStatus: regJson.requestStatus,
                });
                setErrors({ general: blockMsg });
                setLoading(false);
                return;
              }
              if (regRes.ok) {
                ipRegisterData = {
                  ipMasked: regJson.ipMasked,
                  ipDocId: regJson.ipDocId,
                };
              }
            } catch {
              // Fail open only when server unreachable
            }
          }

          let deviceId: string | null = null;
          try {
            deviceId = localStorage.getItem('sheru_esports_device_id');
          } catch {
            deviceId = null;
          }
          if (!deviceId) {
            deviceId = Math.random().toString(36).substring(2) + Date.now().toString(36);
            try {
              localStorage.setItem('sheru_esports_device_id', deviceId);
            } catch {
              // ignore storage errors
            }
          }

          const referredBy = getReferrerFromUrl();

          try {
            await withTimeout(
              setDoc(doc(db, 'users', firebaseUser.uid), {
                username: username.trim(),
                email,
                phone,
                referralCode: getUserReferralCode(username.trim(), firebaseUser.uid),
                ...DEFAULT_USER_DATA,
                isAdmin:
                  firebaseUser.uid === 'GPKoi6Urg4gAHDsqyH4ohwrtgCn1' ||
                  (Boolean(firebaseUser.emailVerified) && isAdminEmail),
                referredBy: referredBy || null,
                deviceId,
                registrationIp: ipRegisterData.ipMasked || '',
                lastIp: ipRegisterData.ipMasked || '',
                ipDocId: ipRegisterData.ipDocId || '',
                referralClaimed: false,
                referralPromptShown: true,
                createdAt: serverTimestamp(),
              }),
              15000,
              'Profile sync delayed.'
            );
          } catch (fsError) {
            console.warn('Firestore profile creation failed or timed out:', fsError);
            setErrors({ general: 'Profile created with warnings. Please update phone in settings later.' });
          }

          setSuccessMsg('Account created! Entering arena...');
          onLogin();
        } catch (error: any) {
          setErrors({ general: mapAuthError(error.code || error.message) });
        }
      }
    } catch (err: any) {
      setErrors({ general: err.message || 'Something went wrong' });
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (isApkWebView) {
      setErrors({
        general: 'In this in-app browser, please use Email Sign In or Create Account above (or open in Chrome/Safari for Google login).',
      });
      emailInputRef.current?.focus();
      return;
    }

    setLoading(true);
    setErrors({});
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
      onLogin();
    } catch (error: any) {
      console.warn('Google login failed:', error?.code || error);
      if (error?.code === 'auth/popup-blocked') {
        const inIframe = (() => {
          try {
            return window.self !== window.top;
          } catch {
            return true;
          }
        })();
        if (inIframe) {
          setErrors({
            general: 'Popup was blocked in preview mode. Please allow popups or open the app link directly in Chrome.',
          });
        } else {
          try {
            const provider = new GoogleAuthProvider();
            provider.setCustomParameters({ prompt: 'select_account' });
            await signInWithRedirect(auth, provider);
            return;
          } catch (redirectError: any) {
            setErrors({ general: mapGoogleAuthError(redirectError) });
          }
        }
      } else {
        setErrors({ general: mapGoogleAuthError(error) });
      }
    } finally {
      setLoading(false);
    }
  };

  const switchMode = (loginMode: boolean) => {
    setIsLogin(loginMode);
    setErrors({});
    setSuccessMsg('');
    if (loginMode) {
      setIpBlockedInfo(null);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#07080d] text-white relative overflow-hidden flex flex-col justify-center px-4 py-8 sm:py-12">
      {/* Arena crest atmospheric backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[360px] bg-[radial-gradient(ellipse_at_top,rgba(220,38,38,0.22),rgba(245,158,11,0.08)_45%,transparent_75%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,transparent_0%,#07080d_68%)]"
      />

      <div className="relative z-10 w-full max-w-md mx-auto flex flex-col">
        {/* Crest & Brand Identity */}
        <motion.div
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: 'easeOut' }}
          className="flex flex-col items-center text-center mb-6 sm:mb-7"
        >
          <div className="relative mb-3.5">
            <div className="absolute -inset-2 rounded-3xl bg-gradient-to-tr from-red-600/30 via-amber-500/20 to-red-600/30 blur-lg opacity-75" />
            <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-[#0e1118] border border-amber-500/35 p-1.5 shadow-[0_14px_34px_rgba(0,0,0,0.65)] flex items-center justify-center overflow-hidden">
              <SafeImage
                src={logoUrl}
                alt={appName}
                className="w-full h-full object-contain rounded-xl"
              />
            </div>
          </div>

          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            {appName}
          </h1>
          <p className="text-xs font-medium text-zinc-400 mt-1">
            Competitive Tournaments &amp; Instant Rewards
          </p>
        </motion.div>

        {/* Main Auth Surface */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.05, ease: 'easeOut' }}
          className="bg-[#0f131d] border border-white/10 rounded-2xl sm:rounded-3xl shadow-[0_24px_60px_rgba(0,0,0,0.6)] overflow-hidden"
        >
          {/* Molten Gold & Crimson hairline top accent */}
          <div className="h-[2px] w-full bg-gradient-to-r from-amber-500 via-red-600 to-amber-500" />

          <div className="p-5 sm:p-7">
            {/* Segmented Mode Switcher */}
            <div
              role="tablist"
              aria-label="Authentication Mode"
              className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#090c12] border border-white/5 mb-5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={isLogin}
                onClick={() => switchMode(true)}
                className={`min-h-[44px] rounded-lg text-xs font-bold tracking-wide transition-all duration-150 ${
                  isLogin
                    ? 'bg-gradient-to-r from-red-600 to-amber-600 text-white shadow-md shadow-red-950/50'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={!isLogin}
                onClick={() => switchMode(false)}
                className={`min-h-[44px] rounded-lg text-xs font-bold tracking-wide transition-all duration-150 ${
                  !isLogin
                    ? 'bg-gradient-to-r from-red-600 to-amber-600 text-white shadow-md shadow-red-950/50'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Create Account
              </button>
            </div>

            {/* Global Error / Success Feedback */}
            {(errors.general || externalError) && !ipBlockedInfo && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mb-4 p-3.5 bg-red-500/10 border border-red-500/30 rounded-xl flex items-start gap-2.5 text-red-300 text-xs font-medium"
              >
                <AlertCircle size={16} className="shrink-0 text-red-400 mt-0.5" />
                <span>{errors.general || externalError}</span>
              </motion.div>
            )}

            {ipBlockedInfo && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mb-4 p-4 bg-red-500/10 border border-red-500/35 rounded-2xl space-y-3"
              >
                <div className="flex items-start gap-2.5 text-red-200 text-xs font-medium">
                  <ShieldAlert size={18} className="shrink-0 text-amber-400 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold text-white">
                      {ipBlockedInfo.code === 'IP_BLOCKED'
                        ? 'Registration Blocked on This Network'
                        : `IP Account Limit Reached (${ipBlockedInfo.accountCount ?? 2}/${ipBlockedInfo.maxAllowed ?? 2})`}
                    </p>
                    <p className="text-red-200/90 leading-relaxed">{ipBlockedInfo.message}</p>
                  </div>
                </div>

                {ipBlockedInfo.code !== 'IP_BLOCKED' && (
                  <div className="pt-2 border-t border-white/10 space-y-2.5">
                    {ipBlockedInfo.requestStatus === 'pending' ? (
                      <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/30 text-[11px] text-amber-200 flex items-center gap-2">
                        <CheckCircle2 size={15} className="text-amber-400 shrink-0" />
                        <span>
                          Request already sent to Admin for this IP ({ipBlockedInfo.ipMasked || 'current network'}). Wait for approval, then try signing up again.
                        </span>
                      </div>
                    ) : (
                      <>
                        <label htmlFor="ip-perm-reason" className="block text-[11px] font-bold text-amber-300">
                          Need 3+ accounts on this Wi-Fi / phone? Request Admin Permission:
                        </label>
                        <textarea
                          id="ip-perm-reason"
                          rows={2}
                          value={permReason}
                          onChange={(e) => setPermReason(e.target.value)}
                          placeholder="Example: Shared home Wi-Fi or brother plays on same device"
                          className="w-full bg-[#090c12] border border-white/15 focus:border-amber-500/70 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 outline-hidden resize-none"
                        />
                        {permFeedback && (
                          <div
                            className={`p-2.5 rounded-xl text-[11px] font-medium flex items-center gap-2 ${
                              permFeedback.type === 'success'
                                ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                                : 'bg-red-500/15 border border-red-500/30 text-red-300'
                            }`}
                          >
                            {permFeedback.type === 'success' ? (
                              <CheckCircle2 size={14} className="shrink-0" />
                            ) : (
                              <AlertCircle size={14} className="shrink-0" />
                            )}
                            <span>{permFeedback.text}</span>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={handleRequestIpPermission}
                          disabled={permSubmitting}
                          className="w-full min-h-[42px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-60"
                        >
                          <Send size={14} />
                          <span>{permSubmitting ? 'Sending Request...' : 'Request Admin Permission'}</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </motion.div>
            )}

            {successMsg && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mb-4 p-3.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center gap-2.5 text-emerald-300 text-xs font-medium"
              >
                <CheckCircle2 size={16} className="shrink-0 text-emerald-400" />
                <span>{successMsg}</span>
              </motion.div>
            )}

            {checkingRedirect && (
              <div className="mb-4 p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-center gap-2.5 text-amber-300 text-xs font-medium">
                <div className="w-4 h-4 border-2 border-amber-400/30 border-t-amber-400 rounded-full animate-spin shrink-0" />
                <span>Completing your sign-in...</span>
              </div>
            )}

            <form onSubmit={handleAuth} className="space-y-4">
              <AnimatePresence mode="wait">
                {isLogin ? (
                  <motion.div
                    key="login"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                    className="space-y-4"
                  >
                    <div>
                      <label htmlFor="auth-email" className="block text-xs font-semibold text-zinc-300 mb-1.5">
                        Email Address
                      </label>
                      <div className="relative">
                        <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
                        <input
                          ref={emailInputRef}
                          id="auth-email"
                          type="email"
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@example.com"
                          className={`w-full h-12 bg-[#090c12] rounded-xl pl-10 pr-4 text-sm text-white placeholder:text-zinc-600 border transition-colors focus:outline-hidden ${
                            errors.email
                              ? 'border-red-500/60 focus:border-red-500'
                              : 'border-white/10 focus:border-amber-500/70 focus:ring-2 focus:ring-amber-500/15'
                          }`}
                        />
                      </div>
                      {errors.email && <p className="mt-1.5 text-xs font-medium text-red-400">{errors.email}</p>}
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label htmlFor="auth-password" className="block text-xs font-semibold text-zinc-300">
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={handleForgotPassword}
                          disabled={forgotPasswordLoading || loading}
                          className="text-xs font-semibold text-amber-400 hover:text-amber-300 transition-colors disabled:opacity-50 inline-flex items-center gap-1.5 min-h-[28px]"
                        >
                          {forgotPasswordLoading && (
                            <span className="w-3 h-3 border border-amber-400/30 border-t-amber-400 rounded-full animate-spin" />
                          )}
                          Forgot password?
                        </button>
                      </div>
                      <div className="relative">
                        <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
                        <input
                          id="auth-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Enter your password"
                          className={`w-full h-12 bg-[#090c12] rounded-xl pl-10 pr-12 text-sm text-white placeholder:text-zinc-600 border transition-colors focus:outline-hidden ${
                            errors.password
                              ? 'border-red-500/60 focus:border-red-500'
                              : 'border-white/10 focus:border-amber-500/70 focus:ring-2 focus:ring-amber-500/15'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-zinc-400 hover:text-white transition-colors"
                        >
                          {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                        </button>
                      </div>
                      {errors.password && <p className="mt-1.5 text-xs font-medium text-red-400">{errors.password}</p>}
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key="signup"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                    className="space-y-3.5"
                  >
                    <div>
                      <label htmlFor="signup-username" className="block text-xs font-semibold text-zinc-300 mb-1.5">
                        Player Username
                      </label>
                      <div className="relative">
                        <UserIcon size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
                        <input
                          id="signup-username"
                          type="text"
                          autoComplete="username"
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="Choose your in-game tag"
                          className={`w-full h-12 bg-[#090c12] rounded-xl pl-10 pr-4 text-sm text-white placeholder:text-zinc-600 border transition-colors focus:outline-hidden ${
                            errors.username
                              ? 'border-red-500/60 focus:border-red-500'
                              : 'border-white/10 focus:border-amber-500/70 focus:ring-2 focus:ring-amber-500/15'
                          }`}
                        />
                      </div>
                      {errors.username && <p className="mt-1 text-xs font-medium text-red-400">{errors.username}</p>}
                    </div>

                    <div>
                      <label htmlFor="signup-email" className="block text-xs font-semibold text-zinc-300 mb-1.5">
                        Email Address
                      </label>
                      <div className="relative">
                        <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
                        <input
                          id="signup-email"
                          type="email"
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@example.com"
                          className={`w-full h-12 bg-[#090c12] rounded-xl pl-10 pr-4 text-sm text-white placeholder:text-zinc-600 border transition-colors focus:outline-hidden ${
                            errors.email
                              ? 'border-red-500/60 focus:border-red-500'
                              : 'border-white/10 focus:border-amber-500/70 focus:ring-2 focus:ring-amber-500/15'
                          }`}
                        />
                      </div>
                      {errors.email && <p className="mt-1 text-xs font-medium text-red-400">{errors.email}</p>}
                    </div>

                    <div>
                      <label htmlFor="signup-phone" className="block text-xs font-semibold text-zinc-300 mb-1.5">
                        Mobile Number
                      </label>
                      <div className="relative">
                        <Phone size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
                        <input
                          id="signup-phone"
                          type="tel"
                          autoComplete="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                          placeholder="10-digit WhatsApp / mobile number"
                          className={`w-full h-12 bg-[#090c12] rounded-xl pl-10 pr-4 text-sm text-white placeholder:text-zinc-600 border transition-colors focus:outline-hidden tabular-nums ${
                            errors.phone
                              ? 'border-red-500/60 focus:border-red-500'
                              : 'border-white/10 focus:border-amber-500/70 focus:ring-2 focus:ring-amber-500/15'
                          }`}
                        />
                      </div>
                      {errors.phone && <p className="mt-1 text-xs font-medium text-red-400">{errors.phone}</p>}
                    </div>

                    <div>
                      <label htmlFor="signup-password" className="block text-xs font-semibold text-zinc-300 mb-1.5">
                        Password
                      </label>
                      <div className="relative">
                        <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
                        <input
                          id="signup-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="At least 6 characters"
                          className={`w-full h-12 bg-[#090c12] rounded-xl pl-10 pr-12 text-sm text-white placeholder:text-zinc-600 border transition-colors focus:outline-hidden ${
                            errors.password
                              ? 'border-red-500/60 focus:border-red-500'
                              : 'border-white/10 focus:border-amber-500/70 focus:ring-2 focus:ring-amber-500/15'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-zinc-400 hover:text-white transition-colors"
                        >
                          {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                        </button>
                      </div>
                      {errors.password && <p className="mt-1 text-xs font-medium text-red-400">{errors.password}</p>}
                    </div>

                    <div>
                      <label htmlFor="signup-referral" className="block text-xs font-semibold text-zinc-300 mb-1.5">
                        Referral Code <span className="text-zinc-500 font-normal">(Optional)</span>
                      </label>
                      <div className="relative">
                        <Ticket size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
                        <input
                          id="signup-referral"
                          type="text"
                          value={referralCode}
                          onChange={(e) => {
                            const val = e.target.value;
                            setReferralCode(val);
                            setAutoAppliedReferral(false);
                            try {
                              if (val.trim()) {
                                localStorage.setItem('sheru_esports_ref', val.trim());
                              } else {
                                localStorage.removeItem('sheru_esports_ref');
                              }
                            } catch {
                              // ignore storage errors
                            }
                          }}
                          placeholder="Friend's referral code for bonus"
                          className="w-full h-12 bg-[#090c12] rounded-xl pl-10 pr-4 text-sm text-white placeholder:text-zinc-600 border border-white/10 focus:border-amber-500/70 focus:ring-2 focus:ring-amber-500/15 transition-colors focus:outline-hidden"
                        />
                      </div>
                      {autoAppliedReferral && referralCode.trim() && (
                        <p className="mt-1.5 text-[11px] font-medium text-emerald-400 flex items-center gap-1.5">
                          <CheckCircle2 size={12} className="shrink-0" />
                          <span>Invite code {referralCode.trim()} applied automatically.</span>
                        </p>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-12 mt-2 bg-gradient-to-r from-red-600 via-red-600 to-amber-600 hover:brightness-110 text-white font-bold text-sm tracking-wide rounded-xl shadow-[0_8px_24px_rgba(220,38,38,0.28)] flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-50"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    <span>{isLogin ? 'Sign In to Arena' : 'Create Player Account'}</span>
                    <ArrowRight size={16} />
                  </>
                )}
              </button>
            </form>

            {!isApkWebView ? (
              <>
                <div className="flex items-center gap-3 my-5">
                  <div className="h-px flex-1 bg-white/10" />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">or</span>
                  <div className="h-px flex-1 bg-white/10" />
                </div>

                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  disabled={loading || checkingRedirect}
                  className="w-full h-12 bg-white hover:bg-zinc-100 text-zinc-900 font-semibold text-sm rounded-xl shadow-sm flex items-center justify-center gap-2.5 active:scale-[0.98] transition-all disabled:opacity-50"
                >
                  <GoogleMark />
                  <span>{loading ? 'Connecting...' : 'Continue with Google'}</span>
                </button>
              </>
            ) : (
              <div className="mt-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-200/90 text-center leading-relaxed">
                Fast In-App Access: Sign in or create your account right here — no external browser screens needed.
              </div>
            )}

            <p className="text-xs text-center mt-5 text-zinc-400">
              {isLogin ? 'New to the arena?' : 'Already have an account?'}{' '}
              <button
                type="button"
                disabled={loading}
                onClick={() => switchMode(!isLogin)}
                className="text-amber-400 hover:text-amber-300 font-semibold transition-colors disabled:opacity-50"
              >
                {isLogin ? 'Create account' : 'Sign in'}
              </button>
            </p>
          </div>
        </motion.div>

        {!isApkWebView && !isPwaInstalled && !isAppMode && (
          <div className="mt-4" data-web-only="true">
            <PWAInstallButton />
          </div>
        )}

        <p className="text-center text-zinc-500 text-[11px] mt-5 px-4">
          By continuing, you agree to {appName}&apos;s{' '}
          <span className="text-zinc-300">Terms of Service</span> and{' '}
          <span className="text-zinc-300">Fair Play Policy</span>.
        </p>
      </div>
    </div>
  );
}
