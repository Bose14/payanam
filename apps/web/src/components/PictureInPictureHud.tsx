import Icon from './Icon';
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { PinnedStopData } from './PinStopModal';
import { getPipPreferences, savePipPreferences } from '../utils/pipPreferences';

interface WebkitHTMLVideoElement extends HTMLVideoElement {
  webkitSupportsPresentationMode?: (mode: string) => boolean;
  webkitSetPresentationMode?: (mode: string) => void;
  webkitPresentationMode?: string;
}

interface WindowWithDocPiP extends Window {
  documentPictureInPicture?: {
    requestWindow: (options?: {
      width?: number;
      height?: number;
      preferInitialWindowPlacement?: boolean;
    }) => Promise<Window>;
  };
}

const HUD_WIDTH = 204;
const HUD_HEIGHT = 324;
const MINI_HEIGHT = 86;
const HUD_SCALE = 3; // 3x HiDPI (612 x 972) motorsport vertical cockpit

export interface PipRiderData {
  userId: string;
  userName: string;
  speedKmh?: number;
  isCaptain?: boolean;
  isMe?: boolean;
  isLive?: boolean;
  isStale?: boolean;
  staleAgeLabel?: string;
  quickStatus?: string;
  distanceKm?: number;
  progressPercent?: number;
  distanceAlongMeters?: number;
  relativePosition?: 'ahead' | 'behind' | 'you';
  relativeDistanceMeters?: number;
}

export interface PictureInPictureHudProps {
  pinnedStop: PinnedStopData | null;
  distToPinnedStop: number | null;
  arrivedCount: number;
  totalRiders: number;
  riders: PipRiderData[];
  currentSpeedKmh: number;
  fuelRangeKm?: number | null;
  isOffRoute?: boolean;
  offRouteMeters?: number | null;
  sosActive?: boolean;
  activeAnnouncement?: { message: string; urgency?: string; icon?: string } | null;
  tripTitle?: string;
  onQuickStatus?: (status: string) => void;
  onFocusApp?: () => void;
  renderTrigger?: (props: { isPipActive: boolean; togglePip: () => void; isSupported: boolean }) => React.ReactNode;
  onPipStateChange?: (active: boolean) => void;
}

function formatDist(meters?: number): string {
  if (meters == null || isNaN(meters)) return '--';
  if (meters < 1000) return `${Math.round(meters)}m`;
  return `${(meters / 1000).toFixed(1)}k`;
}

function getCanvasStreamWithAudio(canvas: HTMLCanvasElement): MediaStream | null {
  if (typeof canvas.captureStream !== 'function') return null;
  try {
    const stream = canvas.captureStream(30);
    // Inject a silent audio track so Apple iOS WebKit media pipeline treats it as a full video/audio media stream
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const audioCtx = new AudioCtx();
        const osc = audioCtx.createOscillator();
        osc.frequency.value = 0; // 0 Hz (silence)
        const dest = audioCtx.createMediaStreamDestination();
        osc.connect(dest);
        osc.start();
        const silentTrack = dest.stream.getAudioTracks()[0];
        if (silentTrack) {
          stream.addTrack(silentTrack);
        }
      }
    } catch {
      // ignore audio context failures
    }
    return stream;
  } catch (err) {
    console.warn('[PiP HUD] Failed to capture canvas stream:', err);
    return null;
  }
}

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.rect(x, y, w, h);
  }
}

