import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Loader2, Share2, Sparkles, Trophy, X } from 'lucide-react';
import { playSound } from '../lib/sound';
import { TransactionRecord, UserProfile } from '../lib/types';

type PosterThemeId = 'emerald' | 'inferno' | 'cyber';

interface PosterTheme {
  id: PosterThemeId;
  label: string;
  bgTop: string;
  bgMid: string;
  bgBot: string;
  accent: string;
  accentSoft: string;
  accentDark: string;
  ringStops: string[];
  gridColor: string;
}

const POSTER_THEMES: PosterTheme[] = [
  {
    id: 'emerald',
    label: 'Emerald Ops',
    bgTop: '#061f18',
    bgMid: '#040d0a',
    bgBot: '#020504',
    accent: '#10b981',
    accentSoft: '#6ee7b7',
    accentDark: '#064e3b',
    ringStops: ['#10b981', '#22d3ee', '#fef08a', '#10b981'],
    gridColor: 'rgba(16,185,129,0.09)',
  },
  {
    id: 'inferno',
    label: 'Inferno Gold',
    bgTop: '#2b0b0b',
    bgMid: '#120605',
    bgBot: '#050202',
    accent: '#f59e0b',
    accentSoft: '#fde68a',
    accentDark: '#7c2d12',
    ringStops: ['#ef4444', '#f97316', '#fef08a', '#ef4444'],
    gridColor: 'rgba(245,158,11,0.09)',
  },
  {
    id: 'cyber',
    label: 'Cyber Royal',
    bgTop: '#130c33',
    bgMid: '#070618',
    bgBot: '#020208',
    accent: '#22d3ee',
    accentSoft: '#a5f3fc',
    accentDark: '#312e81',
    ringStops: ['#22d3ee', '#a855f7', '#f472b6', '#22d3ee'],
    gridColor: 'rgba(34,211,238,0.09)',
  },
];

