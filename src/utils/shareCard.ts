import type { PlayerSeasonAverage } from '../types/database';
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
