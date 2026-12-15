import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { rideService, tripService, chatService, placeService, type RouteOption } from '../services/api';
import RouteLines from '../components/RouteLines';
import RouteOptionsBar from '../components/RouteOptionsBar';
import GroupGlance from '../components/GroupGlance';
import { computeGlance, type GlanceRider } from '../utils/groupGlance';
import { useGlanceRules } from '../hooks/useGlanceRules';
import { triggerAchievementCheck } from '../utils/achievementSound';
import { useAuth } from '../context/AuthContext';
import NavigationAppModal from '../components/NavigationAppModal';
import CaptainAnnouncementModal from '../components/CaptainAnnouncementModal';
import QuickStatusDrawer from '../components/QuickStatusDrawer';
import PinStopModal from '../components/PinStopModal';
import { createRiderMarkerIcon } from '../components/RiderMarkerIcon';
import { RiderRosterRow } from '../components/RiderRosterRow';
import { StopDetailSheet } from '../components/StopDetailSheet';
import { NextStopBottomDock } from '../components/NextStopBottomDock';
import { PresetsTellGroupSheet } from '../components/PresetsTellGroupSheet';
import { NearbyHelpSheet } from '../components/NearbyHelpSheet';
import { OfflineSignalBanner } from '../components/OfflineSignalBanner';
import { RouteDeviationCard } from '../components/RouteDeviationCard';
import { BatterySaverNote } from '../components/BatterySaverNote';
import { MeRideSettingsTab } from '../components/MeRideSettingsTab';
import { RouteProgressStrip } from '../components/RouteProgressStrip';
import { StopApproachCard } from '../components/StopApproachCard';
import { MissedStopPromptCard } from '../components/MissedStopPromptCard';
import { ArrivalOfferBanner } from '../components/ArrivalOfferBanner';
import { PresetCard } from '../components/PresetCard';
import ChatLocationCard from '../components/ChatLocationCard';
import ShareLocationModal from '../components/ShareLocationModal';
import ItineraryStopItem from '../components/ItineraryStopItem';
import ItineraryProposalCard from '../components/ItineraryProposalCard';
import ProposeEditModal from '../components/ProposeEditModal';
import ConvoyInviteCard from '../components/ConvoyInviteCard';
import PublishItineraryModal from '../components/PublishItineraryModal';
import DiscoverTab from '../components/DiscoverTab';
import { isTripPublished } from '../utils/publicItinerary';
import ShareMilestoneModal from '../components/ShareMilestoneModal';
import TripCompletedBanner from '../components/TripCompletedBanner';
import { buildTripMilestoneSummary } from '../utils/tripMilestones';
import { getStoredProposals, addProposal, resolveProposal } from '../utils/itineraryProposals';
import { getFreshness } from '../utils/lastSeen';
import { evaluateRiderDeviation, getMinDistanceToRoute, formatOffRouteDistance } from '../utils/routeDeviation';
import { getBatterySaverPreference, setBatterySaverPreference } from '../utils/batterySaver';
import { calculateRouteProgress, getRouteTotalDistance, evaluateRiderRouteStatus } from '../utils/plannedRouteProgress';
import { evaluateStopApproach, detectArrivalZone, detectMissedStop } from '../utils/stopPinning';
import { getPresetInfo, RIDER_STATUS_PRESETS } from '../utils/statusPresets';
import { CAPTAIN_ALERT_VIBRATION_PATTERN, CAPTAIN_SENT_VIBRATION_PATTERN } from '../utils/captainAnnouncement';
import { parseLocationFromMessage, isStopConfirmedInItinerary, formatLocationShareMessage } from '../utils/tripChatItinerary';
import { getCachedNearbyServices, makeServicePinIcon } from '../utils/nearbyServices';
import TrackingPausedBanner from '../components/TrackingPausedBanner';
import GlancePip from '../components/GlancePip';
import type { PipState } from '../utils/glancePipDraw';
import { ScreenTouchLockOverlay } from '../components/ScreenTouchLockOverlay';
import { backgroundTrackingEngine } from '../utils/backgroundTracking';
import type { RiderDeviationTracker, OffRouteAlert } from '../utils/routeDeviation';
import type { RouteProgressRider, RouteMilestoneStop } from '../components/RouteProgressStrip';
import type { DeliveryReceipt } from '../utils/statusPresets';
import type { ItineraryProposal } from '../utils/itineraryProposals';
import type { NearbyServiceItem } from '../utils/nearbyServices';
import type { BackgroundTrackingStatus } from '../utils/backgroundTracking';

import { offlinePositionQueue, OfflineQueueState } from '../lib/offlinePositionQueue';
import type { PinnedStopData } from '../components/PinStopModal';
import type { RiderArrivalInfo } from '../utils/riderArrival';
import type { RiderRosterData } from '../components/RiderRosterRow';
import Icon, { iconSvg } from '../components/Icon';
import { saveResumeRide, clearResumeRide } from '../utils/rideResume';
import Freeze from '../components/Freeze';
import RideReadyModal from '../components/RideReadyModal';
import {
  loadChecked, isReadyDone, saveReady, loadFuelState, saveFuelState, rangeLeftKm, FuelState,
} from '../utils/rideReady';
import ExpenseTracker from '../components/ExpenseTracker';

const RIDER_COLORS = ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#84cc16'];

interface NavStep { instruction: string; distance: number; duration: number; }

function formatManeuver(maneuver: { type: string; modifier?: string }, name: string): string {
  const road = name ? ` on ${name}` : '';
  const { type, modifier: mod } = maneuver;
  if (type === 'depart') return `Depart${road}`;
  if (type === 'arrive') return 'Arrive at destination';
  if (type === 'turn') return `Turn ${mod ?? ''}${road}`;
  if (type === 'new name') return `Continue${road}`;
  if (type === 'merge') return `Merge${mod ? ' ' + mod : ''}${road}`;
  if (type === 'on ramp') return `Take ramp${road}`;
  if (type === 'off ramp') return `Take exit${road}`;
  if (type === 'fork') return `Keep ${mod ?? 'straight'}${road}`;
  if (type === 'roundabout') return `Enter roundabout${road}`;
  return `Continue${road}`;
}

function stepIcon(instr: string): string {
  const l = instr.toLowerCase();
  if (l.includes('arrive')) return 'flag';
  if (l.includes('depart')) return 'warning';
  if (l.includes('left')) return '↰';
  if (l.includes('right')) return '↱';
  if (l.includes('roundabout')) return '⟳';
  return '↑';
}