interface PosterOption {
  id: string;
  label: string;
  badge: string;
  matchTitle: string;
  prizeAmount: number;
  stat1Label: string;
  stat1Value: string;
  stat2Label: string;
  stat2Value: string;
  stat3Label: string;
  stat3Value: string;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function loadImageSafe(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 4000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

export function MvpPosterModal({
  open,
  profile,
  transactions,
  appTitle = 'FF TOUR',
  onClose,
}: {
  open: boolean;
  profile: UserProfile;
  transactions: TransactionRecord[];
  appTitle?: string;
  onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [themeId, setThemeId] = useState<PosterThemeId>('emerald');
  const [selectedOptionId, setSelectedOptionId] = useState<string>('career');
  const [tagline, setTagline] = useState('BOOYAH CHAMPION • UNSTOPPABLE');
  const [rendering, setRendering] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const options = useMemo<PosterOption[]>(() => {
    const winTxs = transactions
      .filter((t) => t.type === 'win_payout' && t.status === 'approved')
      .slice(0, 6);

    const list: PosterOption[] = [
      {
        id: 'career',
        label: 'Career MVP Card',
        badge: 'MVP PROFILE CARD',
        matchTitle: 'ALL-TIME ARENA RECORD',
        prizeAmount: Number(profile.totalEarned || 0),
        stat1Label: 'MATCHES',
        stat1Value: String(profile.matchesPlayed || 0),
        stat2Label: 'WINS',
        stat2Value: String(profile.wins || 0),
        stat3Label: 'KILLS',
        stat3Value: String(profile.kills || 0),
      },
    ];

    for (const tx of winTxs) {
      const note = tx.adminNote || 'Tournament Victory';
      const matchPart = note.split('·')[0]?.trim() || 'Tournament Victory';
      const rankMatch = note.match(/Rank\s*#?(\d+)/i);
      const killsMatch = note.match(/(\d+)\s*Kills?/i);
      list.push({
        id: tx.id,
        label: `${matchPart.slice(0, 26)} (৳${Number(tx.amount || 0).toLocaleString()})`,
        badge: rankMatch && rankMatch[1] === '1' ? 'CHAMPION #1' : 'MATCH MVP',
        matchTitle: matchPart.slice(0, 34).toUpperCase(),
        prizeAmount: Number(tx.amount || 0),
        stat1Label: 'RANK',
        stat1Value: rankMatch ? `#${rankMatch[1]}` : 'WIN',
        stat2Label: 'KILLS',
        stat2Value: killsMatch ? killsMatch[1] : String(profile.kills || 0),
        stat3Label: 'COINS',
        stat3Value: String(profile.coins || 0),
      });
    }

    return list;
  }, [transactions, profile.totalEarned, profile.matchesPlayed, profile.wins, profile.kills, profile.coins]);

  const activeOption = useMemo(
    () => options.find((o) => o.id === selectedOptionId) || options[0],
    [options, selectedOptionId]
  );

  const activeTheme = useMemo(
    () => POSTER_THEMES.find((t) => t.id === themeId) || POSTER_THEMES[0],
    [themeId]
  );

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const render = async () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      setRendering(true);
      const W = 1080;
      const H = 1350;
      canvas.width = W;
      canvas.height = H;

      // 1. Background gradient
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, activeTheme.bgTop);
      bg.addColorStop(0.55, activeTheme.bgMid);
      bg.addColorStop(1, activeTheme.bgBot);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // 2. Subtle grid
      ctx.strokeStyle = activeTheme.gridColor;
      ctx.lineWidth = 1.5;
      for (let x = 0; x < W; x += 60) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = 0; y < H; y += 60) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }

      // 3. Radial spotlight glow behind avatar
      const spot = ctx.createRadialGradient(W / 2, 410, 40, W / 2, 410, 480);
      spot.addColorStop(0, `${activeTheme.accent}55`);
      spot.addColorStop(0.55, `${activeTheme.accent}18`);
      spot.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = spot;
      ctx.fillRect(0, 0, W, H);

      // 4. Outer esports frame border
      drawRoundedRect(ctx, 42, 42, W - 84, H - 84, 38);
      ctx.strokeStyle = `${activeTheme.accent}88`;
      ctx.lineWidth = 3;
      ctx.stroke();

      // Corner bracket accents
      ctx.strokeStyle = activeTheme.accentSoft;
      ctx.lineWidth = 6;
      const bLen = 58;
      // TL
      ctx.beginPath();
      ctx.moveTo(42, 42 + bLen);
      ctx.lineTo(42, 42);
      ctx.lineTo(42 + bLen, 42);
      ctx.stroke();
      // TR
      ctx.beginPath();
      ctx.moveTo(W - 42 - bLen, 42);
      ctx.lineTo(W - 42, 42);
      ctx.lineTo(W - 42, 42 + bLen);
      ctx.stroke();
      // BL
      ctx.beginPath();
      ctx.moveTo(42, H - 42 - bLen);
      ctx.lineTo(42, H - 42);
      ctx.lineTo(42 + bLen, H - 42);
      ctx.stroke();
      // BR
      ctx.beginPath();
      ctx.moveTo(W - 42 - bLen, H - 42);
      ctx.lineTo(W - 42, H - 42);
      ctx.lineTo(W - 42, H - 42 - bLen);
      ctx.stroke();

      // 5. Header Brand
      ctx.textAlign = 'center';
      ctx.fillStyle = activeTheme.accentSoft;
      ctx.font = '800 34px "Rajdhani", system-ui, sans-serif';
      ctx.fillText(appTitle.toUpperCase().slice(0, 20), W / 2, 128);

      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.font = '600 20px system-ui, sans-serif';
      ctx.fillText('OFFICIAL ESPORTS WINNER CARD', W / 2, 162);

      // 6. Badge Pill
      drawRoundedRect(ctx, W / 2 - 190, 194, 380, 56, 28);
      ctx.fillStyle = `${activeTheme.accent}28`;
      ctx.fill();
      ctx.strokeStyle = activeTheme.accent;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = activeTheme.accentSoft;
      ctx.font = '800 26px system-ui, sans-serif';
      ctx.fillText(activeOption.badge, W / 2, 232);

      // 7. Avatar Ring + Avatar Image (with fallback monogram)
      const cx = W / 2;
      const cy = 420;
      const outerR = 148;
      const innerR = 132;

      const ringGrad = ctx.createLinearGradient(cx - outerR, cy - outerR, cx + outerR, cy + outerR);
      activeTheme.ringStops.forEach((c, idx) => {
        ringGrad.addColorStop(idx / (activeTheme.ringStops.length - 1), c);
      });
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.fillStyle = ringGrad;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, innerR + 6, 0, Math.PI * 2);
      ctx.fillStyle = '#050807';
      ctx.fill();

