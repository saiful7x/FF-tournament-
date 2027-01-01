import { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Gamepad2,
  Lock,
  Mail,
  Ticket,
  User,
  UserPlus,
} from 'lucide-react';
import { auth, GOOGLE_WEB_CLIENT_ID, googleProvider } from '../lib/firebase';
import { DEFAULT_APP_LOGO_URL } from '../lib/types';
import { OfflineIndicator, PWAInstallButton } from './PWAInstallButton';

let nativeSocialLoginReady = false;

export function AuthGate() {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [displayName, setDisplayName] = useState('');
  const [ffIgn, setFfIgn] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [phone, setPhone] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [agreed, setAgreed] = useState(false);

  const handleGoogleAuth = async () => {
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      if (Capacitor.isNativePlatform()) {
        if (!GOOGLE_WEB_CLIENT_ID) {
          throw new Error('Google Web Client ID is missing in Firebase configuration.');
        }
        if (!nativeSocialLoginReady) {
          await SocialLogin.initialize({
            google: {
              webClientId: GOOGLE_WEB_CLIENT_ID,
              mode: 'online',
            },
          });
          nativeSocialLoginReady = true;
        }

        const attemptNativeLogin = async (style: 'bottom' | 'standard') => {
          const response = await SocialLogin.login({
            provider: 'google',
            options:
              style === 'bottom'
                ? {
                    style: 'bottom',
                    filterByAuthorizedAccounts: false,
                    autoSelectEnabled: false,
                    forcePrompt: true,
                  }
                : {
                    style: 'standard',
                  },
          });
          return response.result.responseType === 'online' ? response.result.idToken : null;
        };

        let idToken: string | null = null;
        try {
          // Bottom sheet GetGoogleIdOption avoids MIUI/Android GetSignInWithGoogleOption reauth loops
          idToken = await attemptNativeLogin('bottom');
        } catch (firstErr) {
          const firstMsg =
            firstErr instanceof Error ? firstErr.message : String(firstErr || '');
          const lowerFirst = firstMsg.toLowerCase();
          if (lowerFirst.includes('cancel') || lowerFirst.includes('dismiss')) {
            throw firstErr;
          }
          // Clear any cached Credential Manager token and retry once with standard Google picker
          await SocialLogin.logout({ provider: 'google' }).catch(() => {});
          idToken = await attemptNativeLogin('standard');
        }

        if (!idToken) {
          throw new Error('Google ID token was not returned by Android Credential Manager.');
        }
        const credential = GoogleAuthProvider.credential(idToken);
        await signInWithCredential(auth, credential);
      } else {
        await signInWithPopup(auth, googleProvider);
      }
    } catch (err) {
      const rawMessage =
        err instanceof Error ? err.message : String(err || 'Google authentication failed.');
      const lower = rawMessage.toLowerCase();
      if (
        lower.includes('[16]') ||
        lower.includes('reauth failed') ||
        lower.includes('28444') ||
        lower.includes('developer console') ||
        lower.includes('developer_error')
      ) {
        setErrorMsg(
          'Android APK Google Sign-In failed ([16] SHA-1 / OAuth mismatch). Fix: Open Firebase Console → Project Settings → Your Apps → Add Android app "com.ffops.arena" with the SHA-1 printed in your latest GitHub Actions build summary (and save a fixed ANDROID_KEYSTORE_BASE64 secret so SHA-1 stays permanent). You can also Sign In / Sign Up right below using Email & Password!'
        );
      } else if (!lower.includes('cancel') && !lower.includes('dismiss')) {
        setErrorMsg(rawMessage);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);

    try {
      if (mode === 'signup') {
        if (!agreed) {
          setErrorMsg('Please agree to all tournament terms and community guidelines.');
          setBusy(false);
          return;
        }
        const trimmedName = displayName.trim();
        if (!trimmedName) {
          setErrorMsg('Please enter your operator display name.');
          setBusy(false);
          return;
        }
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, {
          displayName: ffIgn.trim() ? `${trimmedName} | ${ffIgn.trim()}` : trimmedName,
        });
        setInfoMsg('Account created! Entering FF TOUR...');
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setErrorMsg(
          'Email/Password sign-in is not yet enabled in Firebase Console (Authentication > Sign-in method). Use "Continue with Google" for instant access, or enable Email/Password in Firebase Console.'
        );
      } else {
        const message = err instanceof Error ? err.message : 'Authentication failed.';
        setErrorMsg(message);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    if (!email.trim()) {
      setErrorMsg('Enter your email address first, then tap Forgot Password.');
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setInfoMsg('Password reset email sent. Check your inbox.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not send reset email.');
    }
  };

  const inputWrap = 'flex items-center gap-2.5 px-4 min-h-[54px] rounded-xl bg-[#0a1220] border border-white/10 focus-within:border-sky-400 transition-colors';
  const inputCls = 'flex-1 min-w-0 bg-transparent text-sm text-white placeholder:text-white/40 focus:outline-none py-3';
  const labelCls = 'block text-sm font-semibold text-white/90 mb-2';

  return (
    <div className="min-h-screen relative bg-[#020617] bg-[radial-gradient(700px_420px_at_50%_-10%,rgba(37,99,235,0.35),transparent_65%)] text-white flex flex-col px-5 py-8">
      <div className="relative z-10 w-full max-w-md mx-auto my-auto">
        <OfflineIndicator />
        <div className="flex justify-end"><PWAInstallButton /></div>
        <div className="text-center space-y-3 mt-2">
          <div className="mx-auto w-[118px] h-[118px] rounded-full border-2 border-dashed border-sky-500 p-1.5 shadow-[0_0_36px_rgba(37,99,235,0.55)]">
            <img src={DEFAULT_APP_LOGO_URL} onError={(e)=>{(e.target as HTMLImageElement).src='./app-logo.png';}} alt="FF TOUR Logo" className="w-full h-full rounded-full object-cover border border-sky-400/50" />
          </div>
          <h1 className="text-[34px] font-black tracking-wide leading-none">FF TOUR</h1>
          <p className="text-sm text-white/60">{mode === 'login' ? 'Sign in to continue your journey' : 'Start your journey with us'}</p>
        </div>

        <div className="mt-7 grid grid-cols-2 gap-1 p-1.5 bg-[#0b0f16] border border-white/10 rounded-2xl">
          <button type="button" onClick={() => { setMode('login'); setErrorMsg(null); }}
            className={`min-h-[50px] rounded-xl text-sm font-bold cursor-pointer transition-all ${mode === 'login' ? 'bg-gradient-to-r from-sky-500 to-blue-600 shadow-[0_10px_28px_-8px_rgba(37,99,235,0.9)]' : 'text-white/55 hover:text-white'}`}>
            Sign In
          </button>
          <button type="button" onClick={() => { setMode('signup'); setErrorMsg(null); }}
            className={`min-h-[50px] rounded-xl text-sm font-bold cursor-pointer transition-all ${mode === 'signup' ? 'bg-gradient-to-r from-sky-500 to-blue-600 shadow-[0_10px_28px_-8px_rgba(37,99,235,0.9)]' : 'text-white/55 hover:text-white'}`}>
            Create Account
          </button>
        </div>

        {errorMsg && <div className="mt-4 p-3.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200 leading-relaxed">{errorMsg}</div>}
        {infoMsg && <div className="mt-4 p-3.5 rounded-xl bg-sky-950/70 border border-sky-500/40 text-xs text-sky-200 leading-relaxed">{infoMsg}</div>}

        <form onSubmit={handleEmailSubmit} className="mt-6 space-y-4">
          {mode === 'signup' && (
            <>
              <div>
                <label className={labelCls}>Username</label>
                <div className={inputWrap}><User className="w-5 h-5 text-sky-500 shrink-0" />
                  <input type="text" required maxLength={40} value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Enter your username" className={inputCls} /></div>
              </div>
              <div>
                <label className={labelCls}>Free Fire IGN</label>
                <div className={inputWrap}><Gamepad2 className="w-5 h-5 text-sky-500 shrink-0" />
                  <input type="text" maxLength={30} value={ffIgn} onChange={(e) => setFfIgn(e.target.value)} placeholder="Enter your Free Fire IGN" className={inputCls} /></div>
              </div>
            </>
          )}
          <div>
            <label className={labelCls}>{mode === 'login' ? 'Email Address' : 'Email'}</label>
            <div className={inputWrap}><Mail className="w-5 h-5 text-sky-500 shrink-0" />
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={mode === 'login' ? 'example@gmail.com' : 'Enter your email'} className={inputCls} /></div>
          </div>
          {mode === 'signup' && (
            <div>
              <label className={labelCls}>Phone Number</label>
              <div className={inputWrap}>
                <span className="px-2.5 py-1 rounded-md bg-blue-600 text-xs font-extrabold shrink-0">+88</span>
                <input type="tel" inputMode="numeric" maxLength={11} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} placeholder="Enter 11 digit number" className={inputCls} /></div>
            </div>
          )}
          <div>
            <label className={labelCls}>Password</label>
            <div className={inputWrap}><Lock className="w-5 h-5 text-sky-500 shrink-0" />
              <input type={showPassword ? 'text' : 'password'} required minLength={mode === 'signup' ? 8 : 6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={mode === 'login' ? 'Enter your password' : 'Minimum 8 characters'} className={inputCls} />
              <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label="Toggle password visibility" className="text-white/45 hover:text-white cursor-pointer shrink-0">
                {showPassword ? <Eye className="w-5 h-5" /> : <EyeOff className="w-5 h-5" />}</button></div>
          </div>
          {mode === 'signup' && (
            <>
              <div>
                <label className={labelCls}>Referral Code (Optional)</label>
                <div className={inputWrap}><Ticket className="w-5 h-5 text-sky-500 shrink-0" />
                  <input type="text" maxLength={30} value={referralCode} onChange={(e) => setReferralCode(e.target.value)} placeholder="Enter referral code" className={inputCls} /></div>
              </div>
              <label className="flex items-start gap-2.5 text-[13px] text-white/70 cursor-pointer">
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 w-4 h-4 accent-sky-500 shrink-0" />
                <span>I agree to all tournament terms and community guidelines</span>
              </label>
            </>
          )}
          {mode === 'login' && (
            <div className="flex items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm text-white/80 cursor-pointer">
                <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} className="w-4 h-4 accent-sky-500" /> Remember Me
              </label>
              <button type="button" onClick={handleForgotPassword} className="text-sm font-semibold text-sky-400 hover:text-sky-300 cursor-pointer">Forgot Password?</button>
            </div>
          )}
          <button type="submit" disabled={busy}
            className="w-full min-h-[56px] rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-[0_16px_36px_-12px_rgba(37,99,235,0.95)]">
            {mode === 'login' ? (<>Login <ArrowRight className="w-5 h-5" /></>) : (<>Register Now <UserPlus className="w-5 h-5" /></>)}
          </button>
        </form>

        <div className="my-6 flex items-center gap-3 text-[11px] tracking-[0.18em] text-white/40 font-semibold">
          <div className="h-px flex-1 bg-white/12" /><span>{mode === 'login' ? 'OR CONTINUE WITH' : 'OR QUICK JOIN WITH'}</span><div className="h-px flex-1 bg-white/12" />
        </div>

        <button type="button" disabled={busy} onClick={handleGoogleAuth}
          className="w-full min-h-[54px] rounded-xl bg-[#11151c] border border-white/12 font-semibold text-sm hover:border-sky-400/50 transition-colors flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50">
          <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.585-5.17 3.585-8.97z" />
            <path fill="#34A853" d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96h-4.01v3.14C3.515 21.3 7.615 24 12.255 24z" />
            <path fill="#FBBC05" d="M5.535 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62h-4.01a11.98 11.98 0 0 0 0 10.76l4.01-3.14z" />
            <path fill="#EA4335" d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0 7.615 0 3.515 2.7 1.525 6.62l4.01 3.14c.95-2.85 3.6-4.96 6.72-4.96z" />
          </svg>
          <span>Continue with Google</span>
        </button>

        <p className="mt-6 text-center text-sm text-white/70">
          {mode === 'login' ? (<>Don&apos;t have an account? <button type="button" onClick={() => setMode('signup')} className="font-bold text-sky-400 cursor-pointer">Sign Up</button></>)
            : (<>Already have an account? <button type="button" onClick={() => setMode('login')} className="font-bold text-sky-400 cursor-pointer">Sign In</button></>)}
        </p>
        <p className="mt-8 text-center text-xs text-white/35">© 2027 FF TOUR. All rights reserved.</p>
      </div>
    </div>
  );
}
