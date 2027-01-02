import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Facebook, Loader2, MessageCircle, Music2, Share2, Sparkles, Trophy, X } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { playSound } from '../lib/sound';
import { TransactionRecord, UserProfile } from '../lib/types';

type PosterThemeId = 'gold' | 'emerald' | 'crimson' | 'violet';

interface PosterTheme {
  id: PosterThemeId;
  label: string;
  bgTop: string;
  bgMid: string;
  bgBot: string;
  accent: string;
  accent2: string;
  accentSoft: string;
  accentDark: string;
  ringStops: string[];
  rayColor: string;
  swatch: string;
}

const POSTER_THEMES: PosterTheme[] = [
  {
    id: 'gold',
    label: 'Champion Gold',
    bgTop: '#261a05',
    bgMid: '#0d0904',
    bgBot: '#040302',
    accent: '#f59e0b',
    accent2: '#ef4444',
    accentSoft: '#fef08a',
    accentDark: '#78350f',
    ringStops: ['#fef08a', '#f59e0b', '#ea580c', '#fef08a'],
    rayColor: 'rgba(245,158,11,0.12)',
    swatch: 'from-amber-400 to-orange-500',
  },
  {
    id: 'emerald',
    label: 'Cyber Emerald',
    bgTop: '#05291f',
    bgMid: '#04100c',
    bgBot: '#020504',
    accent: '#10b981',
    accent2: '#06b6d4',
    accentSoft: '#a7f3d0',
    accentDark: '#064e3b',
    ringStops: ['#6ee7b7', '#10b981', '#22d3ee', '#fef08a'],
    rayColor: 'rgba(16,185,129,0.13)',
    swatch: 'from-emerald-400 to-cyan-400',
  },
  {
    id: 'crimson',
    label: 'Inferno Red',
    bgTop: '#310710',
    bgMid: '#120407',
    bgBot: '#050203',
    accent: '#f43f5e',
    accent2: '#f97316',
    accentSoft: '#fecdd3',
    accentDark: '#881337',
    ringStops: ['#fda4af', '#f43f5e', '#f97316', '#fde047'],
    rayColor: 'rgba(244,63,94,0.13)',
    swatch: 'from-rose-500 to-orange-400',
  },
  {
    id: 'violet',
    label: 'Neon Royal',
    bgTop: '#1d0a3b',
    bgMid: '#090418',
    bgBot: '#03020a',
    accent: '#a855f7',
    accent2: '#22d3ee',
    accentSoft: '#e9d5ff',
    accentDark: '#4c1d95',
    ringStops: ['#22d3ee', '#a855f7', '#ec4899', '#22d3ee'],
    rayColor: 'rgba(168,85,247,0.14)',
    swatch: 'from-purple-500 to-cyan-400',
  },
];