export const PictureInPictureHud: React.FC<PictureInPictureHudProps> = ({
  pinnedStop,
  distToPinnedStop,
  arrivedCount,
  totalRiders,
  riders,
  currentSpeedKmh,
  fuelRangeKm = null,
  isOffRoute = false,
  offRouteMeters = null,
  sosActive = false,
  activeAnnouncement = null,
  tripTitle = 'Payanam Convoy',
  onQuickStatus,
  onFocusApp,
  renderTrigger,
  onPipStateChange,
}) => {
  const [isPipActive, setIsPipActive] = useState(false);
  const [isFloatingInApp, setIsFloatingInApp] = useState(false);
  const [isCompact, setIsCompact] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [hudDockPosition, setHudDockPosition] = useState<'top' | 'bottom'>(
    () => getPipPreferences().dockPosition
  );
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [sentBadge, setSentBadge] = useState<string | null>(null);
  const [nativePipAvailable, setNativePipAvailable] = useState(false);
  const isSupported = true; // Always supported via Native OS PiP or Floating In-App HUD!

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const docPipWindowRef = useRef<Window | null>(null);
  const docPipCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const docPipCompactRef = useRef<boolean>(false);
  const isCompactRef = useRef<boolean>(isCompact);
  const dragStartRef = useRef<{ pointerX: number; pointerY: number; origX: number; origY: number } | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const autoOpenedRef = useRef(false);

  useEffect(() => {
    isCompactRef.current = isCompact;
  }, [isCompact]);

  // Live state refs for 60 FPS loop
  const stateRef = useRef({
    pinnedStop,
    distToPinnedStop,
    arrivedCount,
    totalRiders,
    riders,
    currentSpeedKmh,
    fuelRangeKm,
    isOffRoute,
    offRouteMeters,
    sosActive,
    activeAnnouncement,
    tripTitle,
  });

  useEffect(() => {
    stateRef.current = {
      pinnedStop,
      distToPinnedStop,
      arrivedCount,
      totalRiders,
      riders,
      currentSpeedKmh,
      fuelRangeKm,
      isOffRoute,
      offRouteMeters,
      sosActive,
      activeAnnouncement,
      tripTitle,
    };
  }, [pinnedStop, distToPinnedStop, arrivedCount, totalRiders, riders, currentSpeedKmh, fuelRangeKm, isOffRoute, offRouteMeters, sosActive, activeAnnouncement, tripTitle]);

  // Check if platform supports native video PiP (Desktop, Android Chrome, and Apple iOS WebKit)
  useEffect(() => {
    const hasVideoPip = typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && Boolean(document.pictureInPictureEnabled);
    const hasDocPip = typeof window !== 'undefined' && 'documentPictureInPicture' in window;
    const hasWebkitPip = typeof HTMLVideoElement !== 'undefined' &&
      typeof (HTMLVideoElement.prototype as unknown as WebkitHTMLVideoElement).webkitSetPresentationMode === 'function';
    setNativePipAvailable(hasVideoPip || hasDocPip || hasWebkitPip);
  }, []);

  // Pre-attach canvas stream to video element so playback pipeline is active before user clicks
  useEffect(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;

    if (!streamRef.current) {
      const stream = getCanvasStreamWithAudio(canvas);
      if (stream) {
        streamRef.current = stream;
        video.srcObject = stream;
        video.play().catch(() => {/* ignore autoplay rejection */});
      }
    }
  }, []);

  // Shared telemetry helper: compute riders ahead/behind, avg speed, and priority alert
  const computeTelemetry = useCallback((time: number) => {
    const {
      pinnedStop: stop,
      distToPinnedStop: stopDist,
      arrivedCount: arrived,
      totalRiders: total,
      riders: riderList,
      currentSpeedKmh: speed,
      fuelRangeKm: fuelKm,
      isOffRoute: offRoute,
      offRouteMeters: offMeters,
      sosActive: sos,
      activeAnnouncement: announcement,
    } = stateRef.current;

    const pulse = (Math.sin(time / 180) + 1) / 2;
    const roundedSpeed = Math.round(speed || 0);
    const liveRiders = riderList.filter((r) => r.isLive !== false).length;

    const ridersAhead = riderList
      .filter((r) => !r.isMe && (r.relativePosition === 'ahead' || ((r.relativeDistanceMeters ?? 0) > 0 && r.relativePosition !== 'behind')))
      .sort((a, b) => (a.relativeDistanceMeters ?? 0) - (b.relativeDistanceMeters ?? 0));

    const ridersBehind = riderList
      .filter((r) => !r.isMe && (r.relativePosition === 'behind' || ((r.relativeDistanceMeters ?? 0) < 0)))
      .sort((a, b) => (a.relativeDistanceMeters ?? 0) - (b.relativeDistanceMeters ?? 0));

    const activeSpeeds = riderList.map((r) => r.speedKmh ?? 0).filter((s) => s > 2);
    const avgSpeed = activeSpeeds.length > 0
      ? Math.round(activeSpeeds.reduce((a, b) => a + b, 0) / activeSpeeds.length)
      : roundedSpeed;
    const speedDelta = roundedSpeed - avgSpeed;
    const deltaLabel = activeSpeeds.length > 1 && Math.abs(speedDelta) >= 5
      ? ` ${speedDelta > 0 ? '+' : ''}${speedDelta}`
      : '';

    const quickRider = riderList.find((r) => !r.isMe && r.quickStatus && r.quickStatus.trim().length > 0);
    const maxBehindDist = ridersBehind.reduce((m, r) => Math.max(m, r.relativeDistanceMeters ?? 0), 0);
    const maxAheadDist = ridersAhead.reduce((m, r) => Math.max(m, r.relativeDistanceMeters ?? 0), 0);

    let bannerBg = 'rgba(16, 185, 129, 0.12)';
    let bannerBorder = 'rgba(16, 185, 129, 0.42)';
    let bannerColor = '#10B981';
    let bannerText = '✓ Pack Tight · In Sync';

    if (sos) {
      const sosPulse = (Math.sin(time / 120) + 1) / 2;
      bannerBg = `rgba(239, 68, 68, ${0.24 + sosPulse * 0.28})`;
      bannerBorder = '#EF4444';
      bannerColor = '#FFFFFF';
      bannerText = '🚨 SOS: RIDER NEEDS HELP!';
    } else if (offRoute) {
      bannerBg = 'rgba(239, 68, 68, 0.22)';
      bannerBorder = '#EF4444';
      bannerColor = '#FCA5A5';
      bannerText = offMeters ? `↪️ OFF ROUTE · ${Math.round(offMeters)}m` : '↪️ OFF ROUTE · Check map';
    } else if (announcement) {
      bannerBg = 'rgba(240, 194, 58, 0.18)';
      bannerBorder = '#F0C23A';
      bannerColor = '#F0C23A';
      bannerText = `📢 ${announcement.message.slice(0, 23)}`;
    } else if (quickRider && quickRider.quickStatus) {
      bannerBg = 'rgba(245, 158, 11, 0.18)';
      bannerBorder = '#F59E0B';
      bannerColor = '#FCD34D';
      const firstName = quickRider.userName.split(' ')[0].slice(0, 7);
      bannerText = `💬 ${firstName}: ${quickRider.quickStatus.slice(0, 15)}`;
    } else if (maxBehindDist > 1200) {
      bannerBg = 'rgba(245, 158, 11, 0.16)';
      bannerBorder = '#F59E0B';
      bannerColor = '#FBBF24';
      bannerText = `⚠️ Tail +${formatDist(maxBehindDist)} · Ease pace`;
    } else if (maxAheadDist > 1200) {
      bannerBg = 'rgba(59, 130, 246, 0.16)';
      bannerBorder = '#3B82F6';
      bannerColor = '#93C5FD';
      bannerText = `⚡ Lead +${formatDist(maxAheadDist)} ahead`;
    }

    return {
      stop, stopDist, arrived, total, riderList, roundedSpeed, fuelKm,
      offRoute, sos, pulse, liveRiders, ridersAhead, ridersBehind,
      avgSpeed, deltaLabel, bannerBg, bannerBorder, bannerColor, bannerText,
    };
  }, []);

  // Shared 220° Motorsport Speed Arc Gauge
  const drawSpeedArc = (
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    speedVal: number,
    font: string
  ) => {
    const startAngle = Math.PI * 0.78;
    const sweepTotal = Math.PI * 1.44;
    const ratio = Math.min(1, Math.max(0, speedVal / 140));
    const arcColor = speedVal >= 100 ? '#EF4444' : speedVal >= 60 ? '#F0C23A' : '#10B981';

    // Track
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#1A2230';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle, startAngle + sweepTotal);
    ctx.stroke();

    // Active glowing progress
    if (ratio > 0.01) {
      ctx.strokeStyle = arcColor;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, startAngle, startAngle + sweepTotal * ratio);
      ctx.stroke();
    }

    // Center digital readout
    ctx.textAlign = 'center';
    ctx.font = `900 ${Math.round(radius * 0.92)}px ${font}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(`${speedVal}`, cx, cy + radius * 0.28);

    ctx.font = `800 7.5px ${font}`;
    ctx.fillStyle = '#F0C23A';
    ctx.fillText('KM/H', cx, cy + radius * 0.72);
  };

  // Dedicated Mini Mode Canvas (204 x 86) — never chopped!
  const drawMiniFrame = useCallback((ctx: CanvasRenderingContext2D, width: number, height: number, time: number) => {
    const t = computeTelemetry(time);
    const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, '#080A0F');
    bgGrad.addColorStop(1, '#0F1521');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.lineWidth = 1.5;
    ctx.strokeStyle = t.sos ? '#EF4444' : t.offRoute ? '#F59E0B' : 'rgba(240, 194, 58, 0.5)';
    ctx.strokeRect(1, 1, width - 2, height - 2);

    // Left: Speedometer Arc
    drawSpeedArc(ctx, 32, 31, 20, t.roundedSpeed, FONT);

    // Top-Right: Live badge + Fuel
    ctx.fillStyle = '#10B981';
    ctx.beginPath();
    ctx.arc(66, 15, 2.5 + t.pulse * 1.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.font = `800 9px ${FONT}`;
    ctx.fillStyle = '#10B981';
    ctx.fillText(`${t.liveRiders}/${Math.max(t.total, 1)} LIVE`, 73, 18);

    const fuelColor = t.fuelKm == null ? '#9CA3AF' : t.fuelKm <= 15 ? '#EF4444' : t.fuelKm <= 35 ? '#F59E0B' : '#10B981';
    ctx.textAlign = 'right';
    ctx.font = `800 9px ${FONT}`;
    ctx.fillStyle = fuelColor;
    ctx.fillText(t.fuelKm != null ? `⛽ ${Math.round(t.fuelKm)}k` : '⛽ --', width - 10, 18);

    // Middle-Right: Next Stop + ETA
    if (t.stop) {
      const stopIcon = t.stop.type === 'fuel' ? '⛽' : t.stop.type === 'food' ? '🍲' : '📌';
      const paceKmh = Math.max(t.roundedSpeed, t.avgSpeed, 35);
      const etaMins = t.stopDist != null ? Math.max(1, Math.round((t.stopDist / paceKmh) * 60)) : null;
      const distStr = t.stopDist != null ? `${t.stopDist.toFixed(1)}k` : '--';
      const etaStr = etaMins != null ? ` · ~${etaMins}m` : '';
      const shortName = t.stop.name.length > 13 ? `${t.stop.name.slice(0, 12)}…` : t.stop.name;

      ctx.textAlign = 'left';
      ctx.font = `700 9.5px ${FONT}`;
      ctx.fillStyle = '#F0C23A';
      ctx.fillText(`${stopIcon} ${shortName}`, 64, 35);
      ctx.font = `600 8.5px ${FONT}`;
      ctx.fillStyle = '#9CA3AF';
      ctx.fillText(`${distStr}${etaStr} · AVG ${t.avgSpeed}`, 64, 48);
    } else {
      ctx.textAlign = 'left';
      ctx.font = `700 9.5px ${FONT}`;
      ctx.fillStyle = '#9CA3AF';
      ctx.fillText(`AVG ${t.avgSpeed} km/h${t.deltaLabel}`, 64, 40);
    }

    // Bottom Strip: Priority Alert / Pacing Cue
    ctx.fillStyle = t.bannerBg;
    ctx.strokeStyle = t.bannerBorder;
    ctx.lineWidth = 1;
    ctx.beginPath();
    drawRoundRect(ctx, 8, 57, width - 16, 21, 5.5);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = `800 9.5px ${FONT}`;
    ctx.fillStyle = t.bannerColor;
    ctx.fillText(t.bannerText, width / 2, 71);
  }, [computeTelemetry]);

  // 60 FPS Motorsport Cockpit Engine (204 x 324 logical @ 3x HiDPI)
  const drawFrame = useCallback((ctx: CanvasRenderingContext2D, width: number, height: number, time: number) => {
    const t = computeTelemetry(time);
    const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

    // Gradient Backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, '#080A0F');
    bgGrad.addColorStop(1, '#0E131E');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.lineWidth = 2;
    ctx.strokeStyle = t.sos ? '#EF4444' : t.offRoute ? '#F59E0B' : 'rgba(240, 194, 58, 0.5)';
    ctx.strokeRect(1, 1, width - 2, height - 2);

    // =========================================================================
    // 1. TOP STATUS BAR: Live Indicator & Clock (y: 0 - 24px)
    // =========================================================================
    ctx.fillStyle = '#10B981';
    ctx.beginPath();
    ctx.arc(13, 13, 2.8 + t.pulse * 1.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.font = `800 9.5px ${FONT}`;
    ctx.fillStyle = '#10B981';
    ctx.fillText(`${t.liveRiders}/${Math.max(t.total, 1)} LIVE`, 21, 16.5);

    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    ctx.textAlign = 'right';
    ctx.font = `600 9.5px ${FONT}`;
    ctx.fillStyle = '#9CA3AF';
    ctx.fillText(timeStr, width - 9, 16.5);

    ctx.lineWidth = 1;
    ctx.strokeStyle = '#18202D';
    ctx.beginPath();
    ctx.moveTo(8, 24);
    ctx.lineTo(width - 8, 24);
    ctx.stroke();

    // =========================================================================
    // 2. HERO MOTORSPORT SPEED ARC + FUEL + PACK PACE (y: 26 - 80px)
    // =========================================================================
    drawSpeedArc(ctx, 37, 53, 22, t.roundedSpeed, FONT);

    // Fuel Range Pill (Top-Right)
    const fuelColor = t.fuelKm == null ? '#9CA3AF' : t.fuelKm <= 15 ? '#EF4444' : t.fuelKm <= 35 ? '#F59E0B' : '#10B981';
    const fuelBg = t.fuelKm == null ? '#12161E' : t.fuelKm <= 15 ? 'rgba(239, 68, 68, 0.18)' : t.fuelKm <= 35 ? 'rgba(245, 158, 11, 0.16)' : 'rgba(16, 185, 129, 0.15)';
    ctx.fillStyle = fuelBg;
    ctx.strokeStyle = fuelColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    drawRoundRect(ctx, 74, 31, width - 84, 21, 10.5);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = `800 9.5px ${FONT}`;
    ctx.fillStyle = fuelColor;
    ctx.fillText(t.fuelKm != null ? `⛽ ${Math.round(t.fuelKm)} km left` : '⛽ Fuel unset', 74 + (width - 84) / 2, 45);

    // Pack Average Pace Pill (Below Fuel Pill)
    ctx.fillStyle = '#121722';
    ctx.strokeStyle = '#1E2736';
    ctx.beginPath();
    drawRoundRect(ctx, 74, 56, width - 84, 19, 6);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = `700 9px ${FONT}`;
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText(`PACK AVG ${t.avgSpeed}k/h${t.deltaLabel}`, 74 + (width - 84) / 2, 68.5);

    // =========================================================================
    // 3. PRIORITY ALERT / CONVOY PACING BANNER (y: 81 - 104px)
    // =========================================================================
    ctx.fillStyle = t.bannerBg;
    ctx.strokeStyle = t.bannerBorder;
    ctx.lineWidth = 1;
    ctx.beginPath();
    drawRoundRect(ctx, 8, 81, width - 16, 23, 6);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = `800 9.5px ${FONT}`;
    ctx.fillStyle = t.bannerColor;
    ctx.fillText(t.bannerText, width / 2, 96);

    // =========================================================================
    // 4. NEXT PINNED STOP + ETA CARD (y: 108 - 142px)
    // =========================================================================
    const cardGrad = ctx.createLinearGradient(0, 108, 0, 142);
    cardGrad.addColorStop(0, '#141A26');
    cardGrad.addColorStop(1, '#10141D');
    ctx.fillStyle = cardGrad;
    ctx.strokeStyle = '#1F2838';
    ctx.lineWidth = 1;
    ctx.beginPath();
    drawRoundRect(ctx, 8, 108, width - 16, 34, 6);
    ctx.fill();
    ctx.stroke();

    if (t.stop) {
      const stopIcon = t.stop.type === 'fuel' ? '⛽' : t.stop.type === 'food' ? '🍲' : '📌';
      const stopShort = t.stop.name.length > 16 ? `${t.stop.name.slice(0, 15)}…` : t.stop.name;

      ctx.textAlign = 'left';
      ctx.font = `800 10px ${FONT}`;
      ctx.fillStyle = '#F0C23A';
      ctx.fillText(`${stopIcon} ${stopShort}`, 14, 122.5);

      ctx.textAlign = 'right';
      ctx.font = `800 9.5px ${FONT}`;
      ctx.fillStyle = '#E5E7EB';
      ctx.fillText(`${t.arrived}/${Math.max(t.total, 1)}`, width - 14, 122.5);

      const paceKmh = Math.max(t.roundedSpeed, t.avgSpeed, 35);
      const etaMins = t.stopDist != null ? Math.max(1, Math.round((t.stopDist / paceKmh) * 60)) : null;
      const distLabel = t.stopDist != null ? `${t.stopDist.toFixed(1)} km` : 'Dist --';
      const etaLabel = etaMins != null ? ` · ~${etaMins}m ETA` : '';

      ctx.textAlign = 'left';
      ctx.font = `600 9px ${FONT}`;
      ctx.fillStyle = '#9CA3AF';
      ctx.fillText(`${distLabel}${etaLabel}`, 14, 135.5);
    } else {
      ctx.textAlign = 'left';
      ctx.font = `700 9.5px ${FONT}`;
      ctx.fillStyle = '#9CA3AF';
      ctx.fillText('📌 No stop pinned', 14, 123);
      ctx.font = `500 8.5px ${FONT}`;
      ctx.fillText('Free ride mode active', 14, 135.5);
    }

    // Helper: Upgraded Vertical Rider Stacks with Accent Bar, Avatar, Gap Bar & Distance Pill
    const drawRiderSection = (
      title: string,
      titleColor: string,
      list: PipRiderData[],
      yStart: number,
      arrow: '▲' | '▼',
      emptyPrimary: string,
      emptyPrimaryColor: string,
      emptySub: string,
      isBehindSection: boolean
    ) => {
      const cardH = 70;
      const sGrad = ctx.createLinearGradient(0, yStart, 0, yStart + cardH);
      sGrad.addColorStop(0, '#131823');
      sGrad.addColorStop(1, '#0F131C');
      ctx.fillStyle = sGrad;
      ctx.strokeStyle = '#1E2736';
      ctx.lineWidth = 1;
      ctx.beginPath();
      drawRoundRect(ctx, 8, yStart, width - 16, cardH, 6);
      ctx.fill();
      ctx.stroke();

      // Left colored accent stripe
      ctx.fillStyle = titleColor;
      ctx.beginPath();
      drawRoundRect(ctx, 8, yStart + 5, 2.5, cardH - 10, 1.2);
      ctx.fill();

      // Header
      ctx.textAlign = 'left';
      ctx.font = `900 9px ${FONT}`;
      ctx.fillStyle = titleColor;
      ctx.fillText(`${arrow} ${title} (${list.length})`, 16, yStart + 14);

      if (list.length > 2) {
        ctx.textAlign = 'right';
        ctx.font = `700 8.5px ${FONT}`;
        ctx.fillStyle = '#9CA3AF';
        ctx.fillText(`+${list.length - 2} more`, width - 13, yStart + 14);
      }

      if (list.length === 0) {
        ctx.textAlign = 'left';
        ctx.font = `700 10px ${FONT}`;
        ctx.fillStyle = emptyPrimaryColor;
        ctx.fillText(emptyPrimary, 16, yStart + 37);
        ctx.font = `500 8.5px ${FONT}`;
        ctx.fillStyle = '#9CA3AF';
        ctx.fillText(emptySub, 16, yStart + 51);
        return;
      }

      list.slice(0, 2).forEach((r, idx) => {
        const rowTop = yStart + 19 + idx * 24;
        const rowH = 22;
        const isLag = isBehindSection && (r.relativeDistanceMeters ?? 0) > 1200;
        const accentColor = r.isStale
          ? '#6B7280'
          : isBehindSection
            ? (isLag ? '#EF4444' : '#F59E0B')
            : '#10B981';

        ctx.fillStyle = '#181F2D';
        ctx.beginPath();
        drawRoundRect(ctx, 14, rowTop, width - 26, rowH, 4.5);
        ctx.fill();

        // Avatar initial circle
        const cx = 23;
        const cy = rowTop + rowH / 2;
        ctx.fillStyle = r.isCaptain ? '#F0C23A' : accentColor;
        ctx.beginPath();
        ctx.arc(cx, cy, 6.8, 0, Math.PI * 2);
        ctx.fill();

        const initial = (r.userName || '?').trim().charAt(0).toUpperCase();
        ctx.textAlign = 'center';
        ctx.font = `900 8px ${FONT}`;
        ctx.fillStyle = '#080A0F';
        ctx.fillText(initial, cx, cy + 2.8);

        // Name
        const prefix = isLag ? '⚠️' : r.isCaptain ? '👑' : '';
        const maxLen = prefix ? 8 : 10;
        const cleanName = r.userName.length > maxLen ? `${r.userName.slice(0, maxLen - 1)}…` : r.userName;
        ctx.textAlign = 'left';
        ctx.font = `700 9.5px ${FONT}`;
        ctx.fillStyle = r.isStale ? '#9CA3AF' : '#FFFFFF';
        ctx.fillText(`${prefix}${cleanName}`, 34, rowTop + 14);

        // Speed or Stale tag
        if (r.isStale) {
          ctx.textAlign = 'right';
          ctx.font = `600 8px ${FONT}`;
          ctx.fillStyle = '#9CA3AF';
          ctx.fillText(r.staleAgeLabel ? `🕒${r.staleAgeLabel}` : '🕒stale', width - 60, rowTop + 14);
        } else if (r.speedKmh != null && r.speedKmh > 0) {
          ctx.textAlign = 'right';
          ctx.font = `600 8px ${FONT}`;
          ctx.fillStyle = '#9CA3AF';
          ctx.fillText(`${Math.round(r.speedKmh)}k`, width - 60, rowTop + 14);
        }

        // Distance badge pill
        const pillW = 44;
        const pillH = 15;
        const pillX = width - 14 - pillW;
        const pillY = rowTop + 3.5;
        ctx.fillStyle = r.isStale
          ? 'rgba(107, 114, 128, 0.2)'
          : isBehindSection
            ? (isLag ? 'rgba(239, 68, 68, 0.22)' : 'rgba(245, 158, 11, 0.16)')
            : 'rgba(16, 185, 129, 0.16)';
        ctx.beginPath();
        drawRoundRect(ctx, pillX, pillY, pillW, pillH, 3.5);
        ctx.fill();

        ctx.textAlign = 'center';
        ctx.font = `900 9px ${FONT}`;
        ctx.fillStyle = accentColor;
        ctx.fillText(`${formatDist(r.relativeDistanceMeters)} ${arrow}`, pillX + pillW / 2, rowTop + 14);
      });
    };

    // =========================================================================
    // 5 & 6. VERTICAL RIDER STACKS: IN FRONT & BEHIND
    // =========================================================================
    drawRiderSection('IN FRONT', '#10B981', t.ridersAhead, 146, '▲', '👑 You lead convoy', '#F0C23A', 'No riders ahead', false);
    drawRiderSection('BEHIND', '#F59E0B', t.ridersBehind, 220, '▼', '🏁 You are at tail', '#E5E7EB', 'Sweep position', true);

    // =========================================================================
    // 7. GLOWING CONVOY ROUTE TRACK (y: 294 - 320px)
    // =========================================================================
    const railY = 309;
    const railLeft = 16;
    const railRight = width - 16;
    const railWidth = railRight - railLeft;

    const trackGrad = ctx.createLinearGradient(railLeft, 0, railRight, 0);
    trackGrad.addColorStop(0, '#1E293B');
    trackGrad.addColorStop(0.5, '#334155');
    trackGrad.addColorStop(1, '#10B981');
    ctx.lineWidth = 3;
    ctx.strokeStyle = trackGrad;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(railLeft, railY);
    ctx.lineTo(railRight, railY);
    ctx.stroke();

    t.riderList.forEach((r, idx) => {
      const pct = Math.min(96, Math.max(4, r.progressPercent ?? (20 + idx * 18)));
      const pipX = railLeft + (railWidth * pct) / 100;

      if (r.isMe) {
        ctx.fillStyle = 'rgba(240, 194, 58, 0.28)';
        ctx.beginPath();
        ctx.arc(pipX, railY, 7 + t.pulse * 2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#F0C23A';
        ctx.beginPath();
        ctx.arc(pipX, railY, 4.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.textAlign = 'center';
        ctx.font = `900 8px ${FONT}`;
        ctx.fillStyle = '#F0C23A';
        ctx.fillText('YOU', pipX, railY - 8);
      } else {
        ctx.fillStyle = r.isStale ? '#6B7280' : r.isCaptain ? '#F59E0B' : r.relativePosition === 'ahead' ? '#10B981' : '#3B82F6';
        ctx.beginPath();
        ctx.arc(pipX, railY, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }, [computeTelemetry]);

  // Animation Loop: 60 FPS @ 3x HiDPI
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let isRunning = true;

    const render = (time: number) => {
      if (!isRunning) return;
      const inAppMini = isCompactRef.current;
      const targetH = inAppMini ? MINI_HEIGHT : HUD_HEIGHT;
      if (canvas.height !== targetH * HUD_SCALE) {
        canvas.height = targetH * HUD_SCALE;
      }

      ctx.save();
      ctx.scale(HUD_SCALE, HUD_SCALE);
      if (inAppMini) {
        drawMiniFrame(ctx, HUD_WIDTH, MINI_HEIGHT, time);
      } else {
        drawFrame(ctx, HUD_WIDTH, HUD_HEIGHT, time);
      }
      ctx.restore();

      const docCanvas = docPipCanvasRef.current;
      if (docCanvas) {
        const docMini = docPipCompactRef.current;
        const docTargetH = docMini ? MINI_HEIGHT : HUD_HEIGHT;
        if (docCanvas.height !== docTargetH * HUD_SCALE) {
          docCanvas.height = docTargetH * HUD_SCALE;
        }
        const docCtx = docCanvas.getContext('2d');
        if (docCtx) {
          docCtx.save();
          docCtx.scale(HUD_SCALE, HUD_SCALE);
          if (docMini) {
            drawMiniFrame(docCtx, HUD_WIDTH, MINI_HEIGHT, time);
          } else {
            drawFrame(docCtx, HUD_WIDTH, HUD_HEIGHT, time);
          }
          docCtx.restore();
        }
      }

      animFrameRef.current = requestAnimationFrame(render);
    };

    animFrameRef.current = requestAnimationFrame(render);

    return () => {
      isRunning = false;
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [drawFrame, drawMiniFrame]);

  // Close PiP HUD (Document PiP, Video OS PiP, and in-app floating ribbon)
  const closePip = useCallback(async () => {
    if (docPipWindowRef.current) {
      try {
        docPipWindowRef.current.close();
      } catch {
        // ignore
      }
      docPipWindowRef.current = null;
      docPipCanvasRef.current = null;
    }
    const video = videoRef.current;
    if (typeof document !== 'undefined' && document.pictureInPictureElement) {
      try {
        await document.exitPictureInPicture();
      } catch {
        // ignore
      }
    }
    if (video) {
      const webkitVideo = video as unknown as WebkitHTMLVideoElement;
      if (typeof webkitVideo.webkitSetPresentationMode === 'function' && webkitVideo.webkitPresentationMode === 'picture-in-picture') {
        try {
          webkitVideo.webkitSetPresentationMode('inline');
        } catch {
          // ignore
        }
      }
    }
    setIsFloatingInApp(false);
    setIsPipActive(false);
    onPipStateChange?.(false);
  }, [onPipStateChange]);

  // Open PiP HUD (Document PiP -> Video PiP / WebKit -> In-App ribbon fallback)
  const openPip = useCallback(async () => {
    const prefs = getPipPreferences();
    const forceInApp = prefs.preferredMode === 'in_app';
    const canvas = canvasRef.current;
    const video = videoRef.current;

    // 0. Try Document Picture-in-Picture first (Desktop Chrome/Edge: crisp vertical HTML window, ZERO video controls!)
    const docPip = typeof window !== 'undefined' ? (window as WindowWithDocPiP).documentPictureInPicture : undefined;
    if (!forceInApp && docPip && typeof docPip.requestWindow === 'function') {
      try {
        const pipWin = await docPip.requestWindow({
          width: HUD_WIDTH,
          height: HUD_HEIGHT + 36,
          preferInitialWindowPlacement: true,
        });
        docPipWindowRef.current = pipWin;

        pipWin.document.title = 'Payanam Live HUD';
        pipWin.document.body.style.margin = '0';
        pipWin.document.body.style.padding = '0';
        pipWin.document.body.style.backgroundColor = '#090B0E';
        pipWin.document.body.style.overflow = 'hidden';
        pipWin.document.body.style.display = 'flex';
        pipWin.document.body.style.flexDirection = 'column';
        pipWin.document.body.style.height = '100vh';
        pipWin.document.body.style.fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

        const canvasWrap = pipWin.document.createElement('div');
        canvasWrap.style.width = '100%';
        canvasWrap.style.flex = '1';
        canvasWrap.style.minHeight = '0';
        canvasWrap.style.overflow = 'hidden';

        const docCanvas = pipWin.document.createElement('canvas');
        docCanvas.width = HUD_WIDTH * HUD_SCALE;
        docCanvas.height = HUD_HEIGHT * HUD_SCALE;
        docCanvas.style.width = '100%';
        docCanvas.style.height = 'auto';
        docCanvas.style.display = 'block';
        canvasWrap.appendChild(docCanvas);
        pipWin.document.body.appendChild(canvasWrap);
        docPipCanvasRef.current = docCanvas;

        // Interactive 1-tap glove-friendly quick-action bar at the bottom of Document PiP
        const actionBar = pipWin.document.createElement('div');
        actionBar.style.display = 'flex';
        actionBar.style.gap = '3px';
        actionBar.style.padding = '4px 6px';
        actionBar.style.backgroundColor = '#0D1016';
        actionBar.style.borderTop = '1px solid #1E2430';
        actionBar.style.flexShrink = '0';

        docPipCompactRef.current = false;
        let isDocMini = false;
        const flashSent = (btn: HTMLButtonElement, orig: string) => {
          btn.textContent = '✓';
          btn.style.borderColor = '#10B981';
          setTimeout(() => {
            btn.textContent = orig;
            btn.style.borderColor = 'rgba(255,255,255,0.14)';
          }, 1100);
        };
        const actions: { label: string; onClick: (btn: HTMLButtonElement) => void; accent?: boolean }[] = [
          { label: '✋', onClick: (btn) => { onQuickStatus?.('Wait up!'); flashSent(btn, '✋'); } },
          { label: '⛽', onClick: (btn) => { onQuickStatus?.('Need fuel'); flashSent(btn, '⛽'); } },
          { label: '👍', onClick: (btn) => { onQuickStatus?.('All good'); flashSent(btn, '👍'); } },
          {
            label: '⤡ Mini',
            onClick: (btn) => {
              isDocMini = !isDocMini;
              docPipCompactRef.current = isDocMini;
              btn.textContent = isDocMini ? '⤢ Full' : '⤡ Mini';
              try {
                pipWin.resizeTo(HUD_WIDTH, isDocMini ? MINI_HEIGHT + 36 : HUD_HEIGHT + 36);
              } catch {
                // ignore resize restrictions
              }
            },
          },
          {
            label: '🗺️',
            accent: true,
            onClick: () => {
              onFocusApp?.();
              try {
                pipWin.close();
              } catch {
                // ignore
              }
            },
          },
        ];

        actions.forEach((act) => {
          const btn = pipWin.document.createElement('button');
          btn.type = 'button';
          btn.textContent = act.label;
          btn.style.flex = act.label.includes('Mini') ? '1.6' : '1';
          btn.style.padding = '4px 2px';
          btn.style.borderRadius = '7px';
          btn.style.border = act.accent ? '1px solid #F0C23A' : '1px solid rgba(255,255,255,0.14)';
          btn.style.backgroundColor = act.accent ? 'rgba(240, 194, 58, 0.16)' : 'rgba(255,255,255,0.06)';
          btn.style.color = act.accent ? '#F0C23A' : '#FFFFFF';
          btn.style.fontSize = '10px';
          btn.style.fontWeight = '700';
          btn.style.cursor = 'pointer';
          btn.addEventListener('click', () => act.onClick(btn));
          actionBar.appendChild(btn);
        });

        pipWin.document.body.appendChild(actionBar);

        pipWin.addEventListener('pagehide', () => {
          docPipWindowRef.current = null;
          docPipCanvasRef.current = null;
          setIsPipActive(false);
          onPipStateChange?.(false);
        });

        setIsPipActive(true);
        setIsFloatingInApp(false);
        onPipStateChange?.(true);
        return;
      } catch (err) {
        console.warn('[PiP HUD] Document PiP failed, falling back to Video PiP:', err);
      }
    }

    // 1. Try Native Video OS PiP if available (Android Chrome, Apple iOS WebKit, or fallback)
    if (!forceInApp && nativePipAvailable && canvas && video) {
      try {
        if (!streamRef.current) {
          const stream = getCanvasStreamWithAudio(canvas);
          if (stream) {
            streamRef.current = stream;
            video.srcObject = stream;
          }
        }

        try {
          await video.play();
        } catch {
          // ignore
        }

        const webkitVideo = video as unknown as WebkitHTMLVideoElement;

        // Path A: Apple iOS WebKit presentation mode (Safari, Brave on iOS)
        if (typeof webkitVideo.webkitSetPresentationMode === 'function') {
          try {
            webkitVideo.webkitSetPresentationMode('picture-in-picture');
            setTimeout(() => {
              if (webkitVideo.webkitPresentationMode === 'picture-in-picture') {
                setIsPipActive(true);
                setIsFloatingInApp(false);
                onPipStateChange?.(true);
              } else {
                setIsFloatingInApp(true);
                setIsPipActive(true);
                onPipStateChange?.(true);
              }
            }, 300);
            return;
          } catch (err) {
            console.warn('[PiP HUD] Apple WebKit presentation mode failed:', err);
          }
        }

        // Path B: Standard W3C requestPictureInPicture (Chrome, Edge, Android)
        if (typeof video.requestPictureInPicture === 'function') {
          await video.requestPictureInPicture();
          setIsPipActive(true);
          setIsFloatingInApp(false);
          onPipStateChange?.(true);
          return;
        }
      } catch (err) {
        console.warn('[PiP HUD] Native OS PiP failed, opening 60 FPS Floating In-App HUD:', err);
      }
    }

    // 2. Mobile & iOS Guaranteed Fallback: 60 FPS Floating In-App Cockpit Ribbon
    setIsFloatingInApp(true);
    setIsPipActive(true);
    onPipStateChange?.(true);
  }, [nativePipAvailable, onPipStateChange, onQuickStatus, onFocusApp]);

  // Toggle handler for button taps
  const togglePip = useCallback(() => {
    if (isPipActive || isFloatingInApp) {
      closePip();
    } else {
      openPip();
    }
  }, [isPipActive, isFloatingInApp, closePip, openPip]);

  // Handle Dock Position toggle & persist to preferences
  const handleDockToggle = useCallback(() => {
    setHudDockPosition((pos) => {
      const next = pos === 'bottom' ? 'top' : 'bottom';
      savePipPreferences({ dockPosition: next });
      return next;
    });
  }, []);

  // Auto-launch HUD exactly once if enabled in rider preferences
  useEffect(() => {
    if (autoOpenedRef.current) return;
    const prefs = getPipPreferences();
    if (prefs.autoOpenOnRide) {
      autoOpenedRef.current = true;
      openPip();
    }
  }, [openPip]);

  // Handle Native OS PiP event listeners (Standard W3C + Apple WebKit for iOS)
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onEnter = () => {
      setIsPipActive(true);
      setIsFloatingInApp(false);
      onPipStateChange?.(true);
    };

    const onLeave = () => {
      setIsPipActive(false);
      onPipStateChange?.(false);
    };

    const handleWebkitPresentation = () => {
      const webkitVideo = video as unknown as WebkitHTMLVideoElement;
      const mode = webkitVideo.webkitPresentationMode;
      if (mode === 'picture-in-picture') {
        setIsPipActive(true);
        setIsFloatingInApp(false);
        onPipStateChange?.(true);
      } else if (mode === 'inline') {
        setIsPipActive(false);
        onPipStateChange?.(false);
      }
    };

    video.addEventListener('enterpictureinpicture', onEnter);
    video.addEventListener('leavepictureinpicture', onLeave);
    video.addEventListener('webkitpresentationmodechanged', handleWebkitPresentation);

    return () => {
      video.removeEventListener('enterpictureinpicture', onEnter);
      video.removeEventListener('leavepictureinpicture', onLeave);
      video.removeEventListener('webkitpresentationmodechanged', handleWebkitPresentation);
    };
  }, [onPipStateChange]);

  return (
    <>
      {createPortal(<>
      {/* 60 FPS Vertical Floating In-App HUD Container (Single Persistent DOM Node) */}
      <div
        style={{
          position: 'fixed',
          ...(isFloatingInApp
            ? {
                ...(hudDockPosition === 'bottom'
                  ? { bottom: 'calc(96px + env(safe-area-inset-bottom, 0px))' }
                  : { top: 'calc(76px + env(safe-area-inset-top, 0px))' }),
                right: 10,
                width: 'min(64vw, 220px)',
                transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)`,
                zIndex: 9999,
                opacity: 1,
                pointerEvents: 'auto',
                visibility: 'visible',
              }
            : {
                top: -9999,
                left: -9999,
                width: 220,
                opacity: 0,
                pointerEvents: 'none',
                visibility: 'hidden',
              }),
          backgroundColor: 'rgba(8, 10, 15, 0.96)',
          backdropFilter: 'blur(16px)',
          WebkitBackdropFilter: 'blur(16px)',
          border: '1.5px solid rgba(240, 194, 58, 0.8)',
          borderRadius: 16,
          padding: 7,
          boxSizing: 'border-box',
          boxShadow: '0 12px 36px rgba(0, 0, 0, 0.8), 0 0 15px rgba(240, 194, 58, 0.2)',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          touchAction: 'manipulation',
          transition: 'opacity 0.15s ease',
        }}
      >
        {/* Header strip: Draggable handle, Title, Sent indicator, Compact toggle, Dock position switch, Close */}
        <div
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('button')) return;
            dragStartRef.current = {
              pointerX: e.clientX,
              pointerY: e.clientY,
              origX: dragOffset.x,
              origY: dragOffset.y,
            };
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!dragStartRef.current) return;
            const dx = e.clientX - dragStartRef.current.pointerX;
            const dy = e.clientY - dragStartRef.current.pointerY;
            setDragOffset({ x: dragStartRef.current.origX + dx, y: dragStartRef.current.origY + dy });
          }}
          onPointerUp={() => {
            dragStartRef.current = null;
          }}
          onPointerCancel={() => {
            dragStartRef.current = null;
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '2px 2px',
            cursor: 'grab',
            touchAction: 'none',
            userSelect: 'none',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ fontSize: 11, opacity: 0.7 }}>⋮⋮</span>
            <span
              style={{
                fontSize: 10,
                fontWeight: 900,
                letterSpacing: 0.6,
                textTransform: 'uppercase',
                color: sentBadge ? '#10B981' : '#F0C23A',
              }}
            >
              {sentBadge ? `✓ ${sentBadge}` : 'Live HUD'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              onClick={() => setIsCompact((v) => !v)}
              style={{
                background: isCompact ? 'rgba(240, 194, 58, 0.2)' : 'rgba(255, 255, 255, 0.08)',
                border: isCompact ? '1px solid #F0C23A' : '1px solid rgba(255, 255, 255, 0.15)',
                color: isCompact ? '#F0C23A' : '#FFFFFF',
                borderRadius: 8,
                padding: '3px 6px',
                fontSize: 10,
                fontWeight: 700,
                cursor: 'pointer',
                touchAction: 'manipulation',
              }}
              title={isCompact ? 'Expand full HUD' : 'Compact view'}
            >
              {isCompact ? '⤢ Full' : '⤡ Mini'}
            </button>

            <button
              type="button"
              onClick={handleDockToggle}
              style={{
                background: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.15)',
                color: '#FFFFFF',
                borderRadius: 8,
                padding: '3px 6px',
                fontSize: 10,
                fontWeight: 700,
                cursor: 'pointer',
                touchAction: 'manipulation',
              }}
              title={hudDockPosition === 'bottom' ? 'Dock to top' : 'Dock to bottom'}
            >
              {hudDockPosition === 'bottom' ? '⬆' : '⬇'}
            </button>

            <button
              type="button"
              onClick={closePip}
              style={{
                width: 24,
                height: 24,
                borderRadius: '50%',
                background: 'rgba(239, 68, 68, 0.2)',
                border: '1px solid #EF4444',
                color: '#EF4444',
                fontSize: 11,
                fontWeight: 900,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 0,
                touchAction: 'manipulation',
              }}
              title="Close Floating HUD"
              aria-label="Close Floating HUD"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Persistent 60 FPS Canvas in 3x HiDPI Vertical / Mini Ratio */}
        <div
          style={{
            width: '100%',
            overflow: 'hidden',
            borderRadius: 10,
          }}
        >
          <canvas
            ref={canvasRef}
            width={HUD_WIDTH * HUD_SCALE}
            height={(isCompact ? MINI_HEIGHT : HUD_HEIGHT) * HUD_SCALE}
            style={{
              width: '100%',
              height: 'auto',
              display: 'block',
              background: '#090B0E',
            }}
          />
        </div>

        {/* Interactive 1-Tap Glove-Friendly Quick Actions */}
        {onQuickStatus && (
          <div style={{ display: 'flex', gap: 4 }}>
            {([
              { label: '✋ Wait', value: 'Wait up!' },
              { label: '⛽ Fuel', value: 'Need fuel' },
              { label: '👍 OK', value: 'All good' },
            ] as const).map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => {
                  onQuickStatus(item.value);
                  setSentBadge(item.label);
                  setTimeout(() => setSentBadge(null), 1400);
                }}
                style={{
                  flex: 1, padding: '5px 2px', borderRadius: 8,
                  border: sentBadge === item.label ? '1px solid #10B981' : '1px solid rgba(255,255,255,0.14)',
                  background: sentBadge === item.label ? 'rgba(16,185,129,0.2)' : 'rgba(255,255,255,0.06)',
                  color: '#FFFFFF', fontSize: 10, fontWeight: 700, cursor: 'pointer', touchAction: 'manipulation',
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Video element feeding Native PiP window (must remain within viewport DOM bounds for Apple WebKit) */}
      <video
        ref={videoRef}
        muted
        playsInline
        autoPlay
        aria-hidden="true"
        style={{
          position: 'fixed',
          bottom: 0,
          right: 0,
          width: 4,
          height: 4,
          opacity: 0.001,
          pointerEvents: 'none',
          zIndex: -1,
        }}
      />

      </>, document.body)}

      {/* Custom or Default Trigger Button */}
      {renderTrigger ? (
        renderTrigger({ isPipActive, togglePip, isSupported })
      ) : (
        <button
          type="button"
          onClick={togglePip}
          aria-label={isPipActive ? 'Close floating view' : 'Open floating view'}
          title={isPipActive ? 'Close floating view' : 'Open floating view'}
          style={{
            width: 38, height: 38, borderRadius: 999, flexShrink: 0,
            backgroundColor: isPipActive ? 'var(--pz-warn-bg)' : 'rgba(27, 30, 35, 0.88)',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
            border: isPipActive ? '1.5px solid var(--pz-accent, #F0C23A)' : '1px solid rgba(255,255,255,0.25)',
            color: isPipActive ? 'var(--pz-accent, #F0C23A)' : '#FFFFFF',
            fontSize: 18, cursor: 'pointer',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 2px 8px rgba(0, 0, 0, 0.35)',
            touchAction: 'manipulation', pointerEvents: 'auto', transition: 'all 0.15s ease',
          }}
        >
          <Icon name="eye" />
        </button>
      )}
    </>
  );
};

