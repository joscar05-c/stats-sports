import type { FootballPlayerSeasonAverage, PlayerSeasonAverage } from '../types/database';
import {
  formatMoney,
  getLegMultiplier,
  type ParlayLeg,
  type SavedTicketStatus,
  type TicketCurrency,
} from '../services/parlayService';

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function downloadPlayerStatCard(avg: PlayerSeasonAverage) {
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 520;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const accent = avg.team_primary_color || '#f97316';

  // Background
  const bg = ctx.createLinearGradient(0, 0, 900, 520);
  bg.addColorStop(0, '#090d16');
  bg.addColorStop(1, '#131c2e');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 900, 520);

  // Subtle accent glow
  const glow = ctx.createRadialGradient(760, 100, 20, 760, 100, 380);
  glow.addColorStop(0, `${accent}44`);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 900, 520);

  // Header brand
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 18px system-ui, sans-serif';
  ctx.fillText('COURTVISION · TEMPORADA 2026-27', 48, 56);

  // Team badge
  ctx.fillStyle = accent;
  roundRect(ctx, 48, 86, 86, 36, 10);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 18px system-ui, sans-serif';
  ctx.fillText(avg.team_abbreviation ?? 'NBA', 68, 110);

  if (avg.position || avg.jersey_number) {
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillText(
      `#${avg.jersey_number ?? '-'} · ${avg.position ?? 'JUG'} · ${avg.gp} PJ`,
      150,
      110,
    );
  }

  // Player name
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 48px system-ui, sans-serif';
  ctx.fillText(avg.full_name, 48, 178);

  // Main stat boxes
  const mainStats = [
    { label: 'PTS / PJ', val: Number(avg.ppg ?? 0).toFixed(1) },
    { label: 'REB / PJ', val: Number(avg.rpg ?? 0).toFixed(1) },
    { label: 'AST / PJ', val: Number(avg.apg ?? 0).toFixed(1) },
    { label: 'TS%', val: avg.ts_pct != null ? `${Number(avg.ts_pct).toFixed(1)}%` : '-' },
  ];

  mainStats.forEach((st, idx) => {
    const x = 48 + idx * 204;
    const y = 225;
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    roundRect(ctx, x, y, 188, 132, 18);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText(st.label, x + 22, y + 36);

    ctx.fillStyle = idx === 0 ? '#fb923c' : '#f8fafc';
    ctx.font = '800 44px system-ui, sans-serif';
    ctx.fillText(st.val, x + 22, y + 98);
  });

  // Secondary shooting row
  const splits = [
    `FG: ${avg.fg_pct ?? '-'}%`,
    `3P: ${avg.tp_pct ?? '-'}%`,
    `TL: ${avg.ft_pct ?? '-'}%`,
    `eFG%: ${avg.efg_pct ?? '-'}%`,
    `DD: ${avg.double_doubles}`,
  ];
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 20px system-ui, sans-serif';
  ctx.fillText(splits.join('   ·   '), 48, 412);

  // Footer
  ctx.fillStyle = '#64748b';
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillText('Generado gratis con CourtVision Stats PWA', 48, 476);

  const link = document.createElement('a');
  link.download = `${avg.full_name.toLowerCase().replace(/\s+/g, '-')}-stats.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export function downloadCompareCard(a: PlayerSeasonAverage, b: PlayerSeasonAverage) {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 560;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const bg = ctx.createLinearGradient(0, 0, 960, 560);
  bg.addColorStop(0, '#090d16');
  bg.addColorStop(1, '#111827');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 960, 560);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('COURTVISION · CARA A CARA 2026-27', 480, 46);

  // Left & Right headers
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fb923c';
  ctx.font = '800 32px system-ui, sans-serif';
  ctx.fillText(a.full_name, 48, 102);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText(`${a.team_abbreviation ?? 'NBA'} · ${a.gp} PJ`, 48, 130);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 32px system-ui, sans-serif';
  ctx.fillText(b.full_name, 912, 102);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText(`${b.team_abbreviation ?? 'NBA'} · ${b.gp} PJ`, 912, 130);

  const metrics: Array<{ label: string; va: number; vb: number; suffix?: string }> = [
    { label: 'PUNTOS / PJ', va: Number(a.ppg ?? 0), vb: Number(b.ppg ?? 0) },
    { label: 'REBOTES / PJ', va: Number(a.rpg ?? 0), vb: Number(b.rpg ?? 0) },
    { label: 'ASISTENCIAS / PJ', va: Number(a.apg ?? 0), vb: Number(b.apg ?? 0) },
    { label: 'EFECTIVIDAD %', va: Number(a.fg_pct ?? 0), vb: Number(b.fg_pct ?? 0), suffix: '%' },
    { label: 'TRUE SHOOTING %', va: Number(a.ts_pct ?? 0), vb: Number(b.ts_pct ?? 0), suffix: '%' },
  ];

  metrics.forEach((m, idx) => {
    const y = 185 + idx * 66;
    const s = m.suffix ?? '';
    ctx.textAlign = 'left';
    ctx.fillStyle = m.va >= m.vb ? '#fb923c' : '#cbd5e1';
    ctx.font = '800 28px system-ui, sans-serif';
    ctx.fillText(`${m.va.toFixed(1)}${s}`, 48, y);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText(m.label, 480, y - 4);

    ctx.textAlign = 'right';
    ctx.fillStyle = m.vb >= m.va ? '#38bdf8' : '#cbd5e1';
    ctx.font = '800 28px system-ui, sans-serif';
    ctx.fillText(`${m.vb.toFixed(1)}${s}`, 912, y);

    // Divider
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(48, y + 18, 864, 1);
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748b';
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillText('CourtVision Stats — 100% Gratis · Web & Móvil', 480, 530);

  const link = document.createElement('a');
  link.download = `comparativa-${a.full_name.split(' ').pop()}-vs-${b.full_name.split(' ').pop()}.png`.toLowerCase();
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export function downloadParlayTicketCard(params: {
  title: string;
  legs: ParlayLeg[];
  currency: TicketCurrency;
  stake: number;
  totalOdds: number;
  combinedProbPct: number;
  potentialReturn: number;
  status?: SavedTicketStatus;
  settledReturn?: number;
}) {
  const shownLegs = params.legs.slice(0, 10);
  const rowH = 74;
  const headerH = 148;
  const footerH = 168;
  const width = 920;
  const height = headerH + shownLegs.length * rowH + footerH;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Background
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#090d16');
  bg.addColorStop(1, '#111622');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Top subtle border glow
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, 0, width, 4);

  // Header brand + date
  ctx.textAlign = 'left';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.fillText('COURTVISION · BOLETO DE ESTUDIO', 44, 48);

  // Status badge on top right
  const statusMap: Record<SavedTicketStatus, { label: string; bg: string; fg: string }> = {
    won: { label: 'GANADO', bg: 'rgba(16,185,129,0.2)', fg: '#34d399' },
    lost: { label: 'NO SALIÓ', bg: 'rgba(244,63,94,0.2)', fg: '#fb7185' },
    push: { label: 'REEMBOLSO', bg: 'rgba(148,163,184,0.2)', fg: '#cbd5e1' },
    pending: { label: 'EN ESTUDIO', bg: 'rgba(56,189,248,0.18)', fg: '#38bdf8' },
  };
  const st = statusMap[params.status ?? 'pending'];
  ctx.fillStyle = st.bg;
  roundRect(ctx, width - 204, 26, 160, 34, 8);
  ctx.fill();
  ctx.fillStyle = st.fg;
  ctx.font = '800 14px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(st.label, width - 124, 48);

  // Title
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 32px system-ui, sans-serif';
  const titleTxt =
    params.title.length > 36 ? `${params.title.slice(0, 35)}…` : params.title;
  ctx.fillText(titleTxt, 44, 96);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillText(
    `${params.legs.length} ${params.legs.length === 1 ? 'selección' : 'selecciones'} · Prob. conjunta ${params.combinedProbPct.toFixed(1)}% · Cuota ${params.totalOdds.toFixed(2)}x`,
    44,
    126,
  );

  // Legs rows
  shownLegs.forEach((leg, idx) => {
    const y = headerH + idx * rowH;
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    roundRect(ctx, 44, y, width - 88, rowH - 12, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Left status accent stripe
    const stripeColor =
      leg.status === 'won'
        ? '#34d399'
        : leg.status === 'lost'
          ? '#fb7185'
          : leg.status === 'live'
            ? '#fbbf24'
            : '#38bdf8';
    ctx.fillStyle = stripeColor;
    roundRect(ctx, 44, y, 5, rowH - 12, 3);
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 18px system-ui, sans-serif';
    const subj = `${leg.prop.subjectName} — ${leg.prop.pickLabel}`;
    ctx.fillText(subj.length > 48 ? `${subj.slice(0, 47)}…` : subj, 64, y + 27);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 14px system-ui, sans-serif';
    ctx.fillText(
      `${leg.matchupLabel} · ${leg.prop.marketLabel}${leg.statusLabel ? ` · ${leg.statusLabel}` : ''}`,
      64,
      y + 50,
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 20px system-ui, sans-serif';
    ctx.fillText(`${getLegMultiplier(leg).toFixed(2)}x`, width - 62, y + 28);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillText(`Conf. ${leg.prop.confidence}%`, width - 62, y + 49);
  });

  // Footer KPI summary
  const fy = headerH + shownLegs.length * rowH + 14;
  const kpis = [
    { label: 'CUOTA TOTAL', value: `${params.totalOdds.toFixed(2)}x`, color: '#38bdf8' },
    { label: 'PROB. CONJUNTA', value: `${params.combinedProbPct.toFixed(1)}%`, color: '#f8fafc' },
    { label: 'STAKE', value: formatMoney(params.stake, params.currency), color: '#f8fafc' },
    {
      label: params.status === 'won' ? 'RETORNO REAL' : 'RETORNO POTENCIAL',
      value: formatMoney(
        params.status === 'won' && params.settledReturn != null
          ? params.settledReturn
          : params.potentialReturn,
        params.currency,
      ),
      color: params.status === 'lost' ? '#fb7185' : '#34d399',
    },
  ];

  const boxW = (width - 88 - 36) / 4;
  kpis.forEach((k, idx) => {
    const x = 44 + idx * (boxW + 12);
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    roundRect(ctx, x, fy, boxW, 88, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillText(k.label, x + 16, fy + 30);

    ctx.fillStyle = k.color;
    ctx.font = '800 24px system-ui, sans-serif';
    ctx.fillText(k.value, x + 16, fy + 66);
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748b';
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText('CourtVision Stats · Análisis deportivo informativo (Web & Android)', width / 2, height - 24);

  const link = document.createElement('a');
  const slug = params.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'boleto';
  link.download = `courtvision-${slug}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export function downloadGenericCompareCard(params: {
  subtitle: string;
  nameA: string;
  metaA: string;
  nameB: string;
  metaB: string;
  metrics: Array<{ label: string; va: number; vb: number; suffix?: string; dec?: number; lowerIsBetter?: boolean }>;
}) {
  const rows = params.metrics.slice(0, 6);
  const width = 960;
  const height = 225 + rows.length * 64 + 65;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#090d16');
  bg.addColorStop(1, '#111827');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, 0, width, 4);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`COURTVISION · ${params.subtitle.toUpperCase()}`, width / 2, 44);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#60a5fa';
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillText(params.nameA.slice(0, 24), 48, 102);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillText(params.metaA, 48, 128);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#34d399';
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillText(params.nameB.slice(0, 24), width - 48, 102);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillText(params.metaB, width - 48, 128);

  rows.forEach((m, idx) => {
    const y = 186 + idx * 64;
    const dec = m.dec ?? 1;
    const s = m.suffix ?? '';
    const aWins = m.lowerIsBetter ? m.va <= m.vb : m.va >= m.vb;
    const bWins = m.lowerIsBetter ? m.vb <= m.va : m.vb >= m.va;

    ctx.textAlign = 'left';
    ctx.fillStyle = aWins ? '#60a5fa' : '#cbd5e1';
    ctx.font = '800 26px system-ui, sans-serif';
    ctx.fillText(`${m.va.toFixed(dec)}${s}`, 48, y);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText(m.label.toUpperCase(), width / 2, y - 4);

    ctx.textAlign = 'right';
    ctx.fillStyle = bWins ? '#34d399' : '#cbd5e1';
    ctx.font = '800 26px system-ui, sans-serif';
    ctx.fillText(`${m.vb.toFixed(dec)}${s}`, width - 48, y);

    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(48, y + 18, width - 96, 1);
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748b';
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText('CourtVision Stats — 100% Gratis · Web & Android', width / 2, height - 24);

  const link = document.createElement('a');
  const slug = `${params.nameA}-vs-${params.nameB}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 42);
  link.download = `comparativa-${slug}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export function downloadFootballPlayerStatCard(avg: FootballPlayerSeasonAverage) {
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 500;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const bg = ctx.createLinearGradient(0, 0, 900, 500);
  bg.addColorStop(0, '#090d16');
  bg.addColorStop(1, '#101b24');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 900, 500);

  ctx.fillStyle = '#34d399';
  ctx.fillRect(0, 0, 900, 4);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillText('COURTVISION FÚTBOL · FICHA DE TEMPORADA', 48, 52);

  ctx.fillStyle = '#10b981';
  roundRect(ctx, 48, 80, 90, 34, 9);
  ctx.fill();
  ctx.fillStyle = '#052e16';
  ctx.font = '800 16px system-ui, sans-serif';
  ctx.fillText(avg.team_abbreviation ?? 'FUT', 68, 103);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText(
    `#${avg.jersey_number ?? '-'} · ${avg.position ?? 'JUG'} · ${avg.gp} PJ (${avg.starts} TIT)`,
    154,
    103,
  );

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 44px system-ui, sans-serif';
  ctx.fillText(avg.full_name, 48, 168);

  const boxes = [
    { label: 'GOLES', val: String(avg.goals) },
    { label: 'ASISTENCIAS', val: String(avg.assists) },
    { label: 'REMATES / PJ', val: Number(avg.shots_pg ?? 0).toFixed(1) },
    { label: 'AL ARCO / PJ', val: Number(avg.sot_pg ?? 0).toFixed(1) },
  ];

  boxes.forEach((st, idx) => {
    const x = 48 + idx * 204;
    const y = 212;
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    roundRect(ctx, x, y, 188, 132, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillText(st.label, x + 20, y + 36);

    ctx.fillStyle = idx === 0 ? '#34d399' : '#f8fafc';
    ctx.font = '800 42px system-ui, sans-serif';
    ctx.fillText(st.val, x + 20, y + 98);
  });

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText(
    `G+A: ${avg.goals + avg.assists}   ·   Remates: ${avg.shots} (${avg.shots_on_target} arco)   ·   Amarillas: ${avg.yellow_cards}   ·   Atajadas: ${avg.saves}`,
    48,
    400,
  );

  ctx.fillStyle = '#64748b';
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillText('CourtVision Stats — 100% Gratis · Web & Android', 48, 460);

  const link = document.createElement('a');
  link.download = `${avg.full_name.toLowerCase().replace(/\s+/g, '-')}-futbol.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export function downloadPickShareCard(params: {
  sport: 'basketball' | 'football';
  leagueName: string;
  matchup: string;
  subjectName: string;
  marketLabel: string;
  pickLabel: string;
  confidence: number;
  multiplier: number;
  statSummary: string;
}) {
  const width = 900;
  const height = 470;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#090d16');
  bg.addColorStop(1, '#121a2a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, 0, width, 4);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillText(
    `COURTVISION · PICK DESTACADO · ${params.leagueName.toUpperCase()}`,
    48,
    50,
  );

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText(`${params.matchup} · ${params.marketLabel}`, 48, 86);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 44px system-ui, sans-serif';
  ctx.fillText(params.subjectName.slice(0, 30), 48, 150);

  // Pick Hero Pill
  ctx.fillStyle = 'rgba(16,185,129,0.16)';
  roundRect(ctx, 48, 180, 440, 74, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(52,211,153,0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#34d399';
  ctx.font = '800 32px system-ui, sans-serif';
  ctx.fillText(params.pickLabel.slice(0, 26), 72, 228);

  // Confidence & Odds Boxes
  const kpis = [
    { label: 'CONFIANZA', value: `${params.confidence}%`, color: '#38bdf8' },
    { label: 'CUOTA EST.', value: `${params.multiplier.toFixed(2)}x`, color: '#f8fafc' },
  ];
  kpis.forEach((k, i) => {
    const x = 516 + i * 176;
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    roundRect(ctx, x, 180, 160, 74, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillText(k.label, x + 18, 206);
    ctx.fillStyle = k.color;
    ctx.font = '800 28px system-ui, sans-serif';
    ctx.fillText(k.value, x + 18, 240);
  });

  // Stat Summary Box
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  roundRect(ctx, 48, 284, width - 96, 102, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillText('RESPALDO ESTADÍSTICO', 70, 314);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 19px system-ui, sans-serif';
  const summary = params.statSummary.length > 74 ? `${params.statSummary.slice(0, 73)}…` : params.statSummary;
  ctx.fillText(summary, 70, 352);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748b';
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillText('CourtVision Stats · Análisis deportivo gratuito (Web & Android)', width / 2, 434);

  const link = document.createElement('a');
  const slug = `${params.subjectName}-${params.pickLabel}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 42);
  link.download = `courtvision-pick-${slug}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export function downloadStreakShareCard(params: {
  entityName: string;
  teamAbbr: string;
  leagueName: string;
  metricLabel: string;
  hits: number;
  total: number;
  hitRatePct: number;
  consecutiveHits: number;
  avgValue: number;
  recentValues: number[];
}) {
  const width = 900;
  const height = 450;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#090d16');
  bg.addColorStop(1, '#1c1512');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 0, width, 4);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillText(`COURTVISION · RACHA CALIENTE · ${params.leagueName.toUpperCase()}`, 48, 50);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 44px system-ui, sans-serif';
  ctx.fillText(`${params.entityName.slice(0, 26)} (${params.teamAbbr})`, 48, 114);

  ctx.fillStyle = '#fcd34d';
  ctx.font = '800 28px system-ui, sans-serif';
  ctx.fillText(`🔥 ${params.metricLabel}`, 48, 162);

  // KPI strip
  const kpis = [
    { label: 'EFECTIVIDAD', value: `${params.hits}/${params.total} (${params.hitRatePct.toFixed(0)}%)`, color: '#34d399' },
    { label: 'SEGUIDOS', value: `${params.consecutiveHits} PJ`, color: '#fbbf24' },
    { label: 'PROMEDIO', value: params.avgValue.toFixed(1), color: '#f8fafc' },
  ];
  kpis.forEach((k, i) => {
    const x = 48 + i * 276;
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    roundRect(ctx, x, 192, 256, 86, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText(k.label, x + 20, 220);
    ctx.fillStyle = k.color;
    ctx.font = '800 30px system-ui, sans-serif';
    ctx.fillText(k.value, x + 20, 260);
  });

  // Recent values pills
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 14px system-ui, sans-serif';
  ctx.fillText('ÚLTIMOS PARTIDOS (MÁS RECIENTE A LA IZQUIERDA):', 48, 320);

  params.recentValues.slice(0, 7).forEach((v, idx) => {
    const x = 48 + idx * 96;
    ctx.fillStyle = 'rgba(245,158,11,0.14)';
    roundRect(ctx, x, 336, 82, 48, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(251,191,36,0.35)';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 22px system-ui, sans-serif';
    ctx.fillText(Number.isInteger(v) ? String(v) : v.toFixed(1), x + 41, 368);
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748b';
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillText('CourtVision Stats · Rachas verificadas en tiempo real', width / 2, 422);

  const link = document.createElement('a');
  const slug = `${params.entityName}-${params.metricLabel}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 42);
  link.download = `courtvision-racha-${slug}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