      let loadedAvatar: HTMLImageElement | null = null;
      if (profile.photoURL) {
        loadedAvatar = await loadImageSafe(profile.photoURL);
      }
      if (cancelled) return;

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();

      if (loadedAvatar) {
        const iw = loadedAvatar.naturalWidth || 1;
        const ih = loadedAvatar.naturalHeight || 1;
        const scale = Math.max((innerR * 2) / iw, (innerR * 2) / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        ctx.drawImage(loadedAvatar, cx - dw / 2, cy - dh / 2, dw, dh);
      } else {
        const fallGrad = ctx.createLinearGradient(cx - innerR, cy - innerR, cx + innerR, cy + innerR);
        fallGrad.addColorStop(0, activeTheme.accentDark);
        fallGrad.addColorStop(1, '#050807');
        ctx.fillStyle = fallGrad;
        ctx.fillRect(cx - innerR, cy - innerR, innerR * 2, innerR * 2);
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 96px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const initials = (profile.displayName || 'FF').slice(0, 2).toUpperCase();
        ctx.fillText(initials, cx, cy + 4);
        ctx.textBaseline = 'alphabetic';
      }
      ctx.restore();

      // 8. Player Name + Verified badge + Code
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 62px system-ui, sans-serif';
      const displayName = (profile.displayName || 'Champion').slice(0, 18);
      ctx.fillText(displayName, W / 2, 650);

      if (profile.isVerified) {
        ctx.fillStyle = profile.verifiedType === 'creator' ? '#fbbf24' : '#38bdf8';
        ctx.font = '700 24px system-ui, sans-serif';
        ctx.fillText(
          profile.verifiedType === 'creator' ? '✔ VERIFIED CREATOR' : '✔ VERIFIED PLAYER',
          W / 2,
          692
        );
      }

      ctx.fillStyle = activeTheme.accentSoft;
      ctx.font = '700 26px system-ui, sans-serif';
      const subIdLine = `${profile.playerCode}${profile.ffIgn ? `  •  IGN: ${profile.ffIgn}` : ''}`;
      ctx.fillText(subIdLine.slice(0, 38), W / 2, profile.isVerified ? 732 : 700);

      // 9. Match Title / Tagline
      ctx.fillStyle = 'rgba(255,255,255,0.68)';
      ctx.font = '700 24px system-ui, sans-serif';
      ctx.fillText(activeOption.matchTitle, W / 2, 792);

      // 10. Big Prize Box
      drawRoundedRect(ctx, 110, 824, W - 220, 178, 30);
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fill();
      ctx.strokeStyle = `${activeTheme.accent}aa`;
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.font = '700 24px system-ui, sans-serif';
      ctx.fillText(activeOption.id === 'career' ? 'TOTAL PRIZE EARNED' : 'PRIZE WON', W / 2, 876);

      ctx.fillStyle = activeTheme.accentSoft;
      ctx.font = '900 84px system-ui, sans-serif';
      ctx.fillText(`৳${activeOption.prizeAmount.toLocaleString()} BDT`, W / 2, 964);

      // 11. 3-Column Stat Boxes
      const stats = [
        { label: activeOption.stat1Label, value: activeOption.stat1Value },
        { label: activeOption.stat2Label, value: activeOption.stat2Value },
        { label: activeOption.stat3Label, value: activeOption.stat3Value },
      ];
      const boxW = 264;
      const gap = 34;
      const startX = (W - (boxW * 3 + gap * 2)) / 2;
      stats.forEach((st, idx) => {
        const bx = startX + idx * (boxW + gap);
        const by = 1038;
        drawRoundedRect(ctx, bx, by, boxW, 138, 24);
        ctx.fillStyle = 'rgba(255,255,255,0.045)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.font = '700 20px system-ui, sans-serif';
        ctx.fillText(st.label, bx + boxW / 2, by + 48);

        ctx.fillStyle = '#ffffff';
        ctx.font = '900 50px system-ui, sans-serif';
        ctx.fillText(st.value, bx + boxW / 2, by + 106);
      });

      // 12. Footer tagline
      ctx.fillStyle = activeTheme.accent;
      ctx.font = '800 24px system-ui, sans-serif';
      ctx.fillText((tagline.trim() || 'BOOYAH CHAMPION').toUpperCase().slice(0, 38), W / 2, 1236);

      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.font = '600 18px system-ui, sans-serif';
      ctx.fillText(`Play & Win Daily • ${appTitle.toUpperCase()}`, W / 2, 1274);

      setRendering(false);
    };