interface PosterOption {
  id: string;
  label: string;
  badge: string;
  matchTitle: string;
  prizeAmount: number;
  isRankOne: boolean;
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

function drawHexagon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const angle = (Math.PI / 3) * i - Math.PI / 2;
    const x = cx + r * Math.cos(angle);
    const y = cy + r * Math.sin(angle);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawCrown(ctx: CanvasRenderingContext2D, cx: number, cy: number, scale: number, color: string) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.moveTo(-42, 22);
  ctx.lineTo(-48, -16);
  ctx.lineTo(-20, 4);
  ctx.lineTo(0, -32);
  ctx.lineTo(20, 4);
  ctx.lineTo(48, -16);
  ctx.lineTo(42, 22);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 18;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.restore();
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
  appLogoUrl,
  onClose,
}: {
  open: boolean;
  profile: UserProfile;
  transactions: TransactionRecord[];
  appTitle?: string;
  appLogoUrl?: string;
  onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [themeId, setThemeId] = useState<PosterThemeId>('gold');
  const [selectedOptionId, setSelectedOptionId] = useState<string>('career');
  const [tagline, setTagline] = useState('BOOYAH CHAMPION • UNSTOPPABLE');
  const [rendering, setRendering] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  const options = useMemo<PosterOption[]>(() => {
    const winTxs = transactions
      .filter((t) => t.type === 'win_payout' && t.status === 'approved')
      .slice(0, 6);

    const list: PosterOption[] = [
      {
        id: 'career',
        label: 'Career MVP Card',
        badge: 'ARENA MVP LEGEND',
        matchTitle: 'ALL-TIME CHAMPION RECORD',
        prizeAmount: Number(profile.totalEarned || 0),
        isRankOne: true,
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
      const isOne = !rankMatch || rankMatch[1] === '1';
      list.push({
        id: tx.id,
        label: `${matchPart.slice(0, 26)} (৳${Number(tx.amount || 0).toLocaleString()})`,
        badge: isOne ? 'BOOYAH CHAMPION #1' : `TOP FINISHER #${rankMatch?.[1]}`,
        matchTitle: matchPart.slice(0, 34).toUpperCase(),
        prizeAmount: Number(tx.amount || 0),
        isRankOne: isOne,
        stat1Label: 'RANK',
        stat1Value: rankMatch ? `#${rankMatch[1]}` : '#1',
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

      const [loadedLogo, loadedAvatar] = await Promise.all([
        appLogoUrl ? loadImageSafe(appLogoUrl) : Promise.resolve(null),
        profile.photoURL ? loadImageSafe(profile.photoURL) : Promise.resolve(null),
      ]);
      if (cancelled) return;

      // 1. Deep Atmospheric Gradient Base
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, activeTheme.bgTop);
      bg.addColorStop(0.5, activeTheme.bgMid);
      bg.addColorStop(1, activeTheme.bgBot);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // 2. Diagonal Broadcast Light Beams
      ctx.save();
      for (let i = -3; i < 6; i += 1) {
        ctx.fillStyle = i % 2 === 0 ? activeTheme.rayColor : 'rgba(255,255,255,0.02)';
        ctx.beginPath();
        ctx.moveTo(i * 220, 0);
        ctx.lineTo(i * 220 + 95, 0);
        ctx.lineTo(i * 220 - 260, H);
        ctx.lineTo(i * 220 - 355, H);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // 3. Subtle Dotted Halftone Matrix
      ctx.fillStyle = 'rgba(255,255,255,0.045)';
      for (let x = 36; x < W; x += 36) {
        for (let y = 36; y < H; y += 36) {
          ctx.beginPath();
          ctx.arc(x, y, 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 4. Dual Radial Spotlights
      const topGlow = ctx.createRadialGradient(W / 2, 430, 30, W / 2, 430, 520);
      topGlow.addColorStop(0, `${activeTheme.accent}66`);
      topGlow.addColorStop(0.45, `${activeTheme.accent2}22`);
      topGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = topGlow;
      ctx.fillRect(0, 0, W, H);

      const bottomGlow = ctx.createRadialGradient(W / 2, 1180, 20, W / 2, 1180, 460);
      bottomGlow.addColorStop(0, `${activeTheme.accent2}2e`);
      bottomGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = bottomGlow;
      ctx.fillRect(0, 0, W, H);

      // 5. Outer Metallic Frame + Inner Tech Border
      drawRoundedRect(ctx, 36, 36, W - 72, H - 72, 42);
      const frameGrad = ctx.createLinearGradient(0, 0, W, H);
      frameGrad.addColorStop(0, activeTheme.accentSoft);
      frameGrad.addColorStop(0.35, activeTheme.accent);
      frameGrad.addColorStop(0.7, activeTheme.accent2);
      frameGrad.addColorStop(1, activeTheme.accentSoft);
      ctx.strokeStyle = frameGrad;
      ctx.lineWidth = 5;
      ctx.stroke();

      drawRoundedRect(ctx, 56, 56, W - 112, H - 112, 30);
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Corner Tech Brackets
      ctx.strokeStyle = activeTheme.accentSoft;
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      const cOff = 36;
      const cLen = 74;
      [
        [[cOff, cOff + cLen], [cOff, cOff], [cOff + cLen, cOff]],
        [[W - cOff - cLen, cOff], [W - cOff, cOff], [W - cOff, cOff + cLen]],
        [[cOff, H - cOff - cLen], [cOff, H - cOff], [cOff + cLen, H - cOff]],
        [[W - cOff - cLen, H - cOff], [W - cOff, H - cOff], [W - cOff, H - cOff - cLen]],
      ].forEach(([p1, p2, p3]) => {
        ctx.beginPath();
        ctx.moveTo(p1[0], p1[1]);
        ctx.lineTo(p2[0], p2[1]);
        ctx.lineTo(p3[0], p3[1]);
        ctx.stroke();
      });

      // 6. Top App Branding Header with OFFICIAL APP LOGO + APP NAME
      const cleanAppName = (appTitle || 'FF TOUR').toUpperCase().slice(0, 18);
      drawRoundedRect(ctx, 96, 86, W - 192, 92, 26);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fill();
      ctx.strokeStyle = `${activeTheme.accent}66`;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Draw circular logo emblem on left of header pill
      const logoCx = 148;
      const logoCy = 132;
      ctx.save();
      ctx.beginPath();
      ctx.arc(logoCx, logoCy, 32, 0, Math.PI * 2);
      ctx.fillStyle = activeTheme.accentDark;
      ctx.fill();
      ctx.strokeStyle = activeTheme.accentSoft;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.clip();
      if (loadedLogo) {
        const lw = loadedLogo.naturalWidth || 1;
        const lh = loadedLogo.naturalHeight || 1;
        const sc = Math.max(64 / lw, 64 / lh);
        ctx.drawImage(loadedLogo, logoCx - (lw * sc) / 2, logoCy - (lh * sc) / 2, lw * sc, lh * sc);
      } else {
        ctx.fillStyle = activeTheme.accentSoft;
        ctx.font = '900 24px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(cleanAppName.slice(0, 2), logoCx, logoCy + 1);
      }
      ctx.restore();

      // App Name + Subtitle
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 34px "Rajdhani", system-ui, sans-serif';
      ctx.fillText(cleanAppName, 198, 129);
      ctx.fillStyle = activeTheme.accentSoft;
      ctx.font = '700 18px system-ui, sans-serif';
      ctx.fillText('OFFICIAL ESPORTS ARENA • WINNER EDITION', 198, 157);

      // Live Verified Seal on right side of header
      drawRoundedRect(ctx, W - 260, 108, 146, 48, 24);
      ctx.fillStyle = `${activeTheme.accent}2e`;
      ctx.fill();
      ctx.strokeStyle = activeTheme.accent;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = activeTheme.accentSoft;
      ctx.font = '800 18px system-ui, sans-serif';
      ctx.fillText('★ OFFICIAL', W - 187, 138);

      // 7. Tilted Esports Championship Ribbon
      ctx.save();
      ctx.translate(W / 2, 232);
      ctx.rotate(-0.025);
      drawRoundedRect(ctx, -235, -30, 470, 60, 18);
      const ribGrad = ctx.createLinearGradient(-235, 0, 235, 0);
      ribGrad.addColorStop(0, activeTheme.accent2);
      ribGrad.addColorStop(0.5, activeTheme.accent);
      ribGrad.addColorStop(1, activeTheme.accent2);
      ctx.fillStyle = ribGrad;
      ctx.shadowColor = activeTheme.accent;
      ctx.shadowBlur = 24;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#050505';
      ctx.font = '900 26px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(activeOption.badge, 0, 9);
      ctx.restore();

      // 8. Hexagonal Esports Shield Avatar + Floating Crown
      const cx = W / 2;
      const cy = 445;

      if (activeOption.isRankOne) {
        drawCrown(ctx, cx, cy - 178, 0.92, activeTheme.accentSoft);
      }

      // Outer Energy Rings
      ctx.save();
      drawHexagon(ctx, cx, cy, 166);
      const hexGrad = ctx.createLinearGradient(cx - 166, cy - 166, cx + 166, cy + 166);
      activeTheme.ringStops.forEach((c, idx) => {
        hexGrad.addColorStop(idx / (activeTheme.ringStops.length - 1), c);
      });
      ctx.strokeStyle = hexGrad;
      ctx.lineWidth = 4;
      ctx.stroke();

      drawHexagon(ctx, cx, cy, 152);
      ctx.fillStyle = hexGrad;
      ctx.shadowColor = activeTheme.accent;
      ctx.shadowBlur = 32;
      ctx.fill();
      ctx.shadowBlur = 0;

      drawHexagon(ctx, cx, cy, 138);
      ctx.fillStyle = '#050708';
      ctx.fill();
      ctx.clip();

      if (loadedAvatar) {
        const iw = loadedAvatar.naturalWidth || 1;
        const ih = loadedAvatar.naturalHeight || 1;
        const scale = Math.max(280 / iw, 280 / ih);
        ctx.drawImage(
          loadedAvatar,
          cx - (iw * scale) / 2,
          cy - (ih * scale) / 2,
          iw * scale,
          ih * scale
        );
      } else {
        const fallGrad = ctx.createLinearGradient(cx - 140, cy - 140, cx + 140, cy + 140);
        fallGrad.addColorStop(0, activeTheme.accentDark);
        fallGrad.addColorStop(1, '#050708');
        ctx.fillStyle = fallGrad;
        ctx.fillRect(cx - 140, cy - 140, 280, 280);
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 96px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText((profile.displayName || 'FF').slice(0, 2).toUpperCase(), cx, cy + 6);
        ctx.textBaseline = 'alphabetic';
      }
      ctx.restore();

      // 9. Player Nameplate & Verified Status
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = 'rgba(0,0,0,0.8)';
      ctx.shadowBlur = 16;
      ctx.font = '900 66px system-ui, sans-serif';
      ctx.fillText((profile.displayName || 'Champion').slice(0, 18), W / 2, 668);
      ctx.shadowBlur = 0;

      // Divider wing lines around player ID
      const idLine = `${profile.playerCode}${profile.ffIgn ? `  •  IGN: ${profile.ffIgn}` : ''}`.slice(0, 38);
      ctx.fillStyle = activeTheme.accentSoft;
      ctx.font = '800 25px system-ui, sans-serif';
      ctx.fillText(idLine, W / 2, 712);

      if (profile.isVerified) {
        drawRoundedRect(ctx, W / 2 - 140, 730, 280, 38, 19);
        ctx.fillStyle = profile.verifiedType === 'creator' ? 'rgba(245,158,11,0.2)' : 'rgba(56,189,248,0.2)';
        ctx.fill();
        ctx.strokeStyle = profile.verifiedType === 'creator' ? '#fbbf24' : '#38bdf8';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = profile.verifiedType === 'creator' ? '#fde68a' : '#bae6fd';
        ctx.font = '800 18px system-ui, sans-serif';
        ctx.fillText(
          profile.verifiedType === 'creator' ? '✔ VERIFIED CREATOR' : '✔ VERIFIED PLAYER',
          W / 2,
          756
        );
      }

      // 10. Match Title Plaque
      const matchY = profile.isVerified ? 802 : 776;
      ctx.strokeStyle = `${activeTheme.accent}66`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(150, matchY - 9);
      ctx.lineTo(290, matchY - 9);
      ctx.moveTo(W - 290, matchY - 9);
      ctx.lineTo(W - 150, matchY - 9);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.78)';
      ctx.font = '800 23px system-ui, sans-serif';
      ctx.fillText(activeOption.matchTitle, W / 2, matchY);

      // 11. Metallic Hero Prize Card
      drawRoundedRect(ctx, 102, 830, W - 204, 182, 30);
      const prizeCardGrad = ctx.createLinearGradient(102, 830, W - 102, 1012);
      prizeCardGrad.addColorStop(0, `${activeTheme.accent}2c`);
      prizeCardGrad.addColorStop(0.5, 'rgba(0,0,0,0.65)');
      prizeCardGrad.addColorStop(1, `${activeTheme.accent2}2c`);
      ctx.fillStyle = prizeCardGrad;
      ctx.fill();
      ctx.strokeStyle = activeTheme.accent;
      ctx.lineWidth = 3.5;
      ctx.stroke();

      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.font = '800 22px system-ui, sans-serif';
      ctx.fillText(activeOption.id === 'career' ? 'TOTAL PRIZE EARNED' : 'CHAMPION PRIZE WON', W / 2, 878);

      const prizeGrad = ctx.createLinearGradient(W / 2 - 220, 900, W / 2 + 220, 980);
      prizeGrad.addColorStop(0, '#ffffff');
      prizeGrad.addColorStop(0.45, activeTheme.accentSoft);
      prizeGrad.addColorStop(1, activeTheme.accent);
      ctx.fillStyle = prizeGrad;
      ctx.font = '900 88px system-ui, sans-serif';
      ctx.fillText(`৳${activeOption.prizeAmount.toLocaleString()} BDT`, W / 2, 968);

      // 12. 3-Column Tactical Stat Deck
      const stats = [
        { label: activeOption.stat1Label, value: activeOption.stat1Value },
        { label: activeOption.stat2Label, value: activeOption.stat2Value },
        { label: activeOption.stat3Label, value: activeOption.stat3Value },
      ];
      const boxW = 272;
      const gap = 30;
      const startX = (W - (boxW * 3 + gap * 2)) / 2;
      stats.forEach((st, idx) => {
        const bx = startX + idx * (boxW + gap);
        const by = 1044;
        drawRoundedRect(ctx, bx, by, boxW, 134, 24);
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.fill();
        ctx.strokeStyle = `${activeTheme.accent}55`;
        ctx.lineWidth = 2;
        ctx.stroke();

        // Top accent bar inside each stat card
        drawRoundedRect(ctx, bx + boxW / 2 - 34, by, 68, 5, 3);
        ctx.fillStyle = idx === 1 ? activeTheme.accentSoft : activeTheme.accent;
        ctx.fill();

        ctx.fillStyle = 'rgba(255,255,255,0.58)';
        ctx.font = '800 19px system-ui, sans-serif';
        ctx.fillText(st.label, bx + boxW / 2, by + 48);

        ctx.fillStyle = '#ffffff';
        ctx.font = '900 52px system-ui, sans-serif';
        ctx.fillText(st.value, bx + boxW / 2, by + 106);
      });

      // 13. Footer Tagline & Official App Watermark Strip
      ctx.fillStyle = activeTheme.accentSoft;
      ctx.font = '900 24px system-ui, sans-serif';
      ctx.fillText((tagline.trim() || 'BOOYAH CHAMPION').toUpperCase().slice(0, 38), W / 2, 1228);

      // Decorative footer barcode-style bar + date + app mark
      const dateStr = new Date().toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.font = '700 18px system-ui, sans-serif';
      ctx.fillText(`${cleanAppName}  •  ${dateStr}  •  VERIFIED RESULT CARD`, W / 2, 1272);

      setRendering(false);
    };

    void render();
    return () => {
      cancelled = true;
    };
  }, [open, activeTheme, activeOption, profile, tagline, appTitle, appLogoUrl]);

  const posterFileName = `mvp-poster-${profile.playerCode || 'ff-tour'}.png`;

  const getPosterBlob = (): Promise<Blob | null> =>
    new Promise((resolve) => {
      const canvas = canvasRef.current;
      if (!canvas) return resolve(null);
      try {
        canvas.toBlob((b) => resolve(b), 'image/png');
      } catch {
        resolve(null);
      }
    });

  const triggerAnchorDownload = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = posterFileName;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const handleDownload = async () => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      const blob = await getPosterBlob();
      if (!blob) throw new Error('no-blob');
      // Native app: anchor downloads are often ignored in WebView, so use
      // the system share sheet (Save / gallery apps appear there).
      if (Capacitor.isNativePlatform()) {
        const file = new File([blob], posterFileName, { type: 'image/png' });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({ title: 'MVP Winner Poster', files: [file] });
          setStatusMsg('সেভ করার অপশন থেকে পোস্টারটি সেভ করুন।');
          return;
        }
      }
      triggerAnchorDownload(blob);
      playSound('success');
      setStatusMsg('পোস্টার HD PNG ডাউনলোড হয়েছে!');
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      // Last fallback: open the image so user can long-press save.
      try {
        const canvas = canvasRef.current;
        const dataUrl = canvas?.toDataURL('image/png');
        if (dataUrl) window.open(dataUrl, '_blank');
        setStatusMsg('ছবিটি খুলেছে — লং প্রেস করে সেভ করুন।');
      } catch {
        playSound('error');
        setStatusMsg('ডাউনলোড করা যায়নি। আবার চেষ্টা করুন।');
      }
    } finally {
      setBusyAction(false);
    }
  };

  const shareText = `${profile.displayName} (${profile.playerCode}) won ৳${activeOption.prizeAmount.toLocaleString()} on ${appTitle}! 🏆`;

  const shareTo = async (target: 'whatsapp' | 'facebook' | 'tiktok' | 'system') => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      const blob = await getPosterBlob();
      if (!blob) throw new Error('no-blob');
      const file = new File([blob], posterFileName, { type: 'image/png' });
      // Preferred: native/Web Share with the actual image file — the OS
      // sheet lists WhatsApp Status, Facebook Story, TikTok etc.
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: `${profile.displayName} — MVP Winner Poster`, text: shareText, files: [file] });
        playSound('success');
        setStatusMsg('শেয়ার সফল হয়েছে!');
        setShareOpen(false);
        return;
      }
      // Fallback: download the poster, then open the target app/site.
      triggerAnchorDownload(blob);
      const urls: Record<string, string> = {
        whatsapp: `https://wa.me/?text=${encodeURIComponent(shareText)}`,
        facebook: `https://www.facebook.com/sharer/sharer.php?quote=${encodeURIComponent(shareText)}`,
        tiktok: 'https://www.tiktok.com/upload',
        system: '',
      };
      if (urls[target]) window.open(urls[target], '_blank');
      setStatusMsg('পোস্টার ডাউনলোড হয়েছে — এখন অ্যাপে গিয়ে স্টোরিতে ছবিটি সিলেক্ট করুন।');
      setShareOpen(false);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setStatusMsg('শেয়ার করা যায়নি। Download করে নিজে স্টোরি দিন।');
      }
    } finally {
      setBusyAction(false);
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
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#070b0a] border border-slate-200 dark:border-amber-500/35 shadow-[0_24px_80px_rgba(0,0,0,0.65)] overflow-hidden max-h-[92dvh] flex flex-col"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-500 dark:text-amber-300 shrink-0">
              <Trophy className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                MVP Winner Poster Studio
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-emerald-200/60 truncate">
                Official Logo &amp; HD Esports Broadcast Card
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-slate-500 dark:text-emerald-200/70 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {/* Live Poster Preview */}
          <div className="relative mx-auto max-w-[290px] rounded-2xl overflow-hidden border border-slate-300 dark:border-white/20 bg-black shadow-[0_14px_45px_rgba(0,0,0,0.6)]">
            <canvas ref={canvasRef} className="w-full h-auto block" />
            {rendering && (
              <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                <Loader2 className="w-6 h-6 text-amber-400 animate-spin" />
              </div>
            )}
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-emerald-100/85">
              Select Victory / Card
            </span>
            <select
              value={selectedOptionId}
              onChange={(e) => setSelectedOptionId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#040807] border border-slate-300 dark:border-white/15 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-400"
            >
              {options.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {/* 4-Theme Swatch Picker */}
          <div className="space-y-1.5">
            <div className="text-xs font-bold text-slate-700 dark:text-emerald-100/85 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>Poster Theme</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {POSTER_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    playSound('click');
                    setThemeId(t.id);
                  }}
                  className={`py-2 px-3 rounded-xl text-[11px] font-bold cursor-pointer border transition-all flex items-center gap-2 ${
                    themeId === t.id
                      ? 'bg-emerald-500/15 border-emerald-500 text-slate-900 dark:text-white'
                      : 'bg-slate-50 dark:bg-white/[0.04] border-slate-200 dark:border-white/10 text-slate-600 dark:text-white/70'
                  }`}
                >
                  <span className={`w-4 h-4 rounded-full bg-gradient-to-br ${t.swatch} shrink-0`} />
                  <span className="truncate">{t.label}</span>
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-emerald-100/85">
              Custom Tagline
            </span>
            <input
              type="text"
              maxLength={36}
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="BOOYAH CHAMPION • UNSTOPPABLE"
              className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#040807] border border-slate-300 dark:border-white/15 text-xs text-slate-900 dark:text-white uppercase focus:outline-none focus:border-emerald-400"
            />
          </label>

          {statusMsg && (
            <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-700 dark:text-emerald-200 text-center font-semibold">
              {statusMsg}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void handleDownload()} disabled={busyAction}
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download PNG</span>
            </button>
            <button
              type="button"
              onClick={() => setShareOpen((v) => !v)}
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-white/10 hover:opacity-90 border border-slate-800 dark:border-white/15 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Share2 className="w-4 h-4 text-emerald-400" />
              <span>Share Story</span>
            </button>
          </div>
          {shareOpen && (
            <div className="rounded-2xl border border-sky-400/40 bg-[#020d24] p-3 space-y-2 shadow-[0_18px_40px_-14px_rgba(14,165,233,0.8)]">
              <div className="text-xs font-extrabold text-white text-center">কোথায় স্টোরি দিবেন?</div>
              <div className="grid grid-cols-3 gap-2">
                <button type="button" disabled={busyAction} onClick={() => void shareTo('whatsapp')} className="min-h-[64px] rounded-xl bg-[#25D366]/15 border border-[#25D366]/50 text-white text-[11px] font-extrabold flex flex-col items-center justify-center gap-1 cursor-pointer disabled:opacity-50">
                  <MessageCircle className="w-5 h-5 text-[#25D366]" /> WhatsApp
                </button>
                <button type="button" disabled={busyAction} onClick={() => void shareTo('facebook')} className="min-h-[64px] rounded-xl bg-[#1877F2]/15 border border-[#1877F2]/50 text-white text-[11px] font-extrabold flex flex-col items-center justify-center gap-1 cursor-pointer disabled:opacity-50">
                  <Facebook className="w-5 h-5 text-[#4da3ff]" /> Facebook
                </button>
                <button type="button" disabled={busyAction} onClick={() => void shareTo('tiktok')} className="min-h-[64px] rounded-xl bg-white/[0.06] border border-white/25 text-white text-[11px] font-extrabold flex flex-col items-center justify-center gap-1 cursor-pointer disabled:opacity-50">
                  <Music2 className="w-5 h-5 text-white" /> TikTok
                </button>
              </div>
              <button type="button" disabled={busyAction} onClick={() => void shareTo('system')} className="w-full min-h-[42px] rounded-xl bg-gradient-to-r from-sky-500 to-blue-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50">
                <Share2 className="w-4 h-4" /> সব অ্যাপে শেয়ার (More Apps)
              </button>
              <p className="text-[10px] text-white/50 text-center">শেয়ার শিটে WhatsApp Status / Facebook Story / TikTok সিলেক্ট করুন।</p>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