function fmtDist(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

async function geocodePlaceName(place: string): Promise<[number, number] | null> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(place)}&format=json&limit=1&countrycodes=in`,
      { headers: { 'Accept-Language': 'en', 'User-Agent': 'Payanam-App' } }
    );
    const data = await res.json();
    if (data?.[0]) return [parseFloat(data[0].lat), parseFloat(data[0].lon)];
  } catch { /* silent */ }
  return null;
}

async function fetchOsrmRoute(waypoints: [number, number][]): Promise<{ route: [number, number][]; steps: NavStep[] }> {
  if (waypoints.length < 2) return { route: waypoints, steps: [] };
  const coords = waypoints.map(([lat, lng]) => `${lng},${lat}`).join(';');
  try {
    const res = await fetch(`https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=true`);
    const data = await res.json();
    if (data.code === 'Ok' && data.routes?.[0]) {
      const r = data.routes[0];
      const route = (r.geometry.coordinates as [number, number][]).map(([lng, lat]) => [lat, lng] as [number, number]);
      const steps: NavStep[] = (r.legs as Array<{ steps: Array<{ maneuver: { type: string; modifier?: string }; name: string; distance: number; duration: number }> }>)
        .flatMap((leg) => leg.steps.map((s) => ({
          instruction: formatManeuver(s.maneuver, s.name),
          distance: s.distance,
          duration: s.duration,
        })));
      return { route, steps };
    }
  } catch { /* fallback */ }
  return { route: waypoints, steps: [] };
}
function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Navigation arrow for the current user — rotates with heading
function makeMyNavIcon(color: string, heading: number, status: string, isStale: boolean = false) {
  const badge = status ? `<div style="position:absolute;bottom:-20px;left:50%;transform:translateX(-50%);white-space:nowrap;background:var(--pz-surface);color:var(--pz-ink);border:1.5px solid var(--pz-line);font-size:10px;padding:2px 7px;border-radius:8px;font-weight:800;box-shadow:0 3px 8px rgba(0,0,0,0.4);">${status}</div>` : '';
  const fill = isStale ? 'var(--pz-surface)' : 'var(--pz-accent)';
  const stroke = isStale ? color : 'var(--pz-bg)';
  const opacity = isStale ? '0.8' : '1';
  const ringAura = isStale ? '' : `<circle cx="22" cy="22" r="20" fill="var(--pz-accent)" stroke="var(--pz-bg)" stroke-width="2" opacity="0.3"/>`;

  return L.divIcon({
    className: '',
    iconAnchor: [24, 24],
    iconSize: [48, 48 + (status ? 24 : 0)],
    html: `<div style="position:relative;width:48px;height:48px;display:flex;align-items:center;justify-content:center;opacity:${opacity};">
      <div style="transform:rotate(${heading}deg);width:48px;height:48px;display:flex;align-items:center;justify-content:center;">
        <svg width="44" height="44" viewBox="0 0 44 44">
          ${ringAura}
          <polygon points="22,4 34,38 22,30 10,38" fill="${fill}" stroke="${stroke}" stroke-width="2.5"/>
          <circle cx="22" cy="22" r="5" fill="var(--pz-bg)"/>
        </svg>
      </div>
      ${badge}
    </div>`,
  });
}

// Circle icon for other riders - replaced by createRiderMarkerIcon

function makeStopIcon(placeName?: string, itemType?: string, orderIndex?: number) {
  const iconEmoji = itemType === 'fuel' ? 'fuel' : itemType === 'food' ? 'food' : itemType === 'rest' ? 'coffee' : 'pin';
  const label = placeName ? placeName.slice(0, 14) : `Stop ${orderIndex ?? ''}`;
  return L.divIcon({
    className: 'stop-milestone-marker',
    iconAnchor: [12, 12],
    iconSize: [24, 24],
    html: `
      <div style="position:relative;display:flex;flex-direction:column;align-items:center;">
        <div style="width:24px;height:24px;background:var(--pz-surface);border:2px solid var(--pz-accent);border-radius:50%;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 8px rgba(0,0,0,0.6);font-size:11px;color:var(--pz-accent);">
          ${iconSvg(iconEmoji, 16)}
        </div>
        <div style="position:absolute;top:26px;background:var(--pz-bg);color:var(--pz-ink);border:1px solid var(--pz-line);padding:1px 6px;border-radius:6px;font-size:9px;font-weight:800;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.5);letter-spacing:-0.2px;">
          ${label}
        </div>
      </div>
    `,
  });
}

function makePinnedStopIcon(type: string) {
  const icon = type === 'fuel_stop' ? 'fuel' : type === 'meal' ? 'food' : type === 'rest' ? 'coffee' : 'pin';
  return L.divIcon({
    className: '',
    iconAnchor: [20, 20],
    iconSize: [40, 40],
    html: `<div style="position:relative;width:40px;height:40px;display:flex;align-items:center;justify-content:center;">
      <div style="position:absolute;inset:0;background:#f59e0b;opacity:0.35;border-radius:50%;animation:ping 1.5s cubic-bezier(0,0,0.2,1) infinite;"></div>
      <div style="width:34px;height:34px;background:#f59e0b;border:2px solid #fff;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:18px;box-shadow:0 4px 10px rgba(0,0,0,0.5);color:#fff;">
        ${iconSvg(icon, 16)}
      </div>
    </div>`,
  });
}

function playAlertChime(type: 'urgent' | 'chime' | 'alert' = 'chime') {
  try {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type === 'urgent' || type === 'alert' ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(type === 'alert' ? 659.25 : (type === 'urgent' ? 784 : 587.33), ctx.currentTime);
    osc.frequency.setValueAtTime(type === 'alert' ? 523.25 : (type === 'urgent' ? 880 : 880), ctx.currentTime + 0.12);

    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.4);
  } catch { /* silent */ }
}

interface RiderLocation {
  user_id: string; user_name: string; lat: number; lng: number;
  speed_kmh: number; heading?: number; quick_status: string; updated_at: string;
}

interface RideMessage {
  id: string; user_id: string; user_name: string;
  message: string; message_type: string; created_at: string;
}

interface ItineraryStop {
  id: string; place: string; lat: number | null; lng: number | null;
  day_number: number; order_index: number; item_type?: string; description?: string;
}

interface Session {
  id: string; trip_id: string; started_by: string; status: string;
  trips: {
    id: string; title: string; from_place: string; to_place: string;
    from_lat?: number | null; from_lng?: number | null;
    to_lat?: number | null; to_lng?: number | null;
    days?: number;
    bike_type?: string;
    preferences?: string;
  };
  itinerary: ItineraryStop[];
}

// Continuously follows user position; stops following when user drags map
function MapFollow({
  lat,
  lng,
  following,
  focusTarget,
  onDrag,
}: {
  lat: number;
  lng: number;
  following: boolean;
  focusTarget?: [number, number] | null;
  onDrag: () => void;
}) {
  const map = useMap();
  const onDragRef = useRef(onDrag);
  onDragRef.current = onDrag;

  useEffect(() => {
    if (focusTarget) {
      map.setView(focusTarget, Math.max(map.getZoom(), 17), { animate: true, duration: 0.6 });
    } else if (following) {
      map.setView([lat, lng], Math.max(map.getZoom(), 17), { animate: true, duration: 0.6, easeLinearity: 0.4 });
    }
  }, [lat, lng, following, focusTarget, map]);

  useEffect(() => {
    const handler = () => onDragRef.current();
    map.on('dragstart', handler);
    return () => { map.off('dragstart', handler); };
  }, [map]);

  return null;
}

function MapResizer({ splitView }: { splitView: boolean }) {
  const map = useMap();
  useEffect(() => {
    // Invalidate size immediately and during CSS transition so tiles load across 100% of the canvas
    map.invalidateSize();
    const t1 = setTimeout(() => map.invalidateSize(), 50);
    const t2 = setTimeout(() => map.invalidateSize(), 150);
    const t3 = setTimeout(() => map.invalidateSize(), 300);
    const t4 = setTimeout(() => map.invalidateSize(), 550);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      clearTimeout(t4);
    };
  }, [splitView, map]);

  return null;
}

type TabType = 'map' | 'chat' | 'riders' | 'nav' | 'plan' | 'discover' | 'me';

export default function RidePage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [ended, setEnded] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [myLat, setMyLat] = useState<number | null>(null);
  const [myLng, setMyLng] = useState<number | null>(null);
  const [riders, setRiders] = useState<RiderLocation[]>([]);
  const [messages, setMessages] = useState<RideMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [sending, setSending] = useState(false);
  // /ride/:id?tab=chat opens straight into a tab (used by the Chat tab in the app shell).
  const [planSection, setPlanSection] = useState<'itinerary' | 'money'>('itinerary');
  const [tab, setTab] = useState<TabType>(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    return t === 'chat' || t === 'plan' || t === 'riders' || t === 'nav' || t === 'discover' || t === 'me' ? t : 'map';
  });
  // Make the phone/browser back gesture behave like the header arrow: from any convoy tab
  // it returns to the ride map instead of leaving the ride.
  const tabEntryPushed = useRef(false);
  useEffect(() => {
    if (tab !== 'map' && !tabEntryPushed.current) {
      window.history.pushState({ ...(window.history.state || {}), rideTab: true }, '');
      tabEntryPushed.current = true;
    } else if (tab === 'map' && tabEntryPushed.current) {
      tabEntryPushed.current = false;
      window.history.back();
    }
  }, [tab]);
  useEffect(() => {
    const onPop = () => {
      if (tabEntryPushed.current) {
        tabEntryPushed.current = false;
        setTab('map');
        setPlanSection('itinerary');
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const [showStatusDrawer, setShowStatusDrawer] = useState(false);
  const [myStatus, setMyStatus] = useState('');
  const [sosActive, setSosActive] = useState(false);
  const [newMsgCount, setNewMsgCount] = useState(0);
  const [following, setFollowing] = useState(true);
  const [myHeading, setMyHeading] = useState(0);
  const [mySpeedKmh, setMySpeedKmh] = useState(0);
  const [osrmRoute, setOsrmRoute] = useState<[number, number][]>([]);
  const [navSteps, setNavSteps] = useState<NavStep[]>([]);
  const [endingRide, setEndingRide] = useState(false);
  const [showEndRideConfirm, setShowEndRideConfirm] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [isScreenLocked, setIsScreenLocked] = useState(false);

  const handleToggleScreenLock = useCallback(() => {
    setIsScreenLocked((prev) => {
      const next = !prev;
      if (next) {
        setToast('Screen locked: Accidental pouch touches blocked. Live navigation active.');
        // Ensure wakeLock is active so phone screen doesn't turn off in pouch
        if (!wakeLockActive && 'wakeLock' in navigator) {
          (navigator as Navigator & { wakeLock?: { request: (type: string) => Promise<WakeLockSentinel> } }).wakeLock?.request('screen')
            .then((sentinel) => {
              wakeLockRef.current = sentinel;
              setWakeLockActive(true);
            })
            .catch(() => {});
        }
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          try {
            navigator.vibrate([30, 40]);
          } catch {
            /* ignore vibrate failure */
          }
        }
      } else {
        setToast('Screen unlocked');
      }
      return next;
    });
  }, [wakeLockActive]);

  // Feature P1: Background tracking reliability status
  const [trackingStatus, setTrackingStatus] = useState<BackgroundTrackingStatus>(
    () => backgroundTrackingEngine.getStatus()
  );

  useEffect(() => {
    const unsub = backgroundTrackingEngine.subscribe(setTrackingStatus);
    return unsub;
  }, []);

  useEffect(() => {
    backgroundTrackingEngine.setWakeLockActive(wakeLockActive);
  }, [wakeLockActive]);

  // High Priority Stops & Communication State
  const [pinnedStop, setPinnedStop] = useState<PinnedStopData | null>(null);
  const [ridersArrival, setRidersArrival] = useState<Record<string, RiderArrivalInfo>>({});
  const [showPinModal, setShowPinModal] = useState(false);
  const [showAnnouncementModal, setShowAnnouncementModal] = useState(false);
  const [activeAnnouncement, setActiveAnnouncement] = useState<{
    title: string;
    message: string;
    icon: string;
    urgency: string;
    timestamp: string;
  } | null>(null);
  const [navTarget, setNavTarget] = useState<{ name: string; lat: number; lng: number } | null>(null);
  const [showNavModal, setShowNavModal] = useState(false);
  const [toast, setToast] = useState('');

  // Mobile Mockup UX & Last-seen State
  const [splitView, setSplitView] = useState(true);
  const [showStopDetailSheet, setShowStopDetailSheet] = useState(false);
  const [showTellGroupSheet, setShowTellGroupSheet] = useState(false);
  const [showNearbyHelp, setShowNearbyHelp] = useState(false);
  const [showServicePins, setShowServicePins] = useState(true);
  const [corridorServices, setCorridorServices] = useState<NearbyServiceItem[]>([]);

  useEffect(() => {
    setCorridorServices(getCachedNearbyServices());
  }, [showNearbyHelp]);
  const [showShareLocationModal, setShowShareLocationModal] = useState(false);
  const [showProposeModal, setShowProposeModal] = useState(false);
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [showMilestoneModal, setShowMilestoneModal] = useState(false);
  const [proposals, setProposals] = useState<ItineraryProposal[]>([]);
  const [focusTarget, setFocusTarget] = useState<[number, number] | null>(null);
  const myLastUpdatedRef = useRef<string | null>(null);

  // Feature B: Offline Position Queue & Rider Trails State
  const [queueState, setQueueState] = useState<OfflineQueueState>({
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    pendingCount: 0,
    lastSyncedAt: null,
    isSyncing: false,
  });
  const [justSynced, setJustSynced] = useState(false);
  const [riderTrails, setRiderTrails] = useState<Record<string, Array<[number, number]>>>({});
  const isSyncingBatchRef = useRef(false);
  // Last position the server was sent. Sending is movement-based, with a heartbeat when standing still.
  const lastSentRef = useRef<{ lat: number; lng: number; t: number } | null>(null);
  // The rider's route is only fetched again when they leave it, not on a timer.
  const osrmRouteRef = useRef<[number, number][]>([]);
  const refreshRouteRef = useRef<(() => void) | null>(null);
  const lastRouteFetchRef = useRef(0);
  // Every road found for this ride (fastest, shortest, others) and which one the rider chose.
  const [routeOptions, setRouteOptions] = useState<RouteOption[]>([]);
  // Trip totals from the first routing, so the cards do not shrink as the rider moves or reroutes.
  const routeTotalsRef = useRef<Record<string, Pick<RouteOption, 'label' | 'durationMin' | 'distanceKm' | 'extraMin' | 'extraKm' | 'via'>>>({});
  const routeCards = useMemo(() => routeOptions.map((o) => {
    const t = routeTotalsRef.current[o.id];
    return t && t.label === o.label ? { ...o, ...t } : o;
  }), [routeOptions]);
  const [routeChoice, setRouteChoice] = useState<string>('fastest');

  // Feature C: Route Deviation Tracker State
  const [deviationTrackers, setDeviationTrackers] = useState<Record<string, RiderDeviationTracker>>({});
  const [dismissedDeviations, setDismissedDeviations] = useState<Set<string>>(new Set());

  // Feature D: Battery-saver mode State (Me > Ride settings > Battery saver)
  const [batterySaver, setBatterySaver] = useState<boolean>(() => getBatterySaverPreference());
  const lastBroadcastTimeRef = useRef<number>(0);

  const handleToggleBatterySaver = useCallback((enabled: boolean) => {
    setBatterySaver(enabled);
    setBatterySaverPreference(enabled);
    backgroundTrackingEngine.setBatterySaver(enabled);
    setToast(enabled ? 'Battery saver enabled (30s update rate)' : 'Standard telemetry restored (10s rate)');
    setTimeout(() => setToast(''), 3000);
  }, []);

  // Feature J: Arrival detection offer and Missed stop prompt states
  const [arrivalOfferDismissed, setArrivalOfferDismissed] = useState(false);
  const [missedPromptDismissed, setMissedPromptDismissed] = useState(false);
  const minDistToPinnedStopKmRef = useRef<number>(Infinity);

  useEffect(() => {
    setArrivalOfferDismissed(false);
    setMissedPromptDismissed(false);
    minDistToPinnedStopKmRef.current = Infinity;
  }, [pinnedStop?.name, pinnedStop?.lat, pinnedStop?.lng]);

  // Feature G: Message Delivery Receipts State (Per-rider delivery tracking)
  const [deliveryReceipts, setDeliveryReceipts] = useState<Record<string, DeliveryReceipt[]>>({});

  // Auto-refresh interval (5s) for real-time age badges and hollow markers
  const [, setTicker] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTicker((t) => t + 1), 5000);
    return () => clearInterval(timer);
  }, []);

  const watchIdRef = useRef<number | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const dbSyncRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const myPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);

  const userName = user?.fullName ?? user?.email ?? 'Rider';

  // Load session. A network failure retries instead of showing the ride as ended.
  const location = useLocation();
  useEffect(() => {
    if (!sessionId) return;
    let alive = true;
    let tries = 0;
    const load = () => {
      rideService.getSessionById(sessionId)
        .then((d) => {
          if (!alive) return;
          if (d.session.status !== 'active') { setEnded(true); clearResumeRide(); }
          else {
            saveResumeRide({ sessionId, tripId: d.session.trip_id, title: d.session.trips?.title });
            if ((location.state as { resumed?: boolean } | null)?.resumed) {
              setToast('Welcome back. Your ride was resumed where you left it.');
              setTimeout(() => setToast(''), 4000);
            }
          }
          setSession(d.session);
          setLoading(false);
        })
        .catch((err: { response?: { status?: number } }) => {
          if (!alive) return;
          if (!err?.response && tries < 5) { tries += 1; setTimeout(load, 3000); return; }
          setEnded(true);
          setLoading(false);
        });
    };
    load();
    return () => { alive = false; };
  }, [sessionId]);

  // Feature 1A: Load itinerary proposals for current trip
  useEffect(() => {
    const tripId = session?.trip_id || sessionId || 'default_trip';
    setProposals(getStoredProposals(tripId));
  }, [session?.trip_id, sessionId]);

  // Fetch road-following route from trip plan: start → itinerary stops → destination
  // Loads immediately from trip plan (Plan tab) even before GPS, and again if the rider leaves the route
  const routeFetchedRef = useRef(false);
  useEffect(() => {
    if (!session) return;

    const buildRoute = async (reroute = false) => {
      const { trips } = session;
      const stopCoords: [number, number][] = (session.itinerary ?? [])
        .filter((s) => s.lat && s.lng)
        .map((s) => [s.lat as number, s.lng as number]);

      // The whole trip is routed from its start, so the time and distance on the cards are fixed trip
      // totals. Only after the rider leaves the road is a new road drawn from where they are.
      let startPoint: [number, number] | null = null;
      if (reroute && myPosRef.current) {
        startPoint = [myPosRef.current.lat, myPosRef.current.lng];
      } else if (trips.from_lat && trips.from_lng) {
        startPoint = [trips.from_lat, trips.from_lng];
      } else if (trips.from_place) {
        startPoint = await geocodePlaceName(trips.from_place);
      } else if (myPosRef.current) {
        startPoint = [myPosRef.current.lat, myPosRef.current.lng];
      }

      let destination: [number, number] | null = null;
      if (trips.to_lat && trips.to_lng) {
        destination = [trips.to_lat, trips.to_lng];
      } else if (trips.to_place) {
        destination = await geocodePlaceName(trips.to_place);
      }

      const waypoints: [number, number][] = [
        ...(startPoint ? [startPoint] : []),
        ...stopCoords,
        ...(destination ? [destination] : []),
      ];
      if (waypoints.length < 2) return;

      lastRouteFetchRef.current = Date.now();
      routeFetchedRef.current = true;
      const options = await placeService.routes(waypoints.map(([lat, lng]) => ({ lat, lng }))).catch(() => [] as RouteOption[]);
      if (options.length > 0) {
        // The rider's earlier pick for this trip is kept, as long as that road still exists.
        let pref: string | null = null;
        try { pref = localStorage.getItem(`pz-route-pref:${trips.id ?? session.trip_id}`); } catch { /* ignore */ }
        setRouteChoice((cur) => (options.some((o) => o.id === cur) ? cur : (pref && options.some((o) => o.id === pref) ? pref : 'fastest')));
        if (!reroute) {
          routeTotalsRef.current = Object.fromEntries(options.map((o) => [o.id, { label: o.label, durationMin: o.durationMin, distanceKm: o.distanceKm, extraMin: o.extraMin, extraKm: o.extraKm, via: o.via }]));
        }
        setRouteOptions(options);
        return;
      }
      // The server could not route: draw and navigate with a direct request, as before.
      const { route, steps } = await fetchOsrmRoute(waypoints);
      setRouteOptions([]);
      osrmRouteRef.current = route;
      setOsrmRoute(route);
      setNavSteps(steps);
    };

    // Fetched when the ride opens and when the plan changes. After that only when the rider leaves
    // the route (see the GPS watch), so there is no timer.
    refreshRouteRef.current = () => { void buildRoute(true); };
    void buildRoute(false);
    return () => { refreshRouteRef.current = null; };
  }, [session]);

  // The road being followed: the chosen option's line and turn list.
  useEffect(() => {
    if (routeOptions.length === 0) return;
    const o = routeOptions.find((x) => x.id === routeChoice) ?? routeOptions[0];
    osrmRouteRef.current = o.coordinates;
    setOsrmRoute(o.coordinates);
    setNavSteps(o.steps.map((st) => ({ instruction: formatManeuver({ type: st.type, modifier: st.modifier }, st.name), distance: st.distance, duration: st.duration })));
  }, [routeOptions, routeChoice]);

  const chooseRoute = useCallback((id: string) => {
    setRouteChoice(id);
    try { localStorage.setItem(`pz-route-pref:${session?.trips?.id ?? session?.trip_id}`, id); } catch { /* ignore */ }
  }, [session]);

  // Wake Lock + background visibility tracking
  useEffect(() => {
    if (!session || ended) return;

    const acquireWakeLock = async () => {
      if ('wakeLock' in navigator) {
        try {
          wakeLockRef.current = await (navigator as Navigator & { wakeLock: { request: (type: string) => Promise<WakeLockSentinel> } }).wakeLock.request('screen');
          setWakeLockActive(true);
          wakeLockRef.current.addEventListener('release', () => setWakeLockActive(false));
        } catch { /* denied or unsupported */ }
      }
    };

    acquireWakeLock();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        // Re-acquire wake lock (it auto-releases when screen locks)
        acquireWakeLock();
        // Immediately sync any fixes queued while in background/screen locked
        syncPendingBatch();
        // Re-broadcast current position immediately after coming back
        if (myPosRef.current && channelRef.current) {
          channelRef.current.send({
            type: 'broadcast', event: 'location',
            payload: { userId: user?.id, userName, lat: myPosRef.current.lat, lng: myPosRef.current.lng, speedKmh: 0, heading: 0, updatedAt: new Date().toISOString() },
          });
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      wakeLockRef.current?.release().catch(() => { });
    };
  }, [session, ended, userName, user?.id]);

  // Feature B: Sync queued positions in batches and in sequence order
  const syncPendingBatch = useCallback(async () => {
    if (!sessionId || !user?.id || isSyncingBatchRef.current) return;
    if (!navigator.onLine) {
      offlinePositionQueue.setOnlineStatus(false);
      return;
    }

    const pending = await offlinePositionQueue.getPendingFixes(sessionId, 50);
    if (pending.length === 0) return;

    isSyncingBatchRef.current = true;
    offlinePositionQueue.setSyncing(true);

    try {
      const res = await rideService.uploadLocationBatch(
        sessionId,
        pending.map((p) => ({
          lat: p.lat,
          lng: p.lng,
          speedKmh: p.speedKmh,
          heading: p.heading,
          userName: p.userName,
          seq: p.seq,
          timestamp: p.timestamp,
        })),
        userName,
      );

      const ids = pending.map((p) => p.id!).filter(Boolean);
      await offlinePositionQueue.markFixesSynced(sessionId, ids);
      offlinePositionQueue.setOnlineStatus(true);
      const newest = pending[pending.length - 1];
      lastSentRef.current = { lat: newest.lat, lng: newest.lng, t: Date.now() };

      // Requirement 5: Group map catches up: Riders' trails fill in and their markers move to current position
      channelRef.current?.send({
        type: 'broadcast',
        event: 'trail_catchup',
        payload: {
          userId: user.id,
          userName,
          latestLocation: res?.latestLocation || {
            lat: pending[pending.length - 1].lat,
            lng: pending[pending.length - 1].lng,
            speed_kmh: pending[pending.length - 1].speedKmh,
            heading: pending[pending.length - 1].heading,
            updated_at: pending[pending.length - 1].timestamp,
          },
          trailPoints: pending.map((p) => [p.lat, p.lng]),
        },
      });

      setJustSynced(true);
      setTimeout(() => setJustSynced(false), 3500);
    } catch (err) {
      console.warn('Batch upload paused due to connection error:', err);
      offlinePositionQueue.setOnlineStatus(false);
    } finally {
      isSyncingBatchRef.current = false;
      offlinePositionQueue.setSyncing(false);
      await offlinePositionQueue.refreshPendingCount(sessionId);
    }
  }, [sessionId, user?.id, userName]);

  // Feature B: Queue listener, network change hooks, and initial trail loading
  useEffect(() => {
    if (!sessionId || !user?.id) return;

    const unsubscribe = offlinePositionQueue.subscribe((st) => {
      setQueueState(st);
    });
    offlinePositionQueue.refreshPendingCount(sessionId);

    // Load local recorded trail from IndexedDB
    offlinePositionQueue.getLocalTrail(sessionId, user.id).then((pts) => {
      if (pts.length > 0) {
        setRiderTrails((prev) => ({ ...prev, [user.id]: pts }));
      }
    });

    // Load group trails from server
    rideService.getRiderTrails(sessionId).then((d) => {
      if (d?.trails) {
        setRiderTrails((prev) => ({ ...d.trails, ...prev }));
      }
    }).catch(() => { });

    const handleOnline = () => {
      offlinePositionQueue.setOnlineStatus(true);
      syncPendingBatch();
    };
    const handleOffline = () => {
      offlinePositionQueue.setOnlineStatus(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      unsubscribe();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [sessionId, user?.id, syncPendingBatch]);

  // Fixes are uploaded when the rider has moved, when the app returns, and when the network comes
  // back. A timer only runs while an upload has failed, to try again. Nothing polls while healthy.
  useEffect(() => {
    if (!sessionId || queueState.isOnline || !navigator.onLine) return;
    const t = setTimeout(() => { void syncPendingBatch(); }, 15000);
    return () => clearTimeout(t);
  }, [sessionId, queueState.isOnline, queueState.isSyncing, queueState.pendingCount, syncPendingBatch]);

  // Start GPS watch — broadcast on every fix, upload to the server when moved
  useEffect(() => {
    if (!sessionId || !session || ended) return;
    if (!navigator.geolocation) { setGpsError('GPS not supported on this device'); return; }

    // Feature P1: Step 1 - Trip starts: Tracking runs with background keepalive & heartbeat watchdog
    backgroundTrackingEngine.startTracking(batterySaver);

    watchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        setGpsError('');
        const { latitude: lat, longitude: lng, speed, heading } = pos.coords;
        setMyLat(lat); setMyLng(lng);
        myPosRef.current = { lat, lng };
        const nowIso = new Date().toISOString();
        myLastUpdatedRef.current = nowIso;
        const speedKmh = speed != null ? speed * 3.6 : 0;
        setMySpeedKmh(speedKmh);
        const hdg = heading ?? 0;
        if (heading != null) setMyHeading(heading);

        // Feature P1: Step 2 - Heartbeat recorded with GPS position fix
        backgroundTrackingEngine.recordFix(lat, lng, pos.coords.accuracy);

        // Auto-arrival detection when within 250m of pinned stop
        if (pinnedStop) {
          const distKm = haversineKm(lat, lng, pinnedStop.lat, pinnedStop.lng);
          if (distKm < 0.25 && user?.id && ridersArrival[user.id]?.status !== 'arrived') {
            handleToggleMyArrival(true);
          }
        }

        if (!user?.id) return;

        // STEP 1: GPS fix recorded — written to phone's local database before app treats it as saved
        try {
          const seq = await offlinePositionQueue.getNextSequence(sessionId, user.id);
          await offlinePositionQueue.enqueueFix({
            sessionId,
            userId: user.id,
            userName,
            lat,
            lng,
            speedKmh,
            heading: hdg,
            seq,
            timestamp: nowIso,
          });
        } catch (err) {
          console.warn('Local position queue write error:', err);
        }

        // STEP 5: Add point to local rider trail immediately so rider sees path even offline
        setRiderTrails((prev) => ({
          ...prev,
          [user.id]: [...(prev[user.id] || []), [lat, lng]],
        }));

        // Feature D: Update rate drops -> "Positions are sent about every 30 s instead of about every 10 s."
        const throttleIntervalMs = batterySaver ? 30000 : 10000;
        const nowMs = Date.now();
        const shouldBroadcast = (nowMs - lastBroadcastTimeRef.current) >= throttleIntervalMs;

        if (navigator.onLine && shouldBroadcast) {
          lastBroadcastTimeRef.current = nowMs;
          channelRef.current?.send({
            type: 'broadcast', event: 'location',
            payload: { userId: user.id, userName, lat, lng, speedKmh, heading: hdg, updatedAt: nowIso },
          });
          // Upload to the server only after moving a real distance. Standing still is covered by the heartbeat.
          const last = lastSentRef.current;
          const movedM = last ? haversineKm(lat, lng, last.lat, last.lng) * 1000 : Infinity;
          if (movedM >= (batterySaver ? 100 : 40)) void syncPendingBatch();

          // Leaving the planned route (more than 250 m from it): fetch a new one from here, at most once a minute.
          const line = osrmRouteRef.current;
          if (line.length > 1 && nowMs - lastRouteFetchRef.current > 60_000) {
            let nearest = Infinity;
            for (const [la, ln] of line) {
              const d = haversineKm(lat, lng, la, ln);
              if (d < nearest) nearest = d;
            }
            if (nearest * 1000 > 250) { lastRouteFetchRef.current = nowMs; refreshRouteRef.current?.(); }
          } else if (line.length <= 1 && nowMs - lastRouteFetchRef.current > 60_000) {
            // No route yet (the first fetch failed or had no start): try again now that there is a position.
            lastRouteFetchRef.current = nowMs;
            refreshRouteRef.current?.();
          }
        } else if (!navigator.onLine) {
          offlinePositionQueue.setOnlineStatus(false);
        }
      },
      (err) => {
        if (err.code === 1) {
          setGpsError('Location permission denied. Please enable GPS.');
        } else if (!myPosRef.current) {
          // err.code 2 (unavailable) or 3 (timeout) during GPS warmup: keep watching, don't block UI
          console.warn('GPS warmup / acquiring fix:', err.message);
        }
      },
      { enableHighAccuracy: !batterySaver, maximumAge: batterySaver ? 15000 : 2000, timeout: 10000 },
    );

    // Heartbeat: when standing still the server still hears from the rider once a minute, so the
    // "may be missing" alert (after 5 minutes of silence) stays accurate.
    dbSyncRef.current = setInterval(() => {
      const last = lastSentRef.current;
      if (!myPosRef.current || !navigator.onLine || (last && Date.now() - last.t < 55_000)) return;
      lastSentRef.current = { ...myPosRef.current, t: Date.now() };
      rideService.updateLocation(sessionId, { ...myPosRef.current, speedKmh: 0, userName }).catch(() => { });
    }, 60_000);

    return () => {
      if (watchIdRef.current != null) navigator.geolocation.clearWatch(watchIdRef.current);
      if (dbSyncRef.current) clearInterval(dbSyncRef.current);
      backgroundTrackingEngine.stopTracking();
    };
  }, [session, ended, sessionId, userName, user?.id, syncPendingBatch, pinnedStop, ridersArrival, batterySaver]);

  // Load initial state + subscribe to Broadcast channel
  useEffect(() => {
    if (!sessionId || !session || ended || !user) return;

    // One-time REST fetch: current rider positions + message history
    rideService.getAllLocations(sessionId).then((d) => setRiders(d.locations ?? [])).catch(() => { });
    rideService.getMessages(sessionId).then((d) => {
      const msgs = d.messages ?? [];
      setMessages(msgs);
      // Restore latest pinned stop from message history
      for (let i = msgs.length - 1; i >= 0; i--) {
        const m = msgs[i];
        if (m.message_type === 'stop_pin') {
          try {
            if (m.message.startsWith('{')) {
              const parsed = JSON.parse(m.message);
              if (parsed.stop) setPinnedStop(parsed.stop);
            } else if (m.message.includes('Pinned Target Stop:')) {
              const stopName = m.message.replace('Pinned Target Stop:', '').trim();
              const foundInItin = (session?.itinerary ?? []).find(s => s.place === stopName && s.lat && s.lng);
              if (foundInItin) {
                setPinnedStop({
                  id: foundInItin.id,
                  name: foundInItin.place,
                  lat: foundInItin.lat!,
                  lng: foundInItin.lng!,
                  type: 'stop',
                });
              }
            }
          } catch { /* silent */ }
          break;
        }
      }
    }).catch(() => { });

    // Supabase Broadcast channel — real-time, no DB writes for locations
    const channel = supabase.channel(`ride:${sessionId}`, {
      config: { broadcast: { self: true } },
    });

    channel
      .on('broadcast', { event: 'location' }, ({ payload }) => {
        setRiders((prev) => {
          const idx = prev.findIndex((r) => r.user_id === payload.userId);
          const entry: RiderLocation = {
            user_id: payload.userId, user_name: payload.userName,
            lat: payload.lat, lng: payload.lng,
            speed_kmh: payload.speedKmh ?? 0, heading: payload.heading ?? 0,
            quick_status: payload.quickStatus ?? (idx >= 0 ? prev[idx].quick_status : ''),
            updated_at: payload.updatedAt,
          };
          if (idx >= 0) { const u = [...prev]; u[idx] = entry; return u; }
          return [...prev, entry];
        });
        if (payload.quickStatus === 'SOS' || payload.quickStatus?.includes('SOS')) setSosActive(true);
        // Requirement 5: Append point to rider's trail
        if (payload.lat && payload.lng && payload.userId) {
          setRiderTrails((prev) => ({
            ...prev,
            [payload.userId]: [...(prev[payload.userId] || []), [payload.lat, payload.lng]],
          }));
        }
      })
      .on('broadcast', { event: 'trail_catchup' }, ({ payload }) => {
        if (!payload || !payload.userId) return;
        // Requirement 5: Group map catches up: Riders' trails fill in and their markers move to current position
        if (payload.latestLocation) {
          setRiders((prev) => {
            const idx = prev.findIndex((r) => r.user_id === payload.userId);
            const entry: RiderLocation = {
              user_id: payload.userId,
              user_name: payload.userName,
              lat: payload.latestLocation.lat,
              lng: payload.latestLocation.lng,
              speed_kmh: payload.latestLocation.speed_kmh ?? 0,
              heading: payload.latestLocation.heading ?? 0,
              quick_status: idx >= 0 ? prev[idx].quick_status : '',
              updated_at: payload.latestLocation.updated_at || new Date().toISOString(),
            };
            if (idx >= 0) { const u = [...prev]; u[idx] = entry; return u; }
            return [...prev, entry];
          });
        }
        if (Array.isArray(payload.trailPoints) && payload.trailPoints.length > 0) {
          setRiderTrails((prev) => ({
            ...prev,
            [payload.userId]: [...(prev[payload.userId] || []), ...payload.trailPoints],
          }));
        }
      })
      .on('broadcast', { event: 'message' }, ({ payload }) => {
        setMessages((prev) => {
          if (prev.some((m) => m.id === payload.id)) return prev; // dedup
          return [...prev, payload as RideMessage];
        });
        if (payload.message_type === 'sos') setSosActive(true);
        if (payload.message_type === 'chat' || payload.message_type === 'preset') setNewMsgCount((c) => c + 1);

        // Feature G Requirement 4: Record delivery receipt and send ack back to group
        if (payload.id && user?.id) {
          const nowIso = new Date().toISOString();
          setDeliveryReceipts((prev) => {
            const list = prev[payload.id] || [];
            if (list.some((r) => r.userId === user.id)) return prev;
            return {
              ...prev,
              [payload.id]: [...list, { userId: user.id, userName, timestamp: nowIso }],
            };
          });

          // Send receipt to sender and convoy
          if (payload.user_id !== user.id) {
            channel.send({
              type: 'broadcast',
              event: 'message_ack',
              payload: {
                messageId: payload.id,
                userId: user.id,
                userName,
                timestamp: nowIso,
              },
            });
          }
        }
      })
      .on('broadcast', { event: 'message_ack' }, ({ payload }) => {
        if (!payload?.messageId || !payload?.userId) return;
        setDeliveryReceipts((prev) => {
          const list = prev[payload.messageId] || [];
          if (list.some((r) => r.userId === payload.userId)) return prev;
          return {
            ...prev,
            [payload.messageId]: [
              ...list,
              {
                userId: payload.userId,
                userName: payload.userName || 'Rider',
                timestamp: payload.timestamp || new Date().toISOString(),
              },
            ],
          };
        });
      })
      .on('broadcast', { event: 'status' }, ({ payload }) => {
        setRiders((prev) => prev.map((r) =>
          r.user_id === payload.userId ? { ...r, quick_status: payload.quickStatus } : r
        ));
      })
      .on('broadcast', { event: 'stop_pin' }, ({ payload }) => {
        setPinnedStop(payload.stop);
        setRidersArrival({});
        if (payload.stop) {
          playAlertChime('chime');
          setToast(`Convoy Target Stop: ${payload.stop.name}`);
          setTimeout(() => setToast(''), 3500);
        }
      })
      .on('broadcast', { event: 'stop_arrival' }, ({ payload }) => {
        setRidersArrival((prev) => ({
          ...prev,
          [payload.userId]: {
            userId: payload.userId,
            userName: payload.userName,
            status: payload.status,
            arrivedAt: payload.arrivedAt,
            distanceKm: payload.distanceKm,
          },
        }));
        if (payload.status === 'arrived') {
          playAlertChime('chime');
          setToast(`${payload.userName} arrived at stop!`);
          setTimeout(() => setToast(''), 3500);
        }
      })
      .on('broadcast', { event: 'stop_prealert' }, ({ payload }) => {
        playAlertChime('chime');
        setToast(`Pre-alert: Approaching ${payload.stopName} in ${payload.distanceKm ? `${payload.distanceKm.toFixed(1)} km` : '2 km'} (~${payload.etaMinutes || 4} min) · Prepare to regroup!`);
        setTimeout(() => setToast(''), 4500);
      })
      .on('broadcast', { event: 'stop_arrival_alert' }, ({ payload }) => {
        playAlertChime('urgent');
        setToast(`Convoy reached ${payload.stopName}! (${payload.userName} is here)`);
        setTimeout(() => setToast(''), 4500);
      })
      .on('broadcast', { event: 'announcement' }, ({ payload }) => {
        setActiveAnnouncement(payload);
        playAlertChime('urgent');
        // Feature K Requirement 4: Members get the alert with a distinct vibration pattern
        if ('vibrate' in navigator) {
          navigator.vibrate(CAPTAIN_ALERT_VIBRATION_PATTERN);
        }
      })
      .on('broadcast', { event: 'route_deviation' }, ({ payload }) => {
        if (!payload || !payload.userId) return;
        playAlertChime('alert');
        setToast(`Route Deviation: ${payload.userName} is ${formatOffRouteDistance(payload.distanceMeters)} off the route`);
        setTimeout(() => setToast(''), 4000);
        setDeviationTrackers((prev) => ({
          ...prev,
          [payload.userId]: {
            userId: payload.userId,
            userName: payload.userName,
            lat: payload.lat,
            lng: payload.lng,
            distanceMeters: payload.distanceMeters,
            firstOffRouteAt: Date.now() - ((payload.durationSeconds || 120) * 1000),
            durationSeconds: payload.durationSeconds || 120,
            isDeviated: true,
            lastEvaluatedAt: Date.now(),
          },
        }));
      })
      .on('broadcast', { event: 'route_restored' }, ({ payload }) => {
        if (!payload || !payload.userId) return;
        setDeviationTrackers((prev) => {
          if (!prev[payload.userId]) return prev;
          const updated = { ...prev };
          delete updated[payload.userId];
          return updated;
        });
        setToast(`${payload.userName} returned to the route`);
        setTimeout(() => setToast(''), 3000);
      })
      .on('broadcast', { event: 'itinerary_updated' }, ({ payload }) => {
        const newStop = payload?.stop;
        if (newStop) {
          setSession((prev) => {
            if (!prev) return prev;
            const currentList = prev.itinerary ?? [];
            const exists = currentList.some(
              (s) => s.place.toLowerCase() === newStop.place.toLowerCase() || s.id === newStop.id
            );
            if (exists) return prev;
            return {
              ...prev,
              itinerary: [...currentList, newStop],
            };
          });
          playAlertChime('chime');
          setToast(`Itinerary updated: ${newStop.place} (from chat)`);
          setTimeout(() => setToast(''), 3500);
        }
      })
      .on('broadcast', { event: 'itinerary_proposal' }, ({ payload }) => {
        const prop = payload?.proposal;
        if (prop) {
          setProposals((prev) => {
            if (prev.some((p) => p.id === prop.id)) return prev;
            return [prop, ...prev];
          });
          playAlertChime('chime');
          setToast(`${prop.proposerName} proposed: "${prop.title}"`);
          setTimeout(() => setToast(''), 4000);
        }
      })
      .on('broadcast', { event: 'proposal_resolved' }, ({ payload }) => {
        const { proposalId, status, resolverName, updatedStop } = payload || {};
        if (proposalId) {
          setProposals((prev) =>
            prev.map((p) =>
              p.id === proposalId
                ? { ...p, status, resolvedAt: new Date().toISOString(), resolvedBy: resolverName }
                : p
            )
          );
          if (status === 'accepted') {
            playAlertChime('chime');
            setToast(`Proposal accepted by ${resolverName || 'Captain'}!`);
            if (updatedStop) {
              setSession((prev) => {
                if (!prev) return prev;
                const list = prev.itinerary ?? [];
                if (list.some((s) => s.place === updatedStop.place)) return prev;
                return { ...prev, itinerary: [...list, updatedStop] };
              });
            }
          } else {
            setToast(`Proposal declined by ${resolverName || 'Captain'}`);
          }
          setTimeout(() => setToast(''), 3500);
        }
      })
      .subscribe();

    channelRef.current = channel;
    return () => { supabase.removeChannel(channel); channelRef.current = null; };
  }, [session, ended, sessionId, user]);

  // Auto-scroll chat
  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Clear badge when opening chat
  useEffect(() => {
    if (tab === 'chat') setNewMsgCount(0);
  }, [tab]);

  const sendChat = useCallback(async () => {
    if (!chatInput.trim() || !sessionId) return;
    setSending(true);
    try {
      const result = await rideService.sendMessage(sessionId, { message: chatInput.trim(), messageType: 'chat', userName });
      const msg = result?.message ?? { id: Date.now().toString(), user_id: user?.id, user_name: userName, message: chatInput.trim(), message_type: 'chat', created_at: new Date().toISOString() };
      // Broadcast so others see it instantly
      channelRef.current?.send({ type: 'broadcast', event: 'message', payload: msg });
      setChatInput('');
    } finally { setSending(false); }
  }, [chatInput, sessionId, userName, user?.id]);

  const sendSOS = useCallback(async (alreadyConfirmed = false) => {
    if (!sessionId) return;
    // The group status panel asks for a second tap itself; the old button asks with a dialog.
    if (alreadyConfirmed !== true && !window.confirm('Send SOS alert to all riders?')) return;
    const result = await rideService.sendMessage(sessionId, { message: 'SOS! I need help! Check on me immediately.', messageType: 'sos', userName });
    const msg = result?.message ?? { id: Date.now().toString(), user_id: user?.id, user_name: userName, message: 'SOS! I need help!', message_type: 'sos', created_at: new Date().toISOString() };
    channelRef.current?.send({ type: 'broadcast', event: 'message', payload: msg });
    await rideService.updateQuickStatus(sessionId, 'SOS');
    channelRef.current?.send({ type: 'broadcast', event: 'status', payload: { userId: user?.id, userName, quickStatus: 'SOS' } });
    setMyStatus('SOS');
  }, [sessionId, userName, user?.id]);

  const pickStatus = useCallback(async (value: string) => {
    if (!sessionId) return;
    setMyStatus(value);
    setShowStatusDrawer(false);
    setShowTellGroupSheet(false);
    await rideService.updateQuickStatus(sessionId, value).catch(() => { });
    // Broadcast status change so others see rider dot badge update instantly
    channelRef.current?.send({ type: 'broadcast', event: 'status', payload: { userId: user?.id, userName, quickStatus: value } });
    if (value) {
      const nowIso = new Date().toISOString();
      const result = await rideService.sendMessage(sessionId, { message: value, messageType: 'preset', userName }).catch(() => null);
      const msg: RideMessage = result?.message ?? {
        id: Date.now().toString(),
        user_id: user?.id || 'unknown',
        user_name: userName,
        message: value,
        message_type: 'preset',
        created_at: nowIso,
      };

      // Record sender delivery receipt immediately
      if (user?.id) {
        setDeliveryReceipts((prev) => ({
          ...prev,
          [msg.id]: [{ userId: user.id, userName, timestamp: nowIso }],
        }));
      }

      setMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev, msg];
      });

      channelRef.current?.send({ type: 'broadcast', event: 'message', payload: msg });
      setToast(`Sent preset "${value}" to group!`);
      setTimeout(() => setToast(''), 3000);
    }
  }, [sessionId, userName, user?.id]);

  const handlePinStop = useCallback(async (stop: PinnedStopData, _addToItinerary?: boolean) => {
    if (!sessionId || !session || session.started_by !== user?.id) return; // captain only
    setPinnedStop(stop);
    setRidersArrival({});
    playAlertChime('chime');
    setToast(`Convoy Target Stop: ${stop.name}`);
    setTimeout(() => setToast(''), 3500);

    // Stops that are not already on the itinerary (custom or nearby pins) are added automatically
    const alreadyPlanned = !!stop.id && !String(stop.id).startsWith('nearby_');
    let addedToItinerary = false;
    if (!alreadyPlanned && session.trip_id) {
      try {
        await tripService.addStop(session.trip_id, {
          place: stop.name,
          item_type: stop.type,
          description: stop.description || 'Added during the ride',
          lat: stop.lat,
          lng: stop.lng,
        });
        addedToItinerary = true;
        setToast(`Added ${stop.name} to the trip itinerary`);
        setTimeout(() => setToast(''), 3500);
      } catch (err) {
        console.warn('Failed to add stop to itinerary:', err);
      }
    }

    // Tell the trip group chat about the new stop
    if (session.trip_id) {
      chatService.send(`trip:${session.trip_id}`, {
        body: `Next stop: ${stop.name}${addedToItinerary ? ' (added to the itinerary)' : ''}`,
      }).catch(() => null);
    }

    // Broadcast to real-time channel
    channelRef.current?.send({
      type: 'broadcast',
      event: 'stop_pin',
      payload: { stop, pinnedBy: userName },
    });

    // Also persist as a ride message
    await rideService.sendMessage(sessionId, {
      message: `Pinned Target Stop: ${stop.name}`,
      messageType: 'stop_pin',
      userName,
    }).catch(() => null);
  }, [sessionId, session, userName, user?.id]);

  const handleClearPin = useCallback(async () => {
    if (!sessionId || session?.started_by !== user?.id) return; // captain only
    setPinnedStop(null);
    setRidersArrival({});
    channelRef.current?.send({
      type: 'broadcast',
      event: 'stop_pin',
      payload: { stop: null, pinnedBy: userName },
    });
    setToast('Target stop cleared');
    setTimeout(() => setToast(''), 2500);
  }, [sessionId, session?.started_by, user?.id, userName]);

  const handleToggleMyArrival = useCallback(async (isArrived: boolean) => {
    if (!sessionId || !user || !pinnedStop) return;
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const distKm = myPosRef.current ? haversineKm(myPosRef.current.lat, myPosRef.current.lng, pinnedStop.lat, pinnedStop.lng) : undefined;
    const arrivalPayload: RiderArrivalInfo = {
      userId: user.id,
      userName,
      status: isArrived ? 'arrived' : 'en_route',
      arrivedAt: isArrived ? timeStr : undefined,
      distanceKm: distKm,
    };

    setRidersArrival((prev) => ({ ...prev, [user.id]: arrivalPayload }));

    channelRef.current?.send({
      type: 'broadcast',
      event: 'stop_arrival',
      payload: { ...arrivalPayload, stopName: pinnedStop.name },
    });

    if (isArrived) {
      playAlertChime('urgent');
      setToast(`Marked as arrived at ${pinnedStop.name}!`);
      setTimeout(() => setToast(''), 3500);

      channelRef.current?.send({
        type: 'broadcast',
        event: 'stop_arrival_alert',
        payload: { stopName: pinnedStop.name, userId: user.id, userName },
      });

      await rideService.sendMessage(sessionId, {
        message: `I have arrived at ${pinnedStop.name}!`,
        messageType: 'stop_arrival',
        userName,
      }).catch(() => null);
    }
  }, [sessionId, user, userName, pinnedStop]);

  const handleSendAnnouncement = useCallback(async (announcement: {
    title: string;
    message: string;
    urgency: string;
    icon: string;
  }) => {
    if (!sessionId) return;
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const payload = { ...announcement, timestamp: timeStr, senderName: userName };

    setActiveAnnouncement(payload);
    playAlertChime('urgent');
    if ('vibrate' in navigator) {
      navigator.vibrate(CAPTAIN_SENT_VIBRATION_PATTERN);
    }

    channelRef.current?.send({
      type: 'broadcast',
      event: 'announcement',
      payload,
    });

    await rideService.sendMessage(sessionId, {
      message: `${announcement.title}: ${announcement.message}`,
      messageType: 'announcement',
      userName,
    }).catch(() => null);

    setToast(`Announcement broadcasted to all riders!`);
    setTimeout(() => setToast(''), 3500);
  }, [sessionId, userName]);

  const handleShareCurrentLocation = useCallback(async () => {
    if (!myLat || !myLng || !sessionId) {
      setToast('GPS position not ready yet.');
      setTimeout(() => setToast(''), 2500);
      return;
    }
    const locName = `Location (${myLat.toFixed(4)}, ${myLng.toFixed(4)})`;
    const content = `Shared Location: ${locName} [${myLat.toFixed(6)},${myLng.toFixed(6)}]`;
    const result = await rideService.sendMessage(sessionId, {
      message: content,
      messageType: 'location_share',
      userName,
    }).catch(() => null);

    const msg: RideMessage = result?.message ?? {
      id: Date.now().toString(),
      user_id: user?.id || '',
      user_name: userName,
      message: content,
      message_type: 'location_share',
      created_at: new Date().toISOString(),
    };

    channelRef.current?.send({ type: 'broadcast', event: 'message', payload: msg });
    setMessages((prev) => [...prev, msg]);
    setToast('Location shared with convoy!');
    setTimeout(() => setToast(''), 2500);
  }, [myLat, myLng, sessionId, userName, user?.id]);

  // Feature H2 Requirement 1: Member shares a location (current location or dropped pin)
  const handleShareLocation = useCallback(async (locationData: {
    placeName: string;
    lat: number;
    lng: number;
    note?: string;
  }) => {
    if (!sessionId) return;
    const content = formatLocationShareMessage(
      locationData.placeName,
      locationData.lat,
      locationData.lng,
      locationData.note
    );

    const result = await rideService.sendMessage(sessionId, {
      message: content,
      messageType: 'location_share',
      userName,
    }).catch(() => null);

    const msg: RideMessage = result?.message ?? {
      id: Date.now().toString(),
      user_id: user?.id || '',
      user_name: userName,
      message: content,
      message_type: 'location_share',
      created_at: new Date().toISOString(),
    };

    channelRef.current?.send({ type: 'broadcast', event: 'message', payload: msg });
    setMessages((prev) => [...prev, msg]);
    setToast(`Shared ${locationData.placeName} with convoy!`);
    setTimeout(() => setToast(''), 2500);
  }, [sessionId, userName, user?.id]);

  // Feature H2 Requirement 2: Captain confirms it -> turns into an itinerary stop
  // Feature H2 Requirement 3: Itinerary updates for all with 'from chat' tag
  const handleCaptainConfirmStop = useCallback(async (
    placeName: string,
    lat: number,
    lng: number,
    note?: string,
    messageId?: string
  ) => {
    if (!sessionId || !session) return;
    const isCaptain = session.started_by === user?.id;
    if (!isCaptain) {
      setToast('Only the Captain can confirm itinerary stops.');
      setTimeout(() => setToast(''), 3000);
      return;
    }

    const orderIndex = (session.itinerary?.length || 0) + 1;
    const newStop: ItineraryStop = {
      id: `chat_stop_${Date.now()}`,
      place: placeName,
      lat,
      lng,
      day_number: 1,
      order_index: orderIndex,
      item_type: 'chat_stop',
      description: note ? `From chat: ${note}` : 'From chat stop',
    };

    // 1. Immediately update local session itinerary state
    setSession((prev) => {
      if (!prev) return prev;
      const currentList = prev.itinerary ?? [];
      if (currentList.some((s) => s.place.toLowerCase() === placeName.toLowerCase())) return prev;
      return {
        ...prev,
        itinerary: [...currentList, newStop],
      };
    });

    // 2. Persist to backend database itinerary
    if (session.trip_id) {
      try {
        await tripService.addStop(session.trip_id, {
          place: placeName,
          item_type: 'chat_stop',
          description: note ? `From chat: ${note}` : 'From chat stop',
          day_number: 1,
          order_index: orderIndex,
          lat,
          lng,
        });
      } catch (err) {
        console.warn('Failed to persist stop to trip itinerary:', err);
      }
    }

    // 3. Broadcast real-time itinerary update to all convoy members
    channelRef.current?.send({
      type: 'broadcast',
      event: 'itinerary_updated',
      payload: {
        stop: newStop,
        confirmedBy: userName,
        messageId,
      },
    });

    // 4. Send announcement/status message to group chat
    const confirmationMsg = `Captain confirmed "${placeName}" as an itinerary stop (from chat)!`;
    const result = await rideService.sendMessage(sessionId, {
      message: confirmationMsg,
      messageType: 'status',
      userName,
    }).catch(() => null);

    const statusMsg: RideMessage = result?.message ?? {
      id: Date.now().toString(),
      user_id: user?.id || '',
      user_name: userName,
      message: confirmationMsg,
      message_type: 'status',
      created_at: new Date().toISOString(),
    };
    channelRef.current?.send({ type: 'broadcast', event: 'message', payload: statusMsg });
    setMessages((prev) => [...prev, statusMsg]);

    playAlertChime('chime');
    setToast(`"${placeName}" added to itinerary with 'from chat' tag!`);
    setTimeout(() => setToast(''), 3500);
  }, [sessionId, session, user?.id, userName]);

  const handleEndRide = useCallback(() => {
    if (!sessionId) return;
    setShowEndRideConfirm(true);
  }, [sessionId]);

  const confirmEndRide = useCallback(async () => {
    if (!sessionId) return;
    setEndingRide(true);
    try {
      await rideService.endRide(sessionId);
      clearResumeRide();
      triggerAchievementCheck();
      setShowEndRideConfirm(false);
      navigate(`/trips/${session?.trip_id}`, { replace: true });
    } finally {
      setEndingRide(false);
    }
  }, [sessionId, session, navigate]);

  // Feature 1A Step 4: Member proposes an edit to itinerary
  const handleCreateProposal = useCallback(async (data: { title: string; description?: string }) => {
    const tripId = session?.trip_id || sessionId || 'default_trip';
    const newProp = addProposal(tripId, {
      tripId,
      proposerId: user?.id || 'anon',
      proposerName: userName,
      proposerInitials: userName.slice(0, 2).toUpperCase(),
      title: data.title,
      description: data.description,
    });

    setProposals((prev) => [newProp, ...prev]);

    // Broadcast proposal to convoy
    channelRef.current?.send({
      type: 'broadcast',
      event: 'itinerary_proposal',
      payload: { proposal: newProp },
    });

    // Send chat status message
    if (sessionId) {
      await rideService.sendMessage(sessionId, {
        message: `${userName} proposed itinerary edit: "${data.title}"`,
        messageType: 'status',
        userName,
      }).catch(() => null);
    }

    setToast('Proposal submitted to Captain!');
    setTimeout(() => setToast(''), 3000);
  }, [session?.trip_id, sessionId, user?.id, userName]);

  // Feature 1A Step 4: Owner or captain approves proposed edit
  const handleAcceptProposal = useCallback(async (prop: ItineraryProposal) => {
    const tripId = session?.trip_id || sessionId || 'default_trip';
    const isCaptain = session?.started_by === user?.id;
    if (!isCaptain) {
      setToast('Only the Captain / Owner can approve proposals.');
      setTimeout(() => setToast(''), 3000);
      return;
    }

    resolveProposal(tripId, prop.id, 'accepted', userName);
    setProposals((prev) =>
      prev.map((p) => (p.id === prop.id ? { ...p, status: 'accepted', resolvedBy: userName } : p))
    );

    // If proposal describes a stop or time, add/update in itinerary
    let newStop: ItineraryStop | undefined;
    if (prop.title) {
      const orderIndex = (session?.itinerary?.length || 0) + 1;
      newStop = {
        id: `prop_stop_${Date.now()}`,
        place: prop.title,
        lat: prop.proposedLat ?? 13.5000,
        lng: prop.proposedLng ?? 74.8000,
        day_number: 2,
        order_index: orderIndex,
        item_type: 'stop',
        description: `Approved proposal from ${prop.proposerName}: ${prop.description || prop.title}`,
      };

      setSession((prev) => {
        if (!prev) return prev;
        const list = prev.itinerary ?? [];
        return { ...prev, itinerary: [...list, newStop!] };
      });

      if (session?.trip_id) {
        tripService.addStop(session.trip_id, {
          place: newStop.place,
          item_type: 'stop',
          description: newStop.description,
          day_number: newStop.day_number,
          order_index: newStop.order_index,
          lat: newStop.lat,
          lng: newStop.lng,
        }).catch(() => null);
      }
    }

    // Broadcast resolution to convoy
    channelRef.current?.send({
      type: 'broadcast',
      event: 'proposal_resolved',
      payload: {
        proposalId: prop.id,
        status: 'accepted',
        resolverName: userName,
        updatedStop: newStop,
      },
    });

    // Send chat status message
    if (sessionId) {
      await rideService.sendMessage(sessionId, {
        message: `Captain approved ${prop.proposerName}'s proposal: "${prop.title}"`,
        messageType: 'status',
        userName,
      }).catch(() => null);
    }

    setToast(`Approved proposal from ${prop.proposerName}`);
    setTimeout(() => setToast(''), 3000);
  }, [session?.trip_id, session?.started_by, session?.itinerary, sessionId, user?.id, userName]);

  // Feature 1A Step 4: Owner or captain declines proposed edit
  const handleDeclineProposal = useCallback(async (prop: ItineraryProposal) => {
    const tripId = session?.trip_id || sessionId || 'default_trip';
    const isCaptain = session?.started_by === user?.id;
    if (!isCaptain) {
      setToast('Only the Captain / Owner can decline proposals.');
      setTimeout(() => setToast(''), 3000);
      return;
    }

    resolveProposal(tripId, prop.id, 'declined', userName);
    setProposals((prev) =>
      prev.map((p) => (p.id === prop.id ? { ...p, status: 'declined', resolvedBy: userName } : p))
    );

    // Broadcast decline
    channelRef.current?.send({
      type: 'broadcast',
      event: 'proposal_resolved',
      payload: {
        proposalId: prop.id,
        status: 'declined',
        resolverName: userName,
      },
    });

    if (sessionId) {
      await rideService.sendMessage(sessionId, {
        message: `Captain declined proposal: "${prop.title}"`,
        messageType: 'status',
        userName,
      }).catch(() => null);
    }

    setToast('Proposal declined');
    setTimeout(() => setToast(''), 2500);
  }, [session?.trip_id, session?.started_by, sessionId, user?.id, userName]);

  const colorForUser = useCallback((uid: string) => {
    const allIds = [user?.id ?? '', ...riders.filter(r => r.user_id !== user?.id).map(r => r.user_id)];
    const idx = allIds.indexOf(uid);
    return RIDER_COLORS[idx >= 0 ? idx % RIDER_COLORS.length : 0];
  }, [riders, user]);

  const itineraryStops = (session?.itinerary ?? []).filter((s) => s.lat && s.lng);
  const allPlanStops = useMemo<ItineraryStop[]>(() => {
    const itin = session?.itinerary ?? [];
    return itin;
  }, [session?.itinerary]);
  const routeCoords: [number, number][] = itineraryStops.map((s) => [s.lat as number, s.lng as number]);
  const defaultCenter: [number, number] = myLat && myLng ? [myLat, myLng] : (routeCoords[0] ?? [20.5937, 78.9629]);

  const milestoneSummary = useMemo(() => {
    if (!session?.trips) return null;
    return buildTripMilestoneSummary({
      trip: {
        id: session.trips.id,
        title: session.trips.title,
        from_place: session.trips.from_place,
        to_place: session.trips.to_place,
        days: session.trips.days || 1,
        bike_type: session.trips.bike_type,
      },
      stops: allPlanStops,
      coRiders: riders.map((r) => ({ name: r.user_name || 'Co-Rider' })),
      bikeModel: session.trips.bike_type,
    });
  }, [session?.trips, allPlanStops, riders]);

  const activeRoute = useMemo(
    () => (osrmRoute.length > 1 ? osrmRoute : routeCoords),
    [osrmRoute, routeCoords]
  );

  const totalRouteDist = useMemo(() => getRouteTotalDistance(activeRoute), [activeRoute]);

  const myFreshness = getFreshness(myLastUpdatedRef.current ?? (myLat ? new Date().toISOString() : null));

  // Feature E2 & A: Compute freshness and planned route progress status for all riders
  const ridersWithFreshness: RiderRosterData[] = useMemo(() => {
    // 1. Calculate raw progress for all valid positions along activeRoute
    const progressMap: Record<string, { distanceAlong: number; percent: number; crossTrack: number }> = {};
    if (activeRoute.length >= 2) {
      if (myLat && myLng && user?.id) {
        const myProg = calculateRouteProgress([myLat, myLng], activeRoute, totalRouteDist);
        progressMap[user.id] = {
          distanceAlong: myProg.distanceAlongMeters,
          percent: myProg.progressPercent,
          crossTrack: myProg.crossTrackDistanceMeters,
        };
      }
      riders.forEach((r) => {
        if (r.user_id && r.lat && r.lng) {
          const prog = calculateRouteProgress([Number(r.lat), Number(r.lng)], activeRoute, totalRouteDist);
          progressMap[r.user_id] = {
            distanceAlong: prog.distanceAlongMeters,
            percent: prog.progressPercent,
            crossTrack: prog.crossTrackDistanceMeters,
          };
        }
      });
    }

    // 2. Reference progress: Captain's progress or current user's progress
    const captainId = session?.started_by;
    const refProgressMeters = (captainId && progressMap[captainId])
      ? progressMap[captainId].distanceAlong
      : (user?.id && progressMap[user.id])
        ? progressMap[user.id].distanceAlong
        : 0;

    return riders.map((r, i) => {
      const isMe = r.user_id === user?.id;
      const freshness = isMe ? myFreshness : getFreshness(r.updated_at);
      const isCaptain = session?.started_by === r.user_id;
      const dist = myLat && myLng && r.lat && r.lng ? haversineKm(myLat, myLng, Number(r.lat), Number(r.lng)) : null;
      const color = RIDER_COLORS[i % RIDER_COLORS.length];
      const prog = r.user_id ? progressMap[r.user_id] : null;

      // Feature C deviation alert status
      const isOffRoute = r.user_id ? !!deviationTrackers[r.user_id]?.isDeviated : false;

      // Feature E2 route status (Ahead, on plan, behind, off route, unknown)
      const routeStatus = prog
        ? evaluateRiderRouteStatus({
          riderProgressMeters: prog.distanceAlong,
          refProgressMeters,
          crossTrackMeters: prog.crossTrack,
          isOffRouteAlert: isOffRoute,
          isStaleOrUnknown: freshness.isStale || freshness.isUnknown,
          progressPercent: prog.percent,
        })
        : undefined;

      return {
        userId: r.user_id,
        userName: r.user_name || 'Rider',
        isMe,
        isCaptain,
        lat: Number(r.lat),
        lng: Number(r.lng),
        speedKmh: r.speed_kmh,
        heading: r.heading,
        quickStatus: r.quick_status,
        updatedAt: r.updated_at,
        distanceKm: dist,
        color,
        freshness,
        routeStatus,
      };
    });
  }, [riders, user?.id, myFreshness, session?.started_by, myLat, myLng, activeRoute, totalRouteDist, deviationTrackers]);

  // Feature E2: Data prepared for RouteProgressStrip
  const ridersForProgressStrip: RouteProgressRider[] = useMemo(() => {
    return ridersWithFreshness
      .filter((r) => r.lat && r.lng && r.routeStatus)
      .map((r) => ({
        userId: r.userId,
        userName: r.userName,
        isMe: r.isMe,
        isCaptain: r.isCaptain,
        color: r.color,
        progressPercent: r.routeStatus!.progressPercent,
        distanceAlongMeters: r.routeStatus!.distanceAlongMeters,
        routeStatus: r.routeStatus!,
      }));
  }, [ridersWithFreshness]);

  // The one-line group status (quiet unless something is wrong) and the rules for it.
  const { rules: glanceRules, update: updateGlanceRules } = useGlanceRules();
  const glance = useMemo(() => {
    const list: GlanceRider[] = ridersWithFreshness.map((r) => ({
      userId: r.userId, name: r.userName, isMe: r.isMe, isCaptain: r.isCaptain,
      alongM: r.routeStatus?.distanceAlongMeters ?? null,
      offline: r.freshness.isStale || r.freshness.isUnknown,
      ageLabel: r.freshness.ageLabel,
      quickStatus: r.quickStatus,
    }));
    return computeGlance(list, { gapM: glanceRules.gapKm * 1000 });
  }, [ridersWithFreshness, glanceRules.gapKm]);

  const stopsForProgressStrip: RouteMilestoneStop[] = useMemo(() => {
    if (!activeRoute || activeRoute.length < 2) return [];
    return itineraryStops.map((stop) => {
      const prog = calculateRouteProgress([stop.lat as number, stop.lng as number], activeRoute, totalRouteDist);
      return {
        id: stop.id,
        place: stop.place,
        progressPercent: prog.progressPercent,
        itemType: stop.item_type,
      };
    });
  }, [itineraryStops, activeRoute, totalRouteDist]);

  // Stale and unknown riders (for alert banner)

  // Pre-ride checklist and fuel range planner (each rider sets their own, stored on this device)
  const [readyStep, setReadyStep] = useState<'checklist' | 'fuel' | null>(null);
  const [fuelState, setFuelState] = useState<FuelState | null>(null);
  const readyPrompted = useRef(false);
  const myAlong = user?.id ? ridersWithFreshness.find((r) => r.userId === user.id)?.routeStatus?.distanceAlongMeters ?? null : null;
  const routeLeftKm = totalRouteDist > 0 ? Math.max(0, (totalRouteDist - (myAlong ?? 0)) / 1000) : null;
  useEffect(() => {
    if (!sessionId || !user?.id) return;
    setFuelState(loadFuelState(sessionId, user.id));
    if (!readyPrompted.current && !isReadyDone(sessionId, user.id)) {
      readyPrompted.current = true;
      setReadyStep('checklist');
    }
  }, [sessionId, user?.id]);

  // Missing riders: no position for over 5 minutes. Shown to the captain as a dedicated alert.
  const [dismissedMissing, setDismissedMissing] = useState<string[]>([]);
  const missingRiders = useMemo(
    () => ridersWithFreshness.filter((r) => !r.isMe && !r.isCaptain && r.freshness.isUnknown && r.freshness.ageMs !== Infinity),
    [ridersWithFreshness],
  );
  useEffect(() => {
    // A rider who reports in again can raise the alert again later.
    setDismissedMissing((prev) => {
      const still = prev.filter((id) => missingRiders.some((r) => r.userId === id));
      return still.length === prev.length ? prev : still;
    });
  }, [missingRiders]);

  // Feature F+I & J: Stop approach evaluation (pre-alert, arrival detection & missed stop distance tracking)
  const distToPinnedStop = useMemo(() => {
    if (!pinnedStop || !myLat || !myLng) return null;
    return haversineKm(myLat, myLng, pinnedStop.lat, pinnedStop.lng);
  }, [pinnedStop, myLat, myLng]);

  // Track minimum distance approached to pinned stop (for missed stop detection)
  useEffect(() => {
    if (distToPinnedStop != null && distToPinnedStop < minDistToPinnedStopKmRef.current) {
      minDistToPinnedStopKmRef.current = distToPinnedStop;
    }
  }, [distToPinnedStop]);

  // Stop & rider progress along active route
  const pinnedStopRouteProgressMeters = useMemo(() => {
    if (!pinnedStop || activeRoute.length < 2) return null;
    const prog = calculateRouteProgress([pinnedStop.lat, pinnedStop.lng], activeRoute, totalRouteDist);
    return prog.distanceAlongMeters;
  }, [pinnedStop, activeRoute, totalRouteDist]);

  const myRouteProgressMeters = useMemo(() => {
    if (!myLat || !myLng || activeRoute.length < 2) return null;
    const prog = calculateRouteProgress([myLat, myLng], activeRoute, totalRouteDist);
    return prog.distanceAlongMeters;
  }, [myLat, myLng, activeRoute, totalRouteDist]);

  // 60 FPS Picture-in-Picture Telemetry Dataset with Fellow Riders Relative Positions (Ahead / Behind)
  // What the floating window shows. `at` moves only when the data does, so the window can show how fresh it is.
  const pipState: PipState = useMemo(() => ({
    level: glance.level,
    headline: glance.headline,
    detail: glance.detail,
    riders: ridersWithFreshness.map((r) => ({ name: r.userName, color: r.color, offline: r.freshness.isStale || r.freshness.isUnknown, isMe: r.isMe })),
    next: pinnedStop ? `${pinnedStop.name}${distToPinnedStop != null ? ` · ${distToPinnedStop < 1 ? `${Math.round(distToPinnedStop * 1000)} m` : `${distToPinnedStop.toFixed(1)} km`}` : ''}` : null,
    title: session?.trips?.title ?? 'Payanam ride',
    at: Date.now(),
  }), [glance, ridersWithFreshness, pinnedStop, distToPinnedStop, session?.trips?.title]);

  // Format riders for StopDetailSheet (Feature J arrival status)
  const ridersForStopDetail = useMemo(() => {
    return ridersWithFreshness.map((r) => {
      const arrival = ridersArrival[r.userId];
      const distKm = pinnedStop ? haversineKm(r.lat, r.lng, pinnedStop.lat, pinnedStop.lng) : null;

      const riderProg = (activeRoute.length > 1)
        ? calculateRouteProgress([r.lat, r.lng], activeRoute, totalRouteDist).distanceAlongMeters
        : null;

      const isMissed = Boolean(
        arrival?.status !== 'arrived' &&
        riderProg != null &&
        pinnedStopRouteProgressMeters != null &&
        pinnedStopRouteProgressMeters > 0 &&
        riderProg > pinnedStopRouteProgressMeters + 350
      );

      return {
        userId: r.userId,
        userName: r.userName,
        isMe: r.isMe,
        freshness: r.freshness,
        distanceKm: distKm,
        speedKmh: r.speedKmh,
        arrivalStatus: (arrival?.status ?? (isMissed ? 'missed' : 'en_route')) as 'arrived' | 'en_route' | 'departed' | 'missed',
        arrivedAt: arrival?.arrivedAt,
        isMissed,
      };
    });
  }, [ridersWithFreshness, ridersArrival, pinnedStop, activeRoute, totalRouteDist, pinnedStopRouteProgressMeters]);

  const isMeArrived = useMemo(() => {
    return user?.id ? ridersArrival[user.id]?.status === 'arrived' : false;
  }, [user?.id, ridersArrival]);

  // Feature J: Auto-detect arrival zone (< 200m)
  const isArrivalZone = useMemo(() => {
    if (isMeArrived || arrivalOfferDismissed || distToPinnedStop == null) return false;
    return detectArrivalZone(distToPinnedStop, 0.2);
  }, [isMeArrived, arrivalOfferDismissed, distToPinnedStop]);

  // Feature J: Auto-detect missed stop (> 350m past stop)
  const isMissedStop = useMemo(() => {
    if (isMeArrived || missedPromptDismissed) return false;
    return detectMissedStop({
      riderProgressMeters: myRouteProgressMeters ?? undefined,
      stopProgressMeters: pinnedStopRouteProgressMeters ?? undefined,
      distanceToStopKm: distToPinnedStop,
      minDistanceRecordedKm: minDistToPinnedStopKmRef.current,
      isArrived: isMeArrived,
      isDismissed: missedPromptDismissed,
      thresholdMeters: 350,
    });
  }, [isMeArrived, missedPromptDismissed, myRouteProgressMeters, pinnedStopRouteProgressMeters, distToPinnedStop]);

  const arrivedCount = useMemo(() => {
    return Object.values(ridersArrival).filter((r) => r.status === 'arrived').length;
  }, [ridersArrival]);

  const handleFocusRider = useCallback((rider: RiderRosterData) => {
    setFocusTarget([rider.lat, rider.lng]);
    setFollowing(false);
    setToast(`Focused on ${rider.userName} (${rider.freshness.ageLabel})`);
    setTimeout(() => {
      setToast('');
      setFocusTarget(null);
    }, 2500);
  }, []);

  const stopApproachEval = useMemo(() => {
    return evaluateStopApproach(distToPinnedStop, mySpeedKmh, isMeArrived);
  }, [distToPinnedStop, mySpeedKmh, isMeArrived]);

  const [dismissStopApproach, setDismissStopApproach] = useState(false);
  const preAlertTriggeredRef = useRef(false);

  useEffect(() => {
    if (!pinnedStop) {
      preAlertTriggeredRef.current = false;
      setDismissStopApproach(false);
      return;
    }
    // Pre-alert detection (2 km / 5 min threshold)
    if (stopApproachEval.isApproaching && !preAlertTriggeredRef.current) {
      preAlertTriggeredRef.current = true;
      playAlertChime('chime');
      setToast(`Pre-alert: Approaching ${pinnedStop.name} in ${distToPinnedStop?.toFixed(1) ?? '2'} km · Prepare to regroup!`);
      setTimeout(() => setToast(''), 4500);

      channelRef.current?.send({
        type: 'broadcast',
        event: 'stop_prealert',
        payload: {
          stopName: pinnedStop.name,
          distanceKm: distToPinnedStop,
          etaMinutes: stopApproachEval.etaMinutes,
        },
      });
    }
  }, [stopApproachEval.isApproaching, pinnedStop, distToPinnedStop, stopApproachEval.etaMinutes]);

  // Feature C: Evaluate route deviation for all riders against active route
  useEffect(() => {
    if (!activeRoute || activeRoute.length < 2) return;

    setDeviationTrackers((prev) => {
      const next = { ...prev };
      let changed = false;

      // 1. Evaluate current user
      if (user?.id && myLat && myLng) {
        const myTracker = evaluateRiderDeviation(
          { userId: user.id, userName, lat: myLat, lng: myLng },
          activeRoute,
          prev[user.id]
        );
        // Requirement 2 & 3: Check if crossed threshold (> 300m for 2min)
        if (myTracker.isDeviated && !prev[user.id]?.isDeviated) {
          channelRef.current?.send({
            type: 'broadcast',
            event: 'route_deviation',
            payload: {
              userId: user.id,
              userName,
              distanceMeters: Math.round(myTracker.distanceMeters),
              durationSeconds: myTracker.durationSeconds,
              lat: myLat,
              lng: myLng,
              timestamp: new Date().toISOString(),
            },
          });
          playAlertChime('alert');
          setToast(`You are ${formatOffRouteDistance(myTracker.distanceMeters)} off the planned route`);
          setTimeout(() => setToast(''), 4000);
        } else if (!myTracker.isDeviated && prev[user.id]?.isDeviated) {
          // Requirement 5: Alert clears when back on line
          channelRef.current?.send({
            type: 'broadcast',
            event: 'route_restored',
            payload: { userId: user.id, userName },
          });
        }
        next[user.id] = myTracker;
        changed = true;
      }

      // 2. Evaluate all other riders in convoy
      riders.forEach((r) => {
        if (!r.user_id || r.user_id === user?.id || !r.lat || !r.lng) return;
        const rTracker = evaluateRiderDeviation(
          { userId: r.user_id, userName: r.user_name || 'Rider', lat: Number(r.lat), lng: Number(r.lng) },
          activeRoute,
          prev[r.user_id]
        );
        if (rTracker.isDeviated && !prev[r.user_id]?.isDeviated) {
          playAlertChime('alert');
          setToast(`${r.user_name || 'Rider'} is ${formatOffRouteDistance(rTracker.distanceMeters)} off the route`);
          setTimeout(() => setToast(''), 4000);
        }
        next[r.user_id] = rTracker;
        changed = true;
      });

      return changed ? next : prev;
    });
  }, [activeRoute, myLat, myLng, riders, user?.id, userName]);

  // Active deviation alerts
  const activeDeviationAlerts: OffRouteAlert[] = useMemo(() => {
    if (!activeRoute || activeRoute.length < 2) return [];
    return Object.values(deviationTrackers)
      .filter((t) => t.isDeviated && !dismissedDeviations.has(t.userId))
      .map((t) => {
        const { nearestPoint } = getMinDistanceToRoute(t.lat, t.lng, activeRoute);
        return {
          userId: t.userId,
          userName: t.userName,
          lat: t.lat,
          lng: t.lng,
          distanceMeters: t.distanceMeters,
          durationSeconds: t.durationSeconds,
          firstOffRouteAt: t.firstOffRouteAt || Date.now(),
          nearestRoutePoint: nearestPoint,
        };
      })
      .sort((a, b) => b.distanceMeters - a.distanceMeters);
  }, [deviationTrackers, dismissedDeviations, activeRoute]);

  // Requirement 4: Captain acts -> tap Regroup sends announcement to everyone
  const handleRegroup = useCallback(
    (alert: OffRouteAlert) => {
      handleSendAnnouncement({
        title: 'Regroup Convoy',
        message: `${alert.userName} is ${formatOffRouteDistance(alert.distanceMeters)} off the route. Slow down or wait at next junction.`,
        icon: 'stop',
        urgency: 'high',
      });
      setToast(`Regroup announcement broadcasted to convoy!`);
      setTimeout(() => setToast(''), 3000);
    },
    [handleSendAnnouncement]
  );

  if (loading) return (
    <div style={s.fullCenter}>
      <div style={{ fontSize: 40 }}><Icon name="bike" /></div>
      <p style={{ color: 'var(--pz-ink)', marginTop: 12 }}>Joining ride...</p>
    </div>
  );

  if (ended) return (
    <div style={s.fullCenter}>
      <div style={{ fontSize: 48 }}><Icon name="flag" /></div>
      <h2 style={{ color: 'var(--pz-ink)', marginTop: 12 }}>Ride Ended</h2>
      <p style={{ color: 'var(--pz-muted)' }}>This ride session has ended.</p>
      <button onClick={() => navigate(-1)} style={s.btnWhite}>← Go Back</button>
    </div>
  );

  const isLead = session?.started_by === user?.id;

  const fabBtn: React.CSSProperties = {
    width: 44, height: 44, borderRadius: 999, cursor: 'pointer', pointerEvents: 'auto',
    display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20,
    backgroundColor: 'var(--pz-surface)', border: '1.5px solid var(--pz-line)', color: 'var(--pz-ink)',
    boxShadow: '0 3px 12px rgba(0, 0, 0, 0.35)',
  };
  const mapFabs = (
    <>
      {isLead && !pinnedStop && (
        <button type="button" onClick={() => setShowPinModal(true)} aria-label="Add next stop" title="Add next stop"
          style={{ ...fabBtn, backgroundColor: 'var(--pz-accent)', borderColor: 'var(--pz-accent)', color: 'var(--pz-on-accent)' }}>
          <Icon name="plus" />
        </button>
      )}
      <button type="button" onClick={() => setShowTellGroupSheet(true)} aria-label="Tell group" title="Tell group (quick message)" style={fabBtn}>
        <Icon name="megaphone" />
      </button>
      {!following && myLat && myLng && (
        <button type="button" onClick={() => { setFollowing(true); setFocusTarget(null); }} aria-label="Re-center on me" title="Re-center on me"
          style={{ ...fabBtn, color: 'var(--pz-warn)', borderColor: 'var(--pz-accent)' }}>
          <Icon name="target" />
        </button>
      )}
    </>
  );

  return (
    <div style={{ height: '100dvh', position: 'relative', display: 'flex', flexDirection: 'column', backgroundColor: 'var(--pz-bg)', fontFamily: 'Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif', overflow: 'hidden' }}>
      {/* Dynamic Dark Style for Map & Elements */}
      <style>{`
        .warm-map-container,
        .leaflet-container {
          background-color: var(--pz-bg) !important;
          width: 100%;
          height: 100%;
        }
        .warm-map-container .leaflet-tile-pane {
          filter: invert(100%) hue-rotate(180deg) brightness(85%) contrast(90%);
        }
        .warm-map-container .leaflet-control-attribution {
          display: none;
        }
        .ride-notifs > * { pointer-events: auto; }
      `}</style>

      {/* SOS Banner */}
      {sosActive && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          zIndex: 9999,
          background: '#DC2626',
          color: '#FFFFFF',
          padding: 'max(12px, env(safe-area-inset-top, 12px)) 16px 12px',
          textAlign: 'center',
          fontWeight: 800,
          fontSize: 14,
        }}>
          SOS ALERT — A rider needs help!
          <button onClick={() => setSosActive(false)} style={{ marginLeft: 12, background: 'rgba(255,255,255,0.25)', border: 'none', color: '#FFFFFF', borderRadius: 6, padding: '2px 10px', cursor: 'pointer', fontWeight: 700 }}>Dismiss</button>
        </div>
      )}

      {/* Header — Matte Obsidian Dark matching Mockup */}
      <div style={{
        backgroundColor: 'var(--pz-bg)',
        padding: 'max(14px, env(safe-area-inset-top, 14px)) 18px 8px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        flexShrink: 0,
        marginTop: sosActive ? 48 : 0,
      }}>
        {/* Left: Clean Minimal Back Arrow + Title */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
          <button
            onClick={() => {
              // Inside a convoy tab (itinerary, roster, chat...) the arrow goes back to the ride
              // map; it only leaves the ride from the map itself.
              if (tab !== 'map') { setTab('map'); setPlanSection('itinerary'); return; }
              navigate(-1);
            }}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--pz-ink, var(--text-primary))',
              fontSize: 20,
              cursor: 'pointer',
              padding: '0 4px 0 0',
              fontWeight: 800,
              lineHeight: 1,
              flexShrink: 0,
            }}
            title={tab === 'map' ? 'Leave Ride Screen' : 'Back to ride map'}
          >
            ←
          </button>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h1 className="mobile-header-title" style={{
              color: 'var(--pz-ink, var(--text-primary))',
              font: "700 20px/1.1 'Barlow Condensed', sans-serif",
              textTransform: 'uppercase',
              letterSpacing: '0.02em',
              margin: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}>
              {tab === 'chat' ? 'Trip Chat' : tab === 'plan' ? 'Itinerary' : tab === 'discover' ? 'Discover' : tab === 'riders' ? 'Convoy Roster' : tab === 'nav' ? 'Directions' : tab === 'me' ? 'Settings' : 'Group Ride'}
            </h1>
            {session && (
              <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: 0.6, textTransform: 'uppercase', padding: '2px 8px', borderRadius: 6, flexShrink: 0,
                color: isLead ? 'var(--pz-on-accent)' : 'var(--pz-muted)', background: isLead ? 'var(--pz-accent)' : 'var(--pz-line)' }}>
                {isLead ? 'Captain' : 'Rider'}
              </span>
            )}
          </div>
        </div>

        {/* Right: Subtitle & Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {/* Quick Nearby Help */}
          {tab === 'map' && (
            <OfflineSignalBanner
              isOnline={queueState.isOnline}
              pendingCount={queueState.pendingCount}
              isSyncing={queueState.isSyncing}
              justSynced={justSynced}
              onForceSync={syncPendingBatch}
            />
          )}
          <button
            type="button"
            onClick={() => setShowNearbyHelp(true)}
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              backgroundColor: 'var(--pz-surface, var(--pz-surface))',
              border: '1px solid var(--pz-line, var(--pz-line))',
              fontSize: 13,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
            title="Nearby Amenities (Fuel, Repair, Food, Rest)"
          >
            <Icon name="wrench" />
          </button>

          {/* Captain-only announcement control on Ride tab */}
          {isLead && (
            <button
              type="button"
              onClick={() => setShowAnnouncementModal(true)}
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                backgroundColor: 'var(--pz-warn-bg, var(--pz-warn-bg))',
                border: '1px solid var(--pz-accent, var(--pz-accent))',
                color: 'var(--pz-accent, var(--pz-accent))',
                fontSize: 13,
                fontWeight: 900,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
              title="Captain Announcement"
            >
              <Icon name="crown" />
            </button>
          )}

          {/* Discreet Emergency SOS */}
          <button
            type="button"
            onClick={() => void sendSOS()}
            style={{
              height: 34,
              padding: '0 10px',
              backgroundColor: 'var(--pz-bad-bg, var(--pz-bad-bg))',
              border: '1px solid var(--pz-bad, var(--pz-bad))',
              color: 'var(--pz-bad, var(--pz-bad))',
              borderRadius: 10,
              fontSize: 11.5,
              fontWeight: 900,
              cursor: 'pointer',
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              letterSpacing: 0.5,
            }}
            title="Emergency SOS"
          >
            SOS
          </button>

          {/* End / Leave Ride */}
          {isLead && (
            <button
              type="button"
              onClick={handleEndRide}
              disabled={endingRide}
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                backgroundColor: 'var(--pz-surface, var(--pz-surface))',
                border: '1px solid var(--pz-line, var(--pz-line))',
                color: 'var(--pz-bad, var(--pz-bad))',
                fontSize: 13,
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
              title="End ride for everyone"
            >
              {endingRide ? '...' : <Icon name="stop" />}
            </button>
          )}
        </div>
      </div>

      {readyStep && sessionId && user?.id && (
        <RideReadyModal
          step={readyStep}
          initialChecked={loadChecked(sessionId, user.id)}
          initialFuel={fuelState}
          currentAlongM={myAlong}
          routeLeftKm={routeLeftKm}
          onClose={() => { saveReady(sessionId, user.id, loadChecked(sessionId, user.id), true); setReadyStep(null); }}
          onSaveChecklist={(checked) => saveReady(sessionId, user.id, checked, true)}
          onSaveFuel={(f) => { saveFuelState(sessionId, user.id, f); setFuelState(f); setReadyStep(null); }}
        />
      )}

      {/* Map tab — always rendered, shown/hidden via visibility so Leaflet doesn't break */}
      <div style={{
        order: 1,
        flex: tab === 'map' ? 1 : 0,
        overflowY: 'auto',
        overflowX: 'hidden',
        WebkitOverflowScrolling: 'touch',
        display: tab === 'map' ? 'flex' : 'none',
        flexDirection: 'column',
        position: 'relative',
        backgroundColor: 'var(--pz-bg)',
        minHeight: 0,
      }}>
        <Freeze frozen={tab !== 'map'}>
        {/* Feature E2: Planned Route Progress Strip along planned line */}
        {splitView && activeRoute.length > 1 && (
          <div style={{ order: 2, flexShrink: 0 }}>
          <RouteProgressStrip
            routeTitle={session?.trips?.title ? `${session.trips.title}` : 'Planned Route Progress'}
            totalDistanceMeters={totalRouteDist}
            riders={ridersForProgressStrip}
            stops={stopsForProgressStrip}
            onSelectRider={(uid) => {
              const found = ridersWithFreshness.find((r) => r.userId === uid);
              if (found && found.lat && found.lng) {
                setFollowing(false);
                setFocusTarget([found.lat, found.lng]);
              }
            }}
            onSelectStop={(stopId) => {
              const found = itineraryStops.find((s) => s.id === stopId);
              if (found && found.lat && found.lng) {
                setFollowing(false);
                setFocusTarget([found.lat as number, found.lng as number]);
              }
            }}
          />
          </div>
        )}

        {/* Map Section (Card style in Split View, 100% edge-to-edge in Full Map) */}
        <div className="warm-map-container" style={{
          order: 1,
          width: splitView ? 'auto' : '100%',
          alignSelf: 'stretch',
          boxSizing: 'border-box',
          flex: splitView ? '0 0 clamp(240px, 42vh, 400px)' : '1 1 auto',
          height: splitView ? 'clamp(240px, 42vh, 400px)' : '100%',
          minHeight: 0,
          margin: splitView ? '0 12px 6px' : '0',
          borderRadius: splitView ? 18 : 0,
          border: splitView ? '1.5px solid var(--pz-line)' : 'none',
          position: 'relative',
          overflow: 'hidden',
          transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
          backgroundColor: 'var(--pz-bg)',
          boxShadow: splitView ? '0 4px 16px rgba(0, 0, 0, 0.35)' : 'none',
        }}>
          {gpsError && (
            <div style={{
              position: 'absolute',
              inset: 0,
              zIndex: 2000,
              backgroundColor: 'var(--pz-bg)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              padding: 'max(24px, env(safe-area-inset-top, 24px)) 20px max(28px, env(safe-area-inset-bottom, 28px))',
              boxSizing: 'border-box',
              overflowY: 'auto',
            }}>
              <div>
                {/* Brand Header: ■ PAYANAM */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 24, marginTop: 4 }}>
                  <div style={{ width: 12, height: 12, backgroundColor: 'var(--pz-accent)', borderRadius: 2 }} />
                  <span style={{ color: 'var(--text-primary)', fontWeight: 900, fontSize: 18, letterSpacing: 1.5 }}>PAYANAM</span>
                </div>

                {/* Step Card */}
                <div style={{
                  backgroundColor: 'var(--pz-surface)',
                  border: '1.5px solid var(--pz-line)',
                  borderRadius: 20,
                  padding: '22px 20px',
                  boxShadow: '0 4px 20px rgba(0, 0, 0, 0.3)',
                }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--pz-warn)', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 8 }}>
                    CONVOY GPS READY
                  </div>
                  <h3 style={{ fontSize: 20, fontWeight: 900, margin: '0 0 10px', color: 'var(--text-primary)', letterSpacing: -0.3 }}>
                    Live convoy tracking
                  </h3>
                  <p style={{ fontSize: 14, color: 'var(--pz-muted)', lineHeight: 1.5, margin: '0 0 14px' }}>
                    We use your location only while the ride is active so your convoy can see your live position and keep the group together.
                  </p>
                  <div style={{
                    backgroundColor: 'var(--pz-warn-bg)',
                    border: '1px solid var(--pz-warn-bg)',
                    borderRadius: 12,
                    padding: '10px 14px',
                    fontSize: 12,
                    color: 'var(--text-primary)',
                    lineHeight: 1.45,
                  }}>
                    <strong>iPhone Safari Tip:</strong> If location is blocked, tap the <strong>aA</strong> icon in your address bar → <strong>Website Settings</strong> → <strong>Location</strong> → <strong>Allow</strong>, then tap Allow below.
                  </div>
                </div>
              </div>

              {/* Fixed Bottom Buttons */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, width: '100%', marginTop: 24 }}>
                <button
                  type="button"
                  onClick={() => {
                    setGpsError('');
                    navigator.geolocation?.getCurrentPosition(
                      () => setGpsError(''),
                      (err) => setGpsError(err.message || 'GPS permission needed')
                    );
                  }}
                  style={{
                    width: '100%',
                    padding: '16px',
                    backgroundColor: 'var(--pz-accent)',
                    color: 'var(--pz-on-accent)',
                    border: 'none',
                    borderRadius: 14,
                    fontWeight: 900,
                    fontSize: 16,
                    cursor: 'pointer',
                    boxShadow: '0 4px 16px var(--pz-warn-bg)',
                    textAlign: 'center',
                  }}
                >
                  Allow location & share live
                </button>
                <button
                  type="button"
                  onClick={() => setGpsError('')}
                  style={{
                    width: '100%',
                    padding: '16px',
                    backgroundColor: 'var(--pz-surface)',
                    color: 'var(--text-primary)',
                    border: '1.5px solid var(--pz-line)',
                    borderRadius: 14,
                    fontWeight: 800,
                    fontSize: 15,
                    cursor: 'pointer',
                    textAlign: 'center',
                  }}
                >
                  View map anyway without GPS
                </button>
              </div>
            </div>
          )}

                {/* Alerts stack: capped in height so the map always keeps its room */}
                <div className="ride-notifs" style={{ position: 'absolute', left: 0, right: 0, top: 58, zIndex: 1100, maxHeight: 'calc(100% - 130px)', overflowY: 'auto', WebkitOverflowScrolling: 'touch', pointerEvents: 'none', filter: 'drop-shadow(0 6px 14px rgba(0,0,0,0.28))' }}>
                {/* Missing rider alert (captain only, ride map tab only), grouped into one row */}
                {isLead && tab === 'map' && (() => {
                  const list = missingRiders.filter((r) => !dismissedMissing.includes(r.userId));
                  if (list.length === 0) return null;
                  const names = list.length === 1 ? list[0].userName : list.length === 2 ? `${list[0].userName} and ${list[1].userName}` : `${list[0].userName} and ${list.length - 1} others`;
                  return (
                    <div role="alert" style={{
                      margin: '4px 12px 4px', padding: '8px 10px 8px 12px', borderRadius: 12, display: 'flex', alignItems: 'center', gap: 10,
                      background: 'var(--pz-surface)', border: '1px solid var(--pz-line)', borderLeft: '4px solid var(--pz-bad)',
                    }}>
                      <span style={{ color: 'var(--pz-bad)', display: 'inline-flex', fontSize: 18 }}><Icon name="warning" /></span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: 13, color: 'var(--pz-ink)', overflowWrap: 'anywhere' }}>{names} may be missing</div>
                        <div style={{ fontSize: 12, color: 'var(--pz-muted)' }}>Last seen {list[0].freshness.ageLabel}</div>
                      </div>
                      <button type="button" className="pz-btn small" onClick={() => handleFocusRider(list[0])}>Locate</button>
                      <button type="button" onClick={() => setDismissedMissing((p) => [...p, ...list.map((r) => r.userId)])}
                        aria-label="Dismiss" title="Dismiss"
                        style={{ width: 32, height: 32, borderRadius: 999, border: '1px solid var(--pz-line)', background: 'var(--pz-bg)', color: 'var(--pz-ink)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Icon name="close" />
                      </button>
                    </div>
                  );
                })()}
          
                {/* Fuel range chip (ride map tab only) */}
                {tab === 'map' && fuelState && (() => {
                  const left = rangeLeftKm(fuelState, myAlong);
                  const short = routeLeftKm != null && left < routeLeftKm;
                  const low = left < 40;
                  if (!low && !short) return null;
                  return (
                    <button type="button" onClick={() => setReadyStep('fuel')} style={{
                      margin: '4px 12px 4px', padding: '8px 12px', borderRadius: 12, flexShrink: 0, cursor: 'pointer', textAlign: 'left', width: 'calc(100% - 24px)',
                      display: 'flex', alignItems: 'center', gap: 10, color: 'var(--pz-ink)',
                      background: 'var(--pz-surface)', border: `1.5px solid ${low ? 'var(--pz-bad)' : short ? 'var(--pz-warn)' : 'var(--pz-line)'}`,
                    }}>
                      <span style={{ display: 'inline-flex', color: low ? 'var(--pz-bad)' : 'var(--pz-accent)' }}><Icon name="fuel" /></span>
                      <span style={{ flex: 1, fontSize: 13, fontWeight: 700 }}>
                        Fuel range about {left} km
                        {routeLeftKm != null && <span style={{ fontWeight: 500, color: 'var(--pz-muted)' }}>{short ? `, route has ${Math.round(routeLeftKm)} km left: plan a fuel stop` : `, enough for the ${Math.round(routeLeftKm)} km left`}</span>}
                      </span>
                      <span style={{ fontSize: 12, color: 'var(--pz-accent)', fontWeight: 800 }}>Refuelled?</span>
                    </button>
                  );
                })()}
          
          
          
                {/* Floating HUD Toast */}
                {toast && (
                  <div style={{
                    position: 'fixed',
                    top: 'max(60px, calc(env(safe-area-inset-top, 0px) + 16px))',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    zIndex: 9999,
                    background: 'rgba(17, 24, 39, 0.95)',
                    border: '1px solid #f59e0b',
                    color: '#fff',
                    padding: '8px 16px',
                    borderRadius: 20,
                    fontSize: 13,
                    fontWeight: 700,
                    boxShadow: '0 4px 15px rgba(0,0,0,0.5)',
                    animation: 'fadeIn 0.2s ease-out',
                    maxWidth: 'calc(100vw - 32px)',
                    textAlign: 'center',
                    boxSizing: 'border-box',
                  }}>
                    {toast}
                  </div>
                )}
          
                {/* Feature K: Captain Announcement Alert Card (Members see the announcement as an alert) */}
                {activeAnnouncement && (
                  <div style={{
                    margin: '4px 12px 6px',
                    padding: '8px 10px 8px 12px',
                    borderRadius: 12,
                    backgroundColor: 'var(--pz-surface)',
                    border: '1px solid var(--pz-line)',
                    borderLeft: activeAnnouncement.urgency === 'high' ? '4px solid var(--pz-bad)' : '4px solid var(--pz-accent)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    flexShrink: 0,
                    zIndex: 35,
                    animation: 'slideDown 0.25s ease-out',
                  }}>
                    <div style={{
                      width: 36,
                      height: 36,
                      borderRadius: 10,
                      backgroundColor: activeAnnouncement.urgency === 'high' ? 'var(--pz-bad-bg)' : 'var(--pz-warn-bg)',
                      border: activeAnnouncement.urgency === 'high' ? '1px solid var(--pz-bad)' : '1px solid var(--pz-accent)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 20,
                      flexShrink: 0,
                    }}>
                      <Icon name={activeAnnouncement.icon} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                        <span style={{
                          fontSize: 9,
                          fontWeight: 900,
                          color: activeAnnouncement.urgency === 'high' ? 'var(--pz-bad)' : 'var(--pz-accent)',
                          letterSpacing: 0.8,
                          textTransform: 'uppercase',
                        }}>
                          CAPTAIN ANNOUNCEMENT
                        </span>
                        <span style={{ fontSize: 9.5, color: 'var(--pz-muted)', fontWeight: 600 }}>
                          {activeAnnouncement.timestamp}
                        </span>
                      </div>
                      <div style={{ fontSize: 14, fontWeight: 900, color: 'var(--text-primary)', lineHeight: 1.2 }}>
                        {activeAnnouncement.title}
                      </div>
                      {activeAnnouncement.message && (
                        <div style={{ fontSize: 11.5, color: 'var(--pz-muted)', fontWeight: 600, marginTop: 2, lineHeight: 1.3 }}>
                          {activeAnnouncement.message}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveAnnouncement(null)}
                      style={{
                        padding: '6px 12px',
                        backgroundColor: 'var(--pz-bg)',
                        border: '1.5px solid var(--pz-line)',
                        borderRadius: 10,
                        color: 'var(--text-primary)',
                        fontSize: 11,
                        fontWeight: 800,
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      Got it
                    </button>
                  </div>
                )}
          
                {/* Feature P1: Step 3 - If tracking stops: The Ride tab warns: Tracking paused. Reopen Payanam. */}
                {trackingStatus.isPaused && (
                  <TrackingPausedBanner
                    pauseReason={trackingStatus.pauseReason}
                    onResume={() => {
                      backgroundTrackingEngine.resumeTracking();
                      setToast('Tracking resumed');
                      setTimeout(() => setToast(''), 3000);
                    }}
                    onOpenMeSettings={() => setTab('me')}
                  />
                )}
          
                {/* Feature C: Route-deviation alert card */}
                <RouteDeviationCard
                  alerts={activeDeviationAlerts}
                  isCaptain={isLead}
                  currentUserId={user?.id}
                  onRegroup={handleRegroup}
                  onFocusRider={(lat, lng) => {
                    setFocusTarget([lat, lng]);
                    setFollowing(false);
                    setToast('Focused on off-route rider');
                  }}
                  onNavigateBack={(lat, lng) => {
                    setNavTarget({ name: 'Planned Route Rejoin Point', lat, lng });
                    setShowNavModal(true);
                  }}
                  onDismiss={(userId) => {
                    setDismissedDeviations((prev) => new Set([...prev, userId]));
                  }}
                />
          
                {/* Feature D: Battery-saver mode note on Ride tab */}
                <BatterySaverNote
                  enabled={batterySaver}
                  onOpenSettings={() => setTab('me')}
                />
          
                {/* Feature J: Arrival detection offer (<200m) */}
                {isArrivalZone && pinnedStop && !isMeArrived && !arrivalOfferDismissed && (
                  <ArrivalOfferBanner
                    stopName={pinnedStop.name}
                    distanceMeters={(distToPinnedStop ?? 0.1) * 1000}
                    onConfirmArrival={() => handleToggleMyArrival(true)}
                    onDismiss={() => setArrivalOfferDismissed(true)}
                  />
                )}
          
                {/* Feature J: Missed stop prompt (>350m past stop) */}
                {isMissedStop && pinnedStop && !isMeArrived && !missedPromptDismissed && (
                  <MissedStopPromptCard
                    pinnedStop={pinnedStop}
                    onConfirmStopped={() => handleToggleMyArrival(true)}
                    onSkipStop={() => setMissedPromptDismissed(true)}
                    onTurnBack={() => {
                      setNavTarget({ name: pinnedStop.name, lat: pinnedStop.lat, lng: pinnedStop.lng });
                      setShowNavModal(true);
                      setMissedPromptDismissed(true);
                    }}
                  />
                )}
          
                {/* Feature F+I: Stop Pre-Alert & Arrival Card */}
                {!dismissStopApproach && pinnedStop && (stopApproachEval.isApproaching || isMeArrived) && (
                  <StopApproachCard
                    pinnedStop={pinnedStop}
                    stage={stopApproachEval.stage}
                    distanceKm={distToPinnedStop}
                    etaFormatted={stopApproachEval.etaFormatted}
                    arrivedCount={arrivedCount}
                    totalCount={ridersWithFreshness.length}
                    isMeArrived={isMeArrived}
                    onToggleMyArrival={handleToggleMyArrival}
                    onOpenDetail={() => setShowStopDetailSheet(true)}
                    onOpenNavigation={(target) => {
                      setNavTarget(target);
                      setShowNavModal(true);
                    }}
                    onDismiss={() => setDismissStopApproach(true)}
                  />
                )}
          
                </div>
          
          {/* Road choices (fastest, shortest, others), under the top controls */}
          {!ended && (
            <div style={{ position: 'absolute', top: 56, left: 10, right: 10, zIndex: 1001, pointerEvents: 'none' }}>
              <div style={{ pointerEvents: 'auto', display: 'inline-block', width: '100%', maxWidth: 360 }}>
                <GroupGlance glance={glance} rules={glanceRules} onRules={updateGlanceRules} onQuick={(label) => void pickStatus(label)} onSOS={() => void sendSOS(true)} />
              </div>
            </div>
          )}
          {routeOptions.length > 1 && !ended && (
            <div style={{ position: 'absolute', top: glance.level === 'ok' ? 108 : 108, left: 10, right: 10, zIndex: 999, pointerEvents: 'none' }}>
              <div style={{ pointerEvents: 'auto' }}>
                <RouteOptionsBar compact options={routeCards} selectedId={routeChoice} onSelect={chooseRoute} />
              </div>
            </div>
          )}

          {/* Map Top Control Bar */}
          <div style={{
            position: 'absolute',
            top: 10,
            left: 10,
            right: 10,
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            pointerEvents: 'none',
          }}>
            {/* Left Control Group */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, pointerEvents: 'auto' }}>
              <button
                type="button"
                onClick={() => setSplitView(!splitView)}
                aria-label={splitView ? 'Full map' : 'Map and riders'}
                title={splitView ? 'Full map' : 'Map and riders'}
                style={{
                  width: 38, height: 38, borderRadius: 999, flexShrink: 0, fontSize: 18,
                  backgroundColor: 'rgba(27, 30, 35, 0.88)', backdropFilter: 'blur(10px)',
                  border: '1px solid rgba(255,255,255,0.25)', color: '#FFFFFF', cursor: 'pointer',
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  boxShadow: '0 2px 8px rgba(0, 0, 0, 0.35)',
                }}
              >
                <Icon name={splitView ? 'map' : 'users'} />
              </button>

              <button
                type="button"
                onClick={() => setShowServicePins(!showServicePins)}
                aria-pressed={showServicePins}
                aria-label={showServicePins ? 'Hide services on map' : 'Show services on map'}
                title={showServicePins ? 'Hide services on map' : 'Show services (fuel, repair, food, rest, stay) on map'}
                style={{
                  width: 38, height: 38, borderRadius: 999, flexShrink: 0, fontSize: 18,
                  backgroundColor: showServicePins ? 'var(--pz-warn-bg)' : 'rgba(27, 30, 35, 0.88)',
                  backdropFilter: 'blur(10px)',
                  border: showServicePins ? '1.5px solid var(--pz-accent, #F0C23A)' : '1px solid rgba(255,255,255,0.25)',
                  color: showServicePins ? 'var(--pz-accent, #F0C23A)' : '#FFFFFF', cursor: 'pointer',
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  boxShadow: '0 2px 8px rgba(0, 0, 0, 0.35)',
                }}
              >
                <Icon name="wrench" />
              </button>

              {/* Floating window over other apps (a real window on desktop, a live picture on phones) */}
              <GlancePip state={pipState} onQuick={(label) => void pickStatus(label)} onSOS={() => void sendSOS(true)} />
            </div>

            {/* Right controls */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, pointerEvents: 'none' }}>
            <button
              type="button"
              onClick={() => setReadyStep('fuel')}
              aria-label={fuelState ? 'Fuel range' : 'Set fuel range'}
              title={fuelState ? 'Fuel range' : 'Set fuel range'}
              style={{
                pointerEvents: 'auto', width: 38, height: 38, borderRadius: 999, cursor: 'pointer',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 18,
                backgroundColor: 'rgba(27, 30, 35, 0.88)', backdropFilter: 'blur(10px)',
                border: '1px solid rgba(255,255,255,0.25)', color: '#FFFFFF', boxShadow: '0 2px 8px rgba(0, 0, 0, 0.35)',
              }}
            >
              <Icon name="fuel" />
            </button>
            <button
              type="button"
              onClick={handleToggleScreenLock}
              aria-label="Lock screen against pouch touches"
              title="Lock screen (prevent pouch touches)"
              style={{
                pointerEvents: 'auto', width: 38, height: 38, borderRadius: 999, cursor: 'pointer',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 18,
                backgroundColor: 'rgba(27, 30, 35, 0.88)', backdropFilter: 'blur(10px)',
                border: '1px solid rgba(255,255,255,0.25)', color: 'var(--pz-accent, #F0C23A)', boxShadow: '0 2px 8px rgba(0, 0, 0, 0.35)',
              }}
            >
              <Icon name="lock" />
            </button>
            {wakeLockActive && (
              <div
                style={{
                  pointerEvents: 'auto',
                  backgroundColor: 'rgba(27, 30, 35, 0.88)',
                  backdropFilter: 'blur(10px)',
                  border: '1px solid var(--pz-ok, var(--pz-ok))',
                  color: 'var(--pz-ok, var(--pz-ok))',
                  fontSize: 11,
                  fontWeight: 800,
                  padding: '4px 8px',
                  borderRadius: 20,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 3,
                  boxShadow: '0 2px 8px rgba(0, 0, 0, 0.35)',
                }}
                title="Screen stay-awake is active"
              >
                <span><Icon name="sun" /></span>
                <span className="hide-on-mobile">Screen on</span>
              </div>
            )}
            </div>
          </div>

          {/* Map action buttons (add stop, tell group, re-center) */}
          {splitView && (
            <div style={{ position: 'absolute', right: 12, bottom: 12, zIndex: 1000, display: 'flex', flexDirection: 'column', gap: 10, pointerEvents: 'none' }}>
              {mapFabs}
            </div>
          )}

          {/* Map Follow & Drag Container */}

          <MapContainer center={defaultCenter} zoom={18} style={{ height: '100%', width: '100%' }} zoomControl={false}>
            {/* Auto-invalidates size whenever splitView toggles so tiles cover 100% of screen */}
            <MapResizer splitView={splitView} />

            {/* Free OpenStreetMap tiles rendered in Dark Mode via CSS filter (zero watermarks / zero API keys) */}
            <TileLayer
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              attribution="&copy; OpenStreetMap contributors"
            />
            {myLat && myLng && (
              <MapFollow lat={myLat} lng={myLng} following={following} focusTarget={focusTarget} onDrag={() => { setFollowing(false); setFocusTarget(null); }} />
            )}
            {/* Road-following route (OSRM): Amber dashed route line matching mockup */}
            {routeOptions.length > 0 && (
              <RouteLines options={routeOptions} selectedId={routeChoice} onSelect={chooseRoute} color="#f0c23a" />
            )}
            {routeOptions.length === 0 && (osrmRoute.length > 1 ? osrmRoute : routeCoords).length > 1 && (
              <Polyline positions={osrmRoute.length > 1 ? osrmRoute : routeCoords} color="var(--pz-accent)" weight={5} dashArray="8, 8" opacity={0.95} />
            )}

            {/* Feature B: Rider recorded breadcrumb trails (Group map catches up) */}
            {Object.entries(riderTrails).map(([rId, trailPts]) => {
              if (!trailPts || trailPts.length < 2) return null;
              const rIdx = riders.findIndex((r) => r.user_id === rId);
              const trailColor = rId === user?.id ? 'var(--pz-ok)' : (rIdx >= 0 ? RIDER_COLORS[rIdx % RIDER_COLORS.length] : 'var(--pz-accent)');
              return (
                <Polyline
                  key={`trail-${rId}`}
                  positions={trailPts}
                  pathOptions={{
                    color: trailColor,
                    weight: rId === user?.id ? 4 : 3,
                    opacity: 0.65,
                    lineCap: 'round',
                    lineJoin: 'round',
                  }}
                />
              );
            })}
            {/* Itinerary stop markers along planned line (Feature E2) */}
            {itineraryStops.map((stop) => (
              <Marker
                key={stop.id}
                position={[stop.lat as number, stop.lng as number]}
                icon={makeStopIcon(stop.place, stop.item_type, stop.order_index)}
              />
            ))}
            {/* Pinned target stop marker with pulsating alert */}
            {pinnedStop && (
              <Marker
                position={[pinnedStop.lat, pinnedStop.lng]}
                icon={makePinnedStopIcon(pinnedStop.type)}
              />
            )}
            {/* Feature 3: Nearby services corridor pins on Ride map (Fuel, Repair, Food, Rest, Stay) */}
            {showServicePins &&
              corridorServices.map((srv) => (
                <Marker
                  key={srv.id}
                  position={[srv.lat, srv.lng]}
                  icon={makeServicePinIcon(srv.category, srv.isOpen, srv.name)}
                  eventHandlers={{
                    click: () => {
                      setShowNearbyHelp(true);
                    },
                  }}
                />
              ))}
            {/* My navigation arrow — rotates with heading and dims if stale */}
            {myLat && myLng && (
              <Marker
                position={[myLat, myLng]}
                icon={makeMyNavIcon(colorForUser(user?.id ?? ''), myHeading, myStatus, myFreshness.isStale)}
              />
            )}
            {/* Other riders — dynamic Last-seen & Route Progress marker (Feature A + E2) */}
            {ridersWithFreshness.filter((r) => !r.isMe).map((r) => (
              <Marker
                key={r.userId}
                position={[r.lat, r.lng]}
                icon={createRiderMarkerIcon(
                  r.userName,
                  r.color,
                  r.quickStatus ?? '',
                  r.freshness,
                  r.isCaptain,
                  r.routeStatus
                )}
              />
            ))}
          </MapContainer>
        </div>

        {/* In Split View: Alert Banner + Rider Roster + Next Stop Bottom Dock */}
        {splitView && (
          <div style={{
            order: 3,
            flex: '0 0 auto',
            display: 'flex',
            flexDirection: 'column',
            backgroundColor: 'var(--pz-bg)',
          }}>
            {/* Rider Roster List (Scrolls in available middle space) */}
            <div style={{
              flex: '0 0 auto',
              padding: '8px 12px 12px',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '2px 2px 6px' }}>
                <span style={{ fontSize: 11, fontWeight: 900, color: 'var(--pz-muted)', letterSpacing: 0.8, textTransform: 'uppercase' }}>
                  Convoy Roster ({ridersWithFreshness.length})
                </span>
                <span style={{ fontSize: 11, color: 'var(--pz-ok)', fontWeight: 800 }}>
                  ● {ridersWithFreshness.filter(r => r.freshness.isLive).length} LIVE
                </span>
              </div>

              {ridersWithFreshness.length === 0 && (
                <p style={{ color: 'var(--pz-muted)', textAlign: 'center', marginTop: 14, fontSize: 13 }}>
                  Waiting for riders to join and share GPS...
                </p>
              )}

              {ridersWithFreshness.map((rider) => (
                <RiderRosterRow
                  key={rider.userId}
                  rider={rider}
                  onClick={handleFocusRider}
                />
              ))}
            </div>

            {/* Next Stop Bottom Dock - FIXED AT BOTTOM OF SPLIT VIEW, ALWAYS VISIBLE & TAP-FRIENDLY */}
            {pinnedStop && (
            <div style={{ flexShrink: 0, zIndex: 10, position: 'sticky', bottom: 0, background: 'var(--pz-bg)', paddingTop: 4 }}>
              <NextStopBottomDock
                pinnedStop={pinnedStop}
                distanceKm={pinnedStop && myLat && myLng ? haversineKm(myLat, myLng, pinnedStop.lat, pinnedStop.lng) : null}
                arrivedCount={arrivedCount}
                totalCount={ridersWithFreshness.length}
                onOpenDetail={() => setShowStopDetailSheet(true)}
                onOpenTellGroup={() => setShowTellGroupSheet(true)}
                onPinNewStop={isLead ? () => setShowPinModal(true) : undefined}
                mySpeedKmh={mySpeedKmh}
                isMyStale={myFreshness.isStale || myFreshness.isUnknown}
                myAgeLabel={myFreshness.ageLabel}
                isMeArrived={user?.id ? ridersArrival[user.id]?.status === 'arrived' : false}
                onToggleMyArrival={handleToggleMyArrival}
                onOpenNavigation={() => { setNavTarget({ name: pinnedStop.name, lat: pinnedStop.lat, lng: pinnedStop.lng }); setShowNavModal(true); }}
                onChangeStop={isLead ? () => setShowPinModal(true) : undefined}
              />
            </div>
            )}
          </div>
        )}

        {/* In Full Map View: one bottom stack so action buttons and the dock never overlap */}
        {!splitView && (
          <div style={{
            position: 'absolute', bottom: 8, left: 0, right: 0, zIndex: 1000, pointerEvents: 'none',
            display: 'flex', flexDirection: 'column', gap: 10,
          }}>
            <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 12px', pointerEvents: 'none' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, pointerEvents: 'none' }}>
                {mapFabs}
              </div>
            </div>
            {pinnedStop && (
              <div style={{ pointerEvents: 'auto' }}>
                <NextStopBottomDock
                  pinnedStop={pinnedStop}
                  distanceKm={myLat && myLng ? haversineKm(myLat, myLng, pinnedStop.lat, pinnedStop.lng) : null}
                  arrivedCount={arrivedCount}
                  totalCount={ridersWithFreshness.length}
                  onOpenDetail={() => setShowStopDetailSheet(true)}
                  onOpenTellGroup={() => setShowTellGroupSheet(true)}
                  onPinNewStop={isLead ? () => setShowPinModal(true) : undefined}
                  mySpeedKmh={mySpeedKmh}
                  isMyStale={myFreshness.isStale || myFreshness.isUnknown}
                  myAgeLabel={myFreshness.ageLabel}
                  isMeArrived={user?.id ? ridersArrival[user.id]?.status === 'arrived' : false}
                  onToggleMyArrival={handleToggleMyArrival}
                  onOpenNavigation={() => { setNavTarget({ name: pinnedStop.name, lat: pinnedStop.lat, lng: pinnedStop.lng }); setShowNavModal(true); }}
                  onChangeStop={isLead ? () => setShowPinModal(true) : undefined}
                />
              </div>
            )}
          </div>
        )}
        </Freeze>
      </div>

      {/* Plan Tab (Mockup Screen 7: Trip detail · itinerary) */}
      {tab === 'plan' && (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', backgroundColor: 'var(--pz-bg)', padding: '12px 16px' }}>
          {/* Top Subheader Filter Tabs */}
          <div role="tablist" style={{ display: 'flex', gap: 8, marginBottom: 14, flexShrink: 0, position: 'relative', zIndex: 5 }}>
            {([['itinerary', 'ITINERARY'], ['people', 'PEOPLE'], ['money', 'MONEY']] as const).map(([key, label]) => {
              const active = key !== 'people' && planSection === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => (key === 'people' ? setTab('riders') : setPlanSection(key))}
                  style={{
                    backgroundColor: active ? 'var(--pz-accent)' : 'transparent',
                    color: active ? 'var(--pz-on-accent)' : 'var(--pz-muted)',
                    border: 'none', borderRadius: 20, padding: '6px 14px', fontSize: 11, fontWeight: 800, cursor: 'pointer',
                  }}
                >
                  {label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setShowNearbyHelp(true)}
              style={{ background: 'none', border: 'none', color: 'var(--pz-warn)', padding: '6px 10px', fontSize: 11, fontWeight: 800, cursor: 'pointer' }}
            >
              HELP <Icon name="arrowRight" />
            </button>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {planSection === 'money' && session?.trip_id && user && (
              <ExpenseTracker tripId={session.trip_id} currentUserId={user.id} tripTitle={session?.trips?.title ?? 'Trip'} />
            )}
            {planSection === 'itinerary' && (
            <>
            {/* Feature 2: Trip Completed Celebration Banner (Only when ride is ended) */}
            {ended && milestoneSummary && (
              <TripCompletedBanner
                fromPlace={session?.trips?.from_place || 'Bengaluru'}
                toPlace={session?.trips?.to_place || 'Kasaragod'}
                days={session?.trips?.days || 3}
                distanceKm={milestoneSummary.totalDistanceKm}
                onShareMilestones={() => setShowMilestoneModal(true)}
              />
            )}

            {/* Itinerary Section Card */}
            <div style={{ backgroundColor: 'var(--pz-surface)', borderRadius: 18, border: '1.5px solid var(--pz-line)', padding: '16px 18px' }}>
              <div style={{ fontSize: 17, fontWeight: 900, color: 'var(--pz-ink)', letterSpacing: -0.2, lineHeight: 1.25, overflowWrap: 'anywhere' }}>
                {session?.trips?.title ?? 'Trip itinerary'}
              </div>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--pz-muted)', margin: '4px 0 12px' }}>
                {[
                  session?.trips?.days ? `${session.trips.days} day${session.trips.days === 1 ? '' : 's'}` : null,
                  `${ridersWithFreshness.length} rider${ridersWithFreshness.length === 1 ? '' : 's'}`,
                  `${allPlanStops.length} stop${allPlanStops.length === 1 ? '' : 's'}`,
                ].filter(Boolean).join(' · ')}
              </div>

              {/* Dynamic Route Itinerary with 'FROM CHAT' tags (Feature H2 & Mockup 7) */}
              {allPlanStops.length === 0 && (
                <p style={{ margin: '8px 0 12px', fontSize: 13, color: 'var(--pz-muted)' }}>No stops planned yet. Add the first one below.</p>
              )}
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {allPlanStops.map((stop, idx) => (
                  <ItineraryStopItem
                    key={stop.id || `${stop.place}-${idx}`}
                    stop={stop}
                    index={idx}
                    isPinned={pinnedStop?.name === stop.place}
                    onPinStop={isLead ? (s) => {
                      if (s.lat && s.lng) {
                        handlePinStop({
                          id: s.id,
                          name: s.place,
                          lat: s.lat,
                          lng: s.lng,
                          type: s.item_type || 'stop',
                          dayNumber: s.day_number,
                          description: s.description,
                        }, false);
                        setTab('map');
                      } else {
                        setToast(`Location coordinates not available for ${s.place}`);
                        setTimeout(() => setToast(''), 2500);
                      }
                    } : undefined}
                    onOpenNavigation={(s) => {
                      if (s.lat && s.lng) {
                        setNavTarget({ name: s.place, lat: s.lat, lng: s.lng });
                        setShowNavModal(true);
                      }
                    }}
                  />
                ))}
              </div>

              {/* Action row: Add planned stop & Propose edit (Feature 1A) */}
              <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                {isLead && (
                <button
                  type="button"
                  onClick={() => setShowPinModal(true)}
                  style={{
                    flex: 1,
                    padding: '10px',
                    backgroundColor: 'var(--pz-bg)',
                    border: '1.5px dashed var(--pz-line)',
                    borderRadius: 10,
                    color: 'var(--pz-warn)',
                    fontWeight: 800,
                    fontSize: 12,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                  }}
                >
                  <span><Icon name="plus" /></span> Add planned stop
                </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowProposeModal(true)}
                  style={{
                    flex: 1,
                    padding: '10px',
                    backgroundColor: 'var(--pz-bg)',
                    border: '1.5px dashed var(--pz-accent)',
                    borderRadius: 10,
                    color: 'var(--pz-warn)',
                    fontWeight: 800,
                    fontSize: 12,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                  }}
                >
                  <span><Icon name="bulb" /></span> Propose edit
                </button>
              </div>
            </div>

            {/* Feature 1A Step 4: Proposed Itinerary Edits List (Approved by Captain/Owner) */}
            {proposals.map((prop) => (
              <ItineraryProposalCard
                key={prop.id}
                proposal={prop}
                isCaptain={isLead}
                onAccept={handleAcceptProposal}
                onDecline={handleDeclineProposal}
              />
            ))}

            {/* Feature 1A Step 2: Convoy Invitation Card (Link or Code) */}
            {isLead && (
            <ConvoyInviteCard
              inviteCode={session?.trip_id?.slice(0, 6).toUpperCase() || 'BLR9X2'}
              tripTitle={session?.trips?.title}
              fromPlace={session?.trips?.from_place}
              toPlace={session?.trips?.to_place}
            />
            )}

            {/* Feature 1B: Publish Itinerary Publicly Card */}
            {session?.trips && isLead && (
              <button
                type="button"
                onClick={() => setShowPublishModal(true)}
                style={{
                  padding: '12px 14px',
                  backgroundColor: 'var(--pz-surface)',
                  border: isTripPublished(session.trips.id) ? '1.5px solid var(--pz-ok)' : '1.5px dashed var(--pz-accent)',
                  borderRadius: 14,
                  color: isTripPublished(session.trips.id) ? 'var(--pz-ok)' : 'var(--pz-accent)',
                  fontWeight: 800,
                  fontSize: 13,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <span><Icon name="globe" /></span>
                <span>{isTripPublished(session.trips.id) ? 'Live in Discover (Settings)' : 'Publish Itinerary to Discover'}</span>
              </button>
            )}

            {/* Feature 2: Share Trip Milestones Button */}
            {session?.trips && milestoneSummary && (
              <button
                type="button"
                onClick={() => setShowMilestoneModal(true)}
                style={{
                  padding: '12px 14px',
                  backgroundColor: 'var(--pz-warn-bg)',
                  border: '1.5px solid var(--pz-accent)',
                  borderRadius: 14,
                  color: 'var(--pz-warn)',
                  fontWeight: 900,
                  fontSize: 13,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <span><Icon name="trophy" /></span>
                <span>Share Trip Milestones & Commemorative Card</span>
              </button>
            )}

            {/* Amenities Shortcut */}
            <button
              type="button"
              onClick={() => setShowNearbyHelp(true)}
              style={{ padding: '14px', backgroundColor: 'var(--pz-surface)', border: '1.5px solid var(--pz-line)', borderRadius: 14, color: 'var(--text-primary)', fontWeight: 800, fontSize: 14, cursor: 'pointer' }}
            >
              View route-cached amenities (fuel, repair, food)
            </button>
            </>
            )}
          </div>
        </div>
      )}

      {/* Discover tab (Feature 1B: Discover search, verified routes, and source-attributed copying) */}
      {tab === 'discover' && (
        <DiscoverTab
          currentUser={user}
          onTripCopied={(draft) => {
            setToast(`Copied "${draft.title}" to My Trips! Draft created with credit to source`);
            setTimeout(() => setToast(''), 3500);
          }}
          onOpenPublishFlow={session?.trips && isLead ? () => setShowPublishModal(true) : undefined}
        />
      )}

      {/* Chat panel (Mockup Screen 4: Trip chat with Location Cards & WhatsApp Link) */}
      {tab === 'chat' && (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', backgroundColor: 'var(--pz-bg)' }}>
          <div style={{ flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '10px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {messages.length === 0 && (
              <div style={{ textAlign: 'center', marginTop: 40 }}>
                <p style={{ color: 'var(--text-primary)', fontWeight: 700, fontSize: 15 }}>No messages yet.</p>
                <p style={{ color: 'var(--pz-muted)', fontSize: 13 }}>Share a stop or say hi to your group!</p>
              </div>
            )}
            {messages.map((m) => {
              const isMe = m.user_id === user?.id;
              const isPreset = m.message_type === 'preset' || Boolean(getPresetInfo(m.message));
              const isStatus = m.message_type === 'status';
              const isAnnouncement = m.message_type === 'announcement';
              const isStopArrival = m.message_type === 'stop_arrival';

              // Feature G: One-tap status preset cards in trip chat
              if (isPreset) {
                return (
                  <PresetCard
                    key={m.id}
                    messageId={m.id}
                    senderId={m.user_id}
                    senderName={m.user_name}
                    messageText={m.message}
                    createdAt={m.created_at}
                    isMe={isMe}
                    deliveryReceipts={deliveryReceipts[m.id]}
                    allRiders={ridersWithFreshness.map((r) => ({ userId: r.userId, userName: r.userName }))}
                    isCaptain={session?.started_by === m.user_id || m.user_name?.toLowerCase().includes('captain')}
                  />
                );
              }

              if (isStatus || isStopArrival) {
                return (
                  <div key={m.id} style={{ textAlign: 'center', margin: '2px 0' }}>
                    <span style={{
                      fontSize: 11,
                      color: isStopArrival ? 'var(--pz-ok)' : 'var(--pz-muted)',
                      background: isStopArrival ? 'var(--pz-ok-bg)' : 'var(--pz-surface)',
                      border: isStopArrival ? '1.5px solid var(--pz-ok)' : '1.5px solid var(--pz-line)',
                      padding: '3px 12px',
                      borderRadius: 14,
                      fontWeight: 700,
                    }}>
                      {m.message}
                    </span>
                  </div>
                );
              }

              if (isAnnouncement) {
                return (
                  <div key={m.id} style={{
                    background: 'var(--pz-warn-bg)',
                    border: '1.5px solid var(--pz-accent)',
                    borderRadius: 16,
                    padding: '12px 14px',
                    margin: '4px 0',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 900, color: 'var(--pz-warn)', textTransform: 'uppercase' }}>
                      <span><Icon name="megaphone" /></span>
                      <span>Captain Announcement · {m.user_name}</span>
                    </div>
                    <div style={{ color: 'var(--text-primary)', fontSize: 14, fontWeight: 700, marginTop: 4 }}>
                      {m.message}
                    </div>
                  </div>
                );
              }

              // Feature H2: Parse location details from message text or metadata
              const parsedLoc = parseLocationFromMessage(m.message);
              const hasStopMention = m.message_type === 'location_share' || parsedLoc.isLocation || m.message_type === 'stop_pin';

              return (
                <div key={m.id} style={{ display: 'flex', flexDirection: 'column', alignItems: isMe ? 'flex-end' : 'flex-start' }}>
                  {!isMe && (
                    <span style={{ fontSize: 12, color: 'var(--pz-muted)', marginBottom: 4, fontWeight: 700 }}>
                      {m.user_name}
                    </span>
                  )}
                  <div style={{
                    maxWidth: '88%',
                    padding: '12px 16px',
                    borderRadius: 20,
                    background: isMe ? 'var(--pz-warn-bg)' : 'var(--pz-surface)',
                    color: 'var(--pz-ink)',
                    border: isMe ? '1.5px solid var(--pz-accent)' : '1.5px solid var(--pz-line)',
                    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.25)',
                  }}>
                    {m.message_type !== 'location_share' && m.message_type !== 'stop_pin' && <div style={{ fontSize: 14, lineHeight: 1.4, overflowWrap: 'anywhere' }}>{m.message}</div>}

                    {/* Feature H2: Reusable Embedded Location Card with Captain 'Confirm as stop' & 'FROM CHAT' link */}
                    {hasStopMention && (
                      <ChatLocationCard
                        placeName={parsedLoc.placeName || pinnedStop?.name || 'Shared Location'}
                        lat={parsedLoc.lat ?? (pinnedStop?.lat || null)}
                        lng={parsedLoc.lng ?? (pinnedStop?.lng || null)}
                        note={parsedLoc.note}
                        createdAt={m.created_at}
                        isCaptain={isLead}
                        isConfirmed={isStopConfirmedInItinerary(
                          parsedLoc.placeName || pinnedStop?.name || '',
                          parsedLoc.lat,
                          parsedLoc.lng,
                          session?.itinerary
                        )}
                        onConfirmAsStop={async (place, lat, lng, note) => {
                          await handleCaptainConfirmStop(place, lat, lng, note, m.id);
                        }}
                        onViewInPlan={() => setTab('plan')}
                        onOpenInMaps={(lat, lng, place) => {
                          setNavTarget({ name: place, lat, lng });
                          setShowNavModal(true);
                        }}
                      />
                    )}
                  </div>
                  <span style={{ fontSize: 10, color: 'var(--pz-muted)', marginTop: 3 }}>
                    {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              );
            })}
            <div ref={chatBottomRef} />
          </div>

          {/* Quick Chat Pill Row & Feature G Presets */}
          <div style={{ padding: '6px 14px', background: 'var(--pz-bg)', display: 'flex', gap: 8, borderTop: '1px solid var(--pz-line)', overflowX: 'auto' }}>
            <button
              type="button"
              onClick={() => setShowTellGroupSheet(true)}
              style={{
                padding: '6px 14px',
                background: 'var(--pz-warn-bg)',
                border: '1.5px solid var(--pz-accent)',
                borderRadius: 14,
                color: 'var(--pz-warn)',
                fontSize: 12,
                fontWeight: 800,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                display: 'flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <span>Tell group</span>
            </button>

            {/* Feature H2: Direct Share Location Button */}
            <button
              type="button"
              onClick={() => setShowShareLocationModal(true)}
              style={{
                padding: '6px 13px',
                background: 'var(--pz-warn-bg)',
                border: '1.5px solid var(--pz-accent)',
                borderRadius: 14,
                color: 'var(--pz-warn)',
                fontSize: 12,
                fontWeight: 800,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                display: 'flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <span>Share Location</span>
            </button>

            {RIDER_STATUS_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => pickStatus(p.label)}
                style={{
                  padding: '6px 12px',
                  background: 'var(--pz-surface)',
                  border: '1.5px solid var(--pz-line)',
                  borderRadius: 14,
                  color: 'var(--text-primary)',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <span><Icon name={p.icon} /></span>
                <span>{p.label}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={handleShareCurrentLocation}
              style={{ padding: '6px 12px', background: 'var(--pz-surface)', border: '1.5px solid var(--pz-line)', borderRadius: 14, color: 'var(--text-primary)', fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
            >
              Quick GPS
            </button>
            <button
              type="button"
              onClick={() => (isLead ? setShowPinModal(true) : setShowProposeModal(true))}
              style={{ padding: '6px 12px', background: 'var(--pz-surface)', border: '1.5px solid var(--pz-line)', borderRadius: 14, color: 'var(--text-primary)', fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
            >
              {isLead ? 'Pin Stop' : 'Propose Stop'}
            </button>
            <button
              type="button"
              onClick={() => setShowNearbyHelp(true)}
              style={{ padding: '6px 12px', background: 'var(--pz-surface)', border: '1.5px solid var(--pz-line)', borderRadius: 14, color: 'var(--text-primary)', fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
            >
              Nearby Amenities
            </button>
          </div>

          {/* Message Input matching mockup */}
          <div style={{ padding: '8px 14px 10px', background: 'var(--pz-bg)', display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              type="button"
              onClick={() => setShowShareLocationModal(true)}
              title="Share GPS or Drop a Pin"
              style={{
                width: 44,
                height: 44,
                borderRadius: '50%',
                backgroundColor: 'var(--pz-surface)',
                border: '1.5px solid var(--pz-line)',
                color: 'var(--pz-warn)',
                fontSize: 18,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Icon name="pin" />
            </button>
            <input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && sendChat()}
              placeholder="Type a message..."
              style={{ flex: 1, background: 'var(--pz-surface)', border: '1.5px solid var(--pz-line)', borderRadius: 24, padding: '11px 18px', color: 'var(--text-primary)', fontSize: 14, outline: 'none' }}
            />
            <button
              onClick={sendChat}
              disabled={sending || !chatInput.trim()}
              style={{
                width: 44,
                height: 44,
                borderRadius: '50%',
                backgroundColor: 'var(--pz-accent)',
                color: 'var(--pz-on-accent)',
                border: 'none',
                fontWeight: 900,
                fontSize: 16,
                cursor: 'pointer',
                opacity: sending || !chatInput.trim() ? 0.5 : 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Icon name="arrowRight" />
            </button>
          </div>
        </div>
      )}

      {/* Riders panel — Convoy Roster with Last-seen Freshness & Hollow Markers */}
      {tab === 'riders' && (
        <div style={{ flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '12px 14px', backgroundColor: 'var(--pz-bg)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '8px 2px 10px' }}>
            <span style={{ fontSize: 11, fontWeight: 900, color: 'var(--pz-muted)', letterSpacing: 0.8, textTransform: 'uppercase' }}>
              Convoy Roster ({ridersWithFreshness.length})
            </span>
            <span style={{ fontSize: 11, color: 'var(--pz-ok)', fontWeight: 800 }}>
              ● {ridersWithFreshness.filter((r) => r.freshness.isLive).length} LIVE
            </span>
          </div>

          {ridersWithFreshness.length === 0 && (
            <p style={{ color: 'var(--pz-muted)', textAlign: 'center', marginTop: 40, fontSize: 13 }}>
              No riders online yet. Positions will appear here when riders connect.
            </p>
          )}

          {ridersWithFreshness.map((rider) => (
            <RiderRosterRow
              key={rider.userId}
              rider={rider}
              onClick={(r) => {
                setTab('map');
                handleFocusRider(r);
              }}
            />
          ))}
        </div>
      )}

      {/* Nav / Directions panel */}
      {tab === 'nav' && (
        <div style={{ flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch', background: 'var(--pz-bg)', padding: '12px 16px' }}>
          {/* Quick Launch External Navigation Apps */}
          <div style={{ padding: '12px 16px', background: 'var(--pz-surface)', border: '1.5px solid var(--pz-line)', borderRadius: 16, marginBottom: 12, display: 'flex', gap: 10 }}>
            <button
              onClick={() => {
                if (pinnedStop) {
                  setNavTarget({ name: pinnedStop.name, lat: pinnedStop.lat, lng: pinnedStop.lng });
                  setShowNavModal(true);
                } else if (session?.trips?.to_lat && session?.trips?.to_lng) {
                  setNavTarget({ name: session.trips.to_place, lat: session.trips.to_lat, lng: session.trips.to_lng });
                  setShowNavModal(true);
                } else if (itineraryStops[0]?.lat && itineraryStops[0]?.lng) {
                  setNavTarget({ name: itineraryStops[0].place, lat: itineraryStops[0].lat!, lng: itineraryStops[0].lng! });
                  setShowNavModal(true);
                } else {
                  setToast('Pin a stop or choose a waypoint to navigate');
                  setTimeout(() => setToast(''), 2500);
                }
              }}
              style={{
                flex: 1,
                padding: '12px 14px',
                background: 'var(--pz-accent)',
                color: 'var(--pz-on-accent)',
                border: 'none',
                borderRadius: 12,
                fontWeight: 900,
                fontSize: 14,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              <span>Open in Navigation App (Google / Apple / Waze)</span>
            </button>
          </div>

          {routeOptions.length > 1 && (
            <div style={{ marginBottom: 12 }}>
              <RouteOptionsBar options={routeCards} selectedId={routeChoice} onSelect={chooseRoute} />
            </div>
          )}

          {/* Route summary bar */}
          {navSteps.length > 0 && (() => {
            const totalDist = navSteps.reduce((a, s) => a + s.distance, 0);
            const totalSecs = navSteps.reduce((a, s) => a + s.duration, 0);
            const hrs = Math.floor(totalSecs / 3600);
            const mins = Math.round((totalSecs % 3600) / 60);
            return (
              <div style={{ background: 'var(--pz-surface)', padding: '14px 18px', border: '1.5px solid var(--pz-line)', borderRadius: 16, display: 'flex', gap: 24, marginBottom: 14 }}>
                <div>
                  <p style={{ color: 'var(--text-primary)', fontWeight: 800, fontSize: 16, margin: 0 }}>{fmtDist(totalDist)}</p>
                  <p style={{ color: 'var(--pz-muted)', fontSize: 11, margin: 0 }}>total distance</p>
                </div>
                <div>
                  <p style={{ color: 'var(--text-primary)', fontWeight: 800, fontSize: 16, margin: 0 }}>{hrs > 0 ? `${hrs}h ${mins}m` : `${mins} min`}</p>
                  <p style={{ color: 'var(--pz-muted)', fontSize: 11, margin: 0 }}>est. riding time</p>
                </div>
                <div>
                  <p style={{ color: 'var(--text-primary)', fontWeight: 800, fontSize: 16, margin: 0 }}>{navSteps.length}</p>
                  <p style={{ color: 'var(--pz-muted)', fontSize: 11, margin: 0 }}>turns</p>
                </div>
              </div>
            );
          })()}
          {navSteps.length === 0 && (
            <div style={{ textAlign: 'center', padding: '40px 16px' }}>
              <p style={{ fontSize: 32 }}><Icon name="map" /></p>
              <p style={{ color: 'var(--pz-muted)', fontSize: 14 }}>Fetching route directions…</p>
            </div>
          )}
          {navSteps.map((step, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '12px 16px', borderBottom: '1px solid var(--pz-line)', background: i === 0 ? 'var(--pz-warn-bg)' : 'transparent' }}>
              <div style={{ width: 36, height: 36, background: 'var(--pz-surface)', border: '1.5px solid var(--pz-line)', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, flexShrink: 0 }}>
                {stepIcon(step.instruction)}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ color: 'var(--text-primary)', fontSize: 14, fontWeight: i === 0 ? 800 : 500, margin: 0 }}>{step.instruction}</p>
                <p style={{ color: 'var(--pz-muted)', fontSize: 12, margin: '3px 0 0' }}>{fmtDist(step.distance)}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Feature D: Me / Ride Settings Tab ("Lives on Me") */}
      {tab === 'me' && (
        <MeRideSettingsTab
          userName={userName}
          userEmail={user?.email}
          batterySaver={batterySaver}
          onToggleBatterySaver={handleToggleBatterySaver}
          wakeLockActive={wakeLockActive}
          onToggleWakeLock={() => setWakeLockActive((w) => !w)}
          onLockScreen={handleToggleScreenLock}
          onReturnToRide={() => setTab('map')}
          onEndRide={handleEndRide}
          isCaptain={isLead}
        />
      )}

      {/* Bottom tab bar — Prototype Design System Tab Navigation */}
      <div className="pz-tabs" role="tablist" style={{
        order: 10,
        zIndex: 900,
        position: 'relative',
        flexShrink: 0,
      }}>
        {/* Tab 1: RIDE */}
        <button
          type="button"
          role="tab"
          aria-current={tab === 'map' ? 'page' : undefined}
          onClick={() => setTab('map')}
        >
          <span style={{ fontSize: 16 }}><Icon name="bike" /></span>
          <span>RIDE</span>
        </button>

        {/* Tab 2: PLAN */}
        <button
          type="button"
          role="tab"
          aria-current={tab === 'plan' ? 'page' : undefined}
          onClick={() => setTab('plan')}
        >
          <span style={{ fontSize: 16 }}><Icon name="list" /></span>
          <span>PLAN</span>
        </button>

        {/* Tab 3: DISCOVER */}
        <button
          type="button"
          role="tab"
          aria-current={tab === 'discover' ? 'page' : undefined}
          onClick={() => setTab('discover')}
        >
          <span style={{ fontSize: 16 }}><Icon name="compass" /></span>
          <span>DISCOVER</span>
        </button>

        {/* Tab 4: CHAT */}
        <button
          type="button"
          role="tab"
          aria-current={tab === 'chat' ? 'page' : undefined}
          onClick={() => setTab('chat')}
        >
          <span style={{ fontSize: 16 }}><Icon name="chat" /></span>
          <span>CHAT</span>
          {newMsgCount > 0 && tab !== 'chat' && (
            <span className="pz-tab-badge">{newMsgCount > 9 ? '9+' : newMsgCount}</span>
          )}
        </button>

        {/* Tab 5: ME */}
        <button
          type="button"
          role="tab"
          aria-current={tab === 'me' ? 'page' : undefined}
          onClick={() => setTab('me')}
        >
          <span style={{ fontSize: 16 }}><Icon name="user" /></span>
          <span>ME</span>
        </button>
      </div>

      {/* One-Tap Rider Status Drawer (Fallback Detailed) */}
      <QuickStatusDrawer
        isOpen={showStatusDrawer}
        onClose={() => setShowStatusDrawer(false)}
        currentStatus={myStatus}
        onSelectStatus={pickStatus}
      />

      {/* Large-target Presets Sheet ("Tell group", Mockup Screen 3) */}
      <PresetsTellGroupSheet
        isOpen={showTellGroupSheet}
        onClose={() => setShowTellGroupSheet(false)}
        onSelectStatus={(val) => pickStatus(val)}
        isCaptain={isLead}
        onSendAnnouncement={(label) => {
          handleSendAnnouncement({
            title: label,
            message: `Lead announced: ${label}`,
            urgency: 'high',
            icon: 'warning',
          });
        }}
      />

      {/* Next Stop Detail Bottom Sheet (Mockup Screen 2) */}
      <StopDetailSheet
        isOpen={showStopDetailSheet}
        onClose={() => setShowStopDetailSheet(false)}
        pinnedStop={pinnedStop}
        riders={ridersForStopDetail}
        myDistanceKm={pinnedStop && myLat && myLng ? haversineKm(myLat, myLng, pinnedStop.lat, pinnedStop.lng) : null}
        mySpeedKmh={mySpeedKmh}
        myFreshness={myFreshness}
        isMeArrived={user?.id ? (ridersArrival[user.id]?.status === 'arrived') : false}
        onToggleMyArrival={handleToggleMyArrival}
        onOpenNavigation={(target) => {
          setNavTarget(target);
          setShowNavModal(true);
        }}
        onChangeStop={isLead ? () => {
          setShowStopDetailSheet(false);
          setShowPinModal(true);
        } : undefined}
        onClearPin={isLead ? () => {
          setShowStopDetailSheet(false);
          handleClearPin();
        } : undefined}
      />

      {/* Route-Cached Verified Amenities ("Nearby help", Mockup Screen 5) */}
      <NearbyHelpSheet
        isOpen={showNearbyHelp}
        onClose={() => setShowNearbyHelp(false)}
        currentGps={myLat && myLng ? { lat: myLat, lng: myLng } : null}
        userName={userName}
        onNavigate={(target) => {
          setNavTarget(target);
          setShowNavModal(true);
        }}
        onPinAsStop={(item) => {
          handlePinStop({
            id: `nearby_${Date.now()}`,
            name: item.name,
            lat: item.lat,
            lng: item.lng,
            type: item.type,
          });
        }}
      />

      {/* Target Pin Stop Modal */}
      <PinStopModal
        isOpen={showPinModal}
        onClose={() => setShowPinModal(false)}
        plannedStops={session?.itinerary ?? []}
        currentGps={myLat && myLng ? { lat: myLat, lng: myLng } : null}
        onPinStop={handlePinStop}
      />

      {/* Captain Broadcast Announcement Modal */}
      <CaptainAnnouncementModal
        isOpen={showAnnouncementModal}
        onClose={() => setShowAnnouncementModal(false)}
        onSendAnnouncement={handleSendAnnouncement}
      />

      {/* External Navigation Launcher Modal (Google Maps / Apple Maps / Waze) */}
      <NavigationAppModal
        isOpen={showNavModal}
        onClose={() => setShowNavModal(false)}
        target={navTarget}
      />

      {/* Feature H2: Share Location in Chat Modal */}
      <ShareLocationModal
        isOpen={showShareLocationModal}
        onClose={() => setShowShareLocationModal(false)}
        currentGps={myLat && myLng ? { lat: myLat, lng: myLng } : null}
        onShareLocation={handleShareLocation}
      />

      {/* Feature 1A: Propose Itinerary Edit Modal */}
      <ProposeEditModal
        isOpen={showProposeModal}
        onClose={() => setShowProposeModal(false)}
        onSubmitProposal={handleCreateProposal}
      />

      {/* Feature 1B: Publish Itinerary Publicly Modal */}
      {session?.trips && (
        <PublishItineraryModal
          isOpen={showPublishModal}
          onClose={() => setShowPublishModal(false)}
          trip={{
            id: session.trips.id,
            title: session.trips.title,
            from_place: session.trips.from_place,
            to_place: session.trips.to_place,
            days: session.trips.days || 1,
            bike_type: session.trips.bike_type || 'motorcycle',
            preferences: session.trips.preferences || '',
          }}
          stops={allPlanStops}
          user={user}
          onPublishedSuccess={(published) => {
            setToast(`Published "${published.title}" publicly in Discover!`);
            setTimeout(() => setToast(''), 3500);
          }}
          onUnpublishedSuccess={() => {
            setToast('Itinerary unpublished from Discover');
            setTimeout(() => setToast(''), 3000);
          }}
        />
      )}

      {/* Feature 2: Share Trip Milestones Modal */}
      {milestoneSummary && (
        <ShareMilestoneModal
          isOpen={showMilestoneModal}
          onClose={() => setShowMilestoneModal(false)}
          summary={milestoneSummary}
          routePoints={activeRoute.length > 1 ? activeRoute : undefined}
          routeKm={totalRouteDist > 0 ? totalRouteDist / 1000 : undefined}
          onOpenPublishFlow={() => setShowPublishModal(true)}
          onNavigateToDiscover={() => setTab('discover')}
        />
      )}

      {/* In-App End Ride Confirmation Dialog Box */}
      {showEndRideConfirm && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="end-ride-dialog-title"
          aria-describedby="end-ride-dialog-desc"
          onClick={() => { if (!endingRide) setShowEndRideConfirm(false); }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99995,
            backgroundColor: 'rgba(5, 8, 16, 0.72)',
            backdropFilter: 'blur(6px)',
            WebkitBackdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 340,
              backgroundColor: 'var(--pz-surface, #161920)',
              border: '1.5px solid var(--pz-line, rgba(255,255,255,0.14))',
              borderRadius: 18,
              padding: 20,
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.7)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 12,
                  backgroundColor: 'rgba(239, 68, 68, 0.16)',
                  border: '1px solid rgba(239, 68, 68, 0.4)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 20,
                  flexShrink: 0,
                }}
              >
                🏁
              </div>
              <div>
                <h3
                  id="end-ride-dialog-title"
                  style={{ margin: 0, fontSize: 16, fontWeight: 900, color: 'var(--pz-ink, #FFFFFF)' }}
                >
                  End the ride for everyone?
                </h3>
                <p
                  id="end-ride-dialog-desc"
                  style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--pz-muted, #9CA3AF)', lineHeight: 1.4 }}
                >
                  This will stop live GPS tracking and close the convoy session for all riders.
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
              <button
                type="button"
                disabled={endingRide}
                onClick={() => setShowEndRideConfirm(false)}
                style={{
                  flex: 1,
                  padding: '11px 14px',
                  borderRadius: 12,
                  border: '1px solid var(--pz-line, rgba(255,255,255,0.16))',
                  backgroundColor: 'var(--pz-bg, #0D1016)',
                  color: 'var(--pz-ink, #FFFFFF)',
                  fontSize: 13.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  touchAction: 'manipulation',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={endingRide}
                onClick={confirmEndRide}
                style={{
                  flex: 1,
                  padding: '11px 14px',
                  borderRadius: 12,
                  border: 'none',
                  backgroundColor: '#EF4444',
                  color: '#FFFFFF',
                  fontSize: 13.5,
                  fontWeight: 800,
                  cursor: 'pointer',
                  opacity: endingRide ? 0.7 : 1,
                  touchAction: 'manipulation',
                }}
              >
                {endingRide ? 'Ending...' : 'End Ride'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Screen Touch Lock Overlay (Pouch / Pocket / Bike Mount Ghost-Touch Blocker) */}
      <ScreenTouchLockOverlay
        isLocked={isScreenLocked}
        onUnlock={() => setIsScreenLocked(false)}
        currentSpeedKmh={mySpeedKmh}
        tripTitle={session?.trips?.title}
        pinnedStopName={pinnedStop?.name}
        distToPinnedStopKm={distToPinnedStop}
      />
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  fullCenter: { height: '100dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'var(--pz-bg)', gap: 8 },
  btnWhite: { marginTop: 16, padding: '10px 24px', background: 'var(--pz-accent)', color: 'var(--pz-on-accent)', border: 'none', borderRadius: 8, fontWeight: 700, fontSize: 14, cursor: 'pointer' },
};


