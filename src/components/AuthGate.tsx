import { useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import {
  ArrowRight,
  KeyRound,
  Mail,
  UserPlus,
} from 'lucide-react';
import { auth, GOOGLE_WEB_CLIENT_ID, googleProvider } from '../lib/firebase';
import { DEFAULT_APP_LOGO_URL } from '../lib/types';
import { BinaryRain } from './BinaryRain';
import { AmbientLighting, CyberCore3D } from './CyberScene3D';
import { OfflineIndicator, PWAInstallButton } from './PWAInstallButton';
import { TypewriterText } from './TypewriterText';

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

  const heroLines = useMemo(
    () =>
      mode === 'login'
        ? [
            'Establishing encrypted connection to FF TOUR...',
            'Select your squad protocol: BR Solo, BR Duo, Lone Wolf, or Clash Squad.',
            'Authenticate with your operator credentials or Google account to deploy.',
          ]
        : [
            'Initializing new competitor dossier and unique Player ID...',
            'Link your Free Fire IGN for verified lobby slots and instant prize payouts.',
            'Every account receives a permanent FF-XXXXXX tracking identifier.',
          ],
    [mode]
  );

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

  return (
    <div className="min-h-screen relative bg-[#040807] text-[#ECFDF5] flex flex-col justify-between p-4 lg:p-8 cyber-grid-bg">
      <AmbientLighting />
      <BinaryRain opacity={0.22} />

      <div className="relative z-10 w-full max-w-6xl mx-auto my-auto glass-panel rounded-2xl overflow-hidden">
        {/* Top Main Split: Auth Form + 3D Tactical Stage */}
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          {/* Primary Auth Console (First in DOM so it leads cleanly on mobile & desktop) */}
          <div className="lg:col-span-5 p-6 lg:p-9 flex flex-col justify-center space-y-5 border-b lg:border-b-0 lg:border-r border-emerald-500/20">
            <OfflineIndicator />
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 text-xs text-emerald-400 font-semibold">
                  <img
                    src={DEFAULT_APP_LOGO_URL}
                    alt="FF TOUR Logo"
                    className="w-8 h-8 rounded-lg object-cover border border-emerald-400/40 shadow-[0_0_16px_rgba(16,185,129,0.3)]"
                  />
                  <span>FF TOUR</span>
                </div>
                <PWAInstallButton />
              </div>
              <h1 className="text-xl lg:text-2xl font-bold text-white">
                {mode === 'login' ? 'Operator Sign In' : 'Create Player Account'}
              </h1>
              <p className="text-xs text-emerald-100/70">
                {mode === 'login'
                  ? 'Access tournaments, wallet ledger, and live match rooms.'
                  : 'Register to receive your unique Player ID and join matches.'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-[#040807]/80 border border-emerald-500/20 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg(null);
                }}
                className={`min-h-[40px] py-2 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === 'login'
                    ? 'bg-emerald-500 text-[#040807] shadow-[0_0_20px_rgba(16,185,129,0.35)]'
                    : 'text-emerald-100/70 hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setErrorMsg(null);
                }}
                className={`min-h-[40px] py-2 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === 'signup'
                    ? 'bg-emerald-500 text-[#040807] shadow-[0_0_20px_rgba(16,185,129,0.35)]'
                    : 'text-emerald-100/70 hover:text-white'
                }`}
              >
                Sign Up
              </button>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleGoogleAuth}
              className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-white text-[#040807] font-semibold text-xs hover:bg-emerald-50 transition-colors flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.585-5.17 3.585-8.97z"
                />
                <path
                  fill="#34A853"
                  d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96h-4.01v3.14C3.515 21.3 7.615 24 12.255 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.535 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62h-4.01a11.98 11.98 0 0 0 0 10.76l4.01-3.14z"
                />
                <path
                  fill="#EA4335"
                  d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0 7.615 0 3.515 2.7 1.525 6.62l4.01 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                />
              </svg>
              <span>Continue with Google</span>
            </button>

            <div className="flex items-center gap-3 text-[11px] text-emerald-200/50">
              <div className="h-px flex-1 bg-emerald-500/20" />
              <span>or use email credentials</span>
              <div className="h-px flex-1 bg-emerald-500/20" />
            </div>

            {errorMsg && (
              <div className="p-3 rounded-lg bg-red-950/60 border border-red-500/40 text-xs text-red-300 leading-relaxed">
                {errorMsg}
              </div>
            )}
            {infoMsg && (
              <div className="p-3 rounded-lg bg-emerald-950/60 border border-emerald-500/40 text-xs text-emerald-300 leading-relaxed">
                {infoMsg}
              </div>
            )}

            <form onSubmit={handleEmailSubmit} className="space-y-3.5">
              {mode === 'signup' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs text-emerald-100/80">Account Name</span>
                    <input
                      type="text"
                      required
                      maxLength={40}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g. Rafi Ahmed"
                      className="w-full px-3 py-2.5 rounded-lg bg-[#040807]/80 border border-emerald-500/25 text-xs text-white placeholder:text-emerald-200/30 focus:outline-none focus:border-emerald-400"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-emerald-100/80">Free Fire IGN</span>
                    <input
                      type="text"
                      maxLength={30}
                      value={ffIgn}
                      onChange={(e) => setFfIgn(e.target.value)}
                      placeholder="e.g. TOXIC_OP"
                      className="w-full px-3 py-2.5 rounded-lg bg-[#040807]/80 border border-emerald-500/25 text-xs text-white placeholder:text-emerald-200/30 focus:outline-none focus:border-emerald-400"
                    />
                  </label>
                </div>
              )}

              <label className="block space-y-1">
                <span className="text-xs text-emerald-100/80 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-emerald-400/70" />
                  Email Address
                </span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="operator@domain.com"
                  className="w-full px-3 py-2.5 rounded-lg bg-[#040807]/80 border border-emerald-500/25 text-xs text-white placeholder:text-emerald-200/30 focus:outline-none focus:border-emerald-400"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-emerald-100/80 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-emerald-400/70" />
                  Password
                </span>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full px-3 py-2.5 rounded-lg bg-[#040807]/80 border border-emerald-500/25 text-xs text-white placeholder:text-emerald-200/30 focus:outline-none focus:border-emerald-400"
                />
              </label>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-emerald-500 text-[#040807] font-semibold text-xs hover:bg-emerald-400 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-[0_0_24px_rgba(16,185,129,0.35)]"
              >
                {mode === 'login' ? (
                  <>
                    <span>Sign In to Arena</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    <span>Create Account</span>
                  </>
                )}
              </button>
            </form>
          </div>

          {/* Right 3D Tactical Arena & Live Typing Briefing */}
          <div className="lg:col-span-7 relative flex flex-col justify-between p-6 lg:p-10 min-h-[300px] bg-[#040807]/60">
            <div className="absolute inset-0 overflow-hidden">
              <img
                src="./src/assets/images/hero_tactical_arena_1795866094051.jpg"
                alt="Tactical Esports Arena"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover opacity-30"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#040807] via-[#040807]/70 to-[#040807]/45" />
            </div>

            <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
              <div className="space-y-2 max-w-md">
                <h2 className="text-2xl lg:text-3xl font-bold text-white leading-tight [text-wrap:balance]">
                  Competitive Free Fire Operations & Live Prize Arena
                </h2>
                <p className="text-xs text-emerald-100/75 leading-relaxed">
                  Verified custom lobbies, automated wallet payouts, and real-time squad synchronization.
                </p>
              </div>
              <CyberCore3D className="shrink-0" />
            </div>

            <div className="relative z-10 mt-6 p-4 rounded-xl glass-subpanel space-y-2">
              <div className="text-[11px] text-emerald-400/80">
                Live Terminal Briefing
              </div>
              <TypewriterText
                lines={heroLines}
                speedMs={24}
                lineDelayMs={220}
                className="text-xs lg:text-sm text-emerald-300 leading-relaxed space-y-1.5"
              />
            </div>
          </div>
        </div>

        {/* Bottom Feature Strip (Game Modes, Gateway, Identity, Lobby Sync always positioned at bottom) */}
        <div className="border-t border-emerald-500/20 bg-[#040807]/85 px-6 py-4 grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div>
            <div className="text-emerald-200/60">Game Modes</div>
            <div className="text-white font-semibold mt-0.5 tabular-nums">BR / LW / CS</div>
          </div>
          <div>
            <div className="text-emerald-200/60">Gateway</div>
            <div className="text-white font-semibold mt-0.5">bKash · Nagad · Card</div>
          </div>
          <div>
            <div className="text-emerald-200/60">Identity</div>
            <div className="text-white font-semibold mt-0.5">Unique FF-UID</div>
          </div>
          <div>
            <div className="text-emerald-200/60">Lobby Sync</div>
            <div className="text-white font-semibold mt-0.5">Live Chat & Alerts</div>
          </div>
        </div>
      </div>
    </div>
  );
}