    void render();
    return () => {
      cancelled = true;
    };
  }, [open, activeTheme, activeOption, profile, tagline, appTitle]);

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `mvp-poster-${profile.playerCode}.png`;
      link.href = dataUrl;
      link.click();
      playSound('success');
      setStatusMsg('পোস্টার PNG ডাউনলোড হয়েছে!');
    } catch {
      playSound('error');
      setStatusMsg('ডাউনলোড করা যায়নি। আবার চেষ্টা করুন।');
    }
  };

  const handleShare = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (!blob) {
        handleDownload();
        return;
      }
      const file = new File([blob], `mvp-poster-${profile.playerCode}.png`, {
        type: 'image/png',
      });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `${profile.displayName} — MVP Winner Poster`,
          text: `${profile.displayName} (${profile.playerCode}) won ৳${activeOption.prizeAmount.toLocaleString()} on ${appTitle}!`,
          files: [file],
        });
        playSound('success');
        setStatusMsg('শেয়ার সফল হয়েছে!');
      } else {
        handleDownload();
      }
    } catch {
      // User cancelled share dialog or unsupported
    }
  };

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[90] bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#070b0a] border border-emerald-500/35 shadow-[0_24px_80px_rgba(0,0,0,0.92)] overflow-hidden max-h-[92dvh] flex flex-col"
      >
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300 shrink-0">
              <Trophy className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-white truncate">
                MVP Winner Poster Generator
              </h2>
              <p className="text-[11px] text-emerald-200/60 truncate">
                Story-ready HD Esports Poster (1080×1350)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-emerald-200/70 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {/* Live Poster Preview */}
          <div className="relative mx-auto max-w-[280px] rounded-2xl overflow-hidden border border-white/15 bg-black shadow-[0_12px_40px_rgba(0,0,0,0.8)]">
            <canvas ref={canvasRef} className="w-full h-auto block" />
            {rendering && (
              <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                <Loader2 className="w-6 h-6 text-emerald-400 animate-spin" />
              </div>
            )}
          </div>

          {/* Match / Career selector */}
          <label className="block space-y-1">
            <span className="text-xs font-bold text-emerald-100/85">Select Victory / Card</span>
            <select
              value={selectedOptionId}
              onChange={(e) => setSelectedOptionId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#040807] border border-white/15 text-xs text-white focus:outline-none focus:border-emerald-400"
            >
              {options.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {/* Theme Picker */}
          <div className="space-y-1.5">
            <div className="text-xs font-bold text-emerald-100/85 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
              <span>Poster Theme</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {POSTER_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    playSound('click');
                    setThemeId(t.id);
                  }}
                  className={`py-2 px-2 rounded-xl text-[11px] font-bold cursor-pointer border transition-colors ${
                    themeId === t.id
                      ? 'bg-emerald-500/20 border-emerald-400 text-white'
                      : 'bg-white/[0.04] border-white/10 text-white/65 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Custom Tagline */}
          <label className="block space-y-1">
            <span className="text-xs font-bold text-emerald-100/85">Custom Footer Tagline</span>
            <input
              type="text"
              maxLength={36}
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="BOOYAH CHAMPION • UNSTOPPABLE"
              className="w-full px-3 py-2.5 rounded-xl bg-[#040807] border border-white/15 text-xs text-white uppercase focus:outline-none focus:border-emerald-400"
            />
          </label>

          {statusMsg && (
            <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-xs text-emerald-200 text-center font-semibold">
              {statusMsg}
            </div>
          )}

          {/* Action Buttons */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownload}
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#040807] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download PNG</span>
            </button>
            <button
              type="button"
              onClick={() => void handleShare()}
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Share2 className="w-4 h-4 text-emerald-400" />
              <span>Share Story</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
