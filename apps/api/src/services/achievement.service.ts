import fs from 'fs';
import path from 'path';
import { getDatabase } from '../config/database';
import { getProfile } from './profile.service';

export type AchievementTier = 'bronze' | 'silver' | 'gold' | 'platinum';
export type AchievementCategory =
  | 'rides'
  | 'distance'
  | 'captain'
  | 'convoy'
  | 'comms'
  | 'safety'
  | 'mastery';

export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  icon: string;
  tier: AchievementTier;
  category: AchievementCategory;
  xp: number;
  target: number;
  unit: string;
}

export interface UserAchievement extends AchievementDefinition {
  progress: number;
  unlocked: boolean;
  unlockedAt: string | null;
  featured: boolean;
}

export interface RiderAchievementStats {
  tripsCreated: number;
  ridesJoined: number;
  ridesLed: number;
  ridesCompleted: number;
  maxConvoySize: number;
  maxTripDays: number;
  totalDistanceKm: number;
  messagesSent: number;
  sosCardComplete: boolean;
  hasBloodGroup: boolean;
  hasEmergencyContact: boolean;
  hasBikeModel: boolean;
  hasBikeReg: boolean;
  hasLicense: boolean;
  hasCity: boolean;
  hasBio: boolean;
  fullPassportCount: number;
}

export interface AchievementsResponse {
  achievements: UserAchievement[];
  summary: {
    unlockedCount: number;
    totalCount: number;
    totalXp: number;
    maxXp: number;
    completionPercent: number;
    level: number;
    rankTitle: string;
    featuredIds: string[];
  };
  stats: RiderAchievementStats;
}

export const ACHIEVEMENT_CATALOG: AchievementDefinition[] = [
  // =========================================================================
  // 1. RIDES & MILESTONES (10)
  // =========================================================================
  { id: 'first_gear', title: 'First Gear', description: 'Join or start your very first Payanam ride.', icon: '🏍️', tier: 'bronze', category: 'rides', xp: 50, target: 1, unit: 'ride' },
  { id: 'warmup_lap', title: 'Warmup Lap', description: 'Complete or join 2 riding sessions.', icon: '🔄', tier: 'bronze', category: 'rides', xp: 60, target: 2, unit: 'rides' },
  { id: 'weekend_rider', title: 'Weekend Rider', description: 'Complete or join 3 riding sessions.', icon: '🌅', tier: 'bronze', category: 'rides', xp: 75, target: 3, unit: 'rides' },
  { id: 'road_warrior', title: 'Road Warrior', description: 'Complete or join 5 riding trips with Payanam.', icon: '🛣️', tier: 'silver', category: 'rides', xp: 120, target: 5, unit: 'rides' },
  { id: 'veteran_tourer', title: 'Veteran Tourer', description: 'Reach 10 total riding sessions.', icon: '🧭', tier: 'silver', category: 'rides', xp: 160, target: 10, unit: 'rides' },
  { id: 'highway_regular', title: 'Highway Regular', description: 'Reach 15 total riding sessions.', icon: '⚡', tier: 'silver', category: 'rides', xp: 200, target: 15, unit: 'rides' },
  { id: 'seasoned_nomad', title: 'Seasoned Nomad', description: 'Reach 25 total riding sessions.', icon: '🏕️', tier: 'gold', category: 'rides', xp: 300, target: 25, unit: 'rides' },
  { id: 'half_century_rides', title: 'Half-Century Club', description: 'Reach 50 total riding sessions.', icon: '🔥', tier: 'gold', category: 'rides', xp: 450, target: 50, unit: 'rides' },
  { id: 'century_tourer', title: 'Century Tourer', description: 'Reach 75 total riding sessions.', icon: '💎', tier: 'platinum', category: 'rides', xp: 650, target: 75, unit: 'rides' },
  { id: 'immortal_rider', title: 'Immortal Rider', description: 'Reach 100 total riding sessions.', icon: '👑', tier: 'platinum', category: 'rides', xp: 1000, target: 100, unit: 'rides' },

  // =========================================================================
  // 2. DISTANCE & ENDURANCE (10)
  // =========================================================================
  { id: 'shakedown_run', title: 'Shakedown Run', description: 'Track 10 km of riding distance.', icon: '📍', tier: 'bronze', category: 'distance', xp: 50, target: 10, unit: 'km' },
  { id: 'city_hopper', title: 'City Hopper', description: 'Track 25 km of riding distance.', icon: '🏙️', tier: 'bronze', category: 'distance', xp: 75, target: 25, unit: 'km' },
  { id: 'half_century_km', title: 'Half-Century', description: 'Cover 50 km across tracked rides.', icon: '💨', tier: 'bronze', category: 'distance', xp: 100, target: 50, unit: 'km' },
  { id: 'century_cruiser', title: 'Century Cruiser', description: 'Cover 100 km of tracked distance.', icon: '💯', tier: 'silver', category: 'distance', xp: 150, target: 100, unit: 'km' },
  { id: 'quarter_thousand', title: 'Quarter-Thousand', description: 'Cover 250 km across your rides.', icon: '🌄', tier: 'silver', category: 'distance', xp: 220, target: 250, unit: 'km' },
  { id: 'iron_saddle', title: 'Iron Saddle', description: 'Cover 500 km total across tracked rides.', icon: '🏆', tier: 'gold', category: 'distance', xp: 350, target: 500, unit: 'km' },
  { id: 'cross_state', title: 'Cross-State', description: 'Cover 1,000 km total across tracked rides.', icon: '🗺️', tier: 'gold', category: 'distance', xp: 500, target: 1000, unit: 'km' },
  { id: 'grand_tourer', title: 'Grand Tourer', description: 'Cover 2,500 km total across tracked rides.', icon: '🦅', tier: 'platinum', category: 'distance', xp: 750, target: 2500, unit: 'km' },
  { id: 'continental', title: 'Continental', description: 'Cover 5,000 km total across tracked rides.', icon: '🌍', tier: 'platinum', category: 'distance', xp: 1000, target: 5000, unit: 'km' },
  { id: 'around_earth', title: 'Horizon Chaser', description: 'Cover 10,000 km total across tracked rides.', icon: '🚀', tier: 'platinum', category: 'distance', xp: 1500, target: 10000, unit: 'km' },

  // =========================================================================
  // 3. CAPTAIN & TRIP PLANNING (10)
  // =========================================================================
  { id: 'route_rookie', title: 'Route Rookie', description: 'Create your first trip itinerary.', icon: '📝', tier: 'bronze', category: 'captain', xp: 50, target: 1, unit: 'trip' },
  { id: 'trip_architect', title: 'Trip Architect', description: 'Create 3 trips for your riding group.', icon: '📐', tier: 'bronze', category: 'captain', xp: 90, target: 3, unit: 'trips' },
  { id: 'road_planner', title: 'Road Planner', description: 'Create 5 trips on Payanam.', icon: '🗂️', tier: 'silver', category: 'captain', xp: 140, target: 5, unit: 'trips' },
  { id: 'expedition_lead', title: 'Expedition Lead', description: 'Create 10 trips on Payanam.', icon: '🧭', tier: 'gold', category: 'captain', xp: 240, target: 10, unit: 'trips' },
  { id: 'atlas_master', title: 'Atlas Master', description: 'Create 20 trips on Payanam.', icon: '🌐', tier: 'platinum', category: 'captain', xp: 400, target: 20, unit: 'trips' },
  { id: 'convoy_captain', title: 'Convoy Captain', description: 'Lead your first live convoy session.', icon: '👑', tier: 'silver', category: 'captain', xp: 100, target: 1, unit: 'led' },
  { id: 'pack_marshal', title: 'Pack Marshal', description: 'Lead 3 live convoy sessions.', icon: '🚩', tier: 'silver', category: 'captain', xp: 160, target: 3, unit: 'led' },
  { id: 'fleet_commander', title: 'Fleet Commander', description: 'Lead 5 live convoy sessions.', icon: '🎖️', tier: 'gold', category: 'captain', xp: 250, target: 5, unit: 'led' },
  { id: 'grand_marshal', title: 'Grand Marshal', description: 'Lead 10 live convoy sessions.', icon: '⚔️', tier: 'gold', category: 'captain', xp: 380, target: 10, unit: 'led' },
  { id: 'legendary_captain', title: 'Legendary Captain', description: 'Lead 25 live convoy sessions.', icon: '🦁', tier: 'platinum', category: 'captain', xp: 700, target: 25, unit: 'led' },

  // =========================================================================
  // 4. CONVOY & SOCIAL PACK (10)
  // =========================================================================
  { id: 'pack_rider', title: 'Pack Rider', description: 'Join a convoy with at least 2 riders.', icon: '🤝', tier: 'bronze', category: 'convoy', xp: 60, target: 2, unit: 'riders' },
  { id: 'trio_cruise', title: 'Trio Cruise', description: 'Ride in a convoy of 3+ riders.', icon: '🔱', tier: 'bronze', category: 'convoy', xp: 80, target: 3, unit: 'riders' },
  { id: 'squad_leader', title: 'Fab Five', description: 'Ride in a convoy with 5 or more riders.', icon: '🖐️', tier: 'silver', category: 'convoy', xp: 150, target: 5, unit: 'riders' },
  { id: 'peloton', title: 'Rolling Peloton', description: 'Ride in a convoy of 8+ riders.', icon: '🐝', tier: 'gold', category: 'convoy', xp: 240, target: 8, unit: 'riders' },
  { id: 'thunder_pack', title: 'Thunder Pack', description: 'Ride in a convoy of 12+ riders.', icon: '🌩️', tier: 'gold', category: 'convoy', xp: 350, target: 12, unit: 'riders' },
  { id: 'mega_convoy', title: 'Mega Convoy', description: 'Ride in a massive convoy of 20+ riders.', icon: '🌪️', tier: 'platinum', category: 'convoy', xp: 600, target: 20, unit: 'riders' },
  { id: 'multi_day_nomad', title: 'Overnighter', description: 'Plan or join a 2+ day multi-day trip.', icon: '🌙', tier: 'bronze', category: 'convoy', xp: 80, target: 2, unit: 'days' },
  { id: 'long_haul_planner', title: 'Long Haul', description: 'Plan or join a 5+ day expedition.', icon: '⛰️', tier: 'gold', category: 'convoy', xp: 220, target: 5, unit: 'days' },
  { id: 'crew_member', title: 'Crew Regular', description: 'Join 3 different trip rooms.', icon: '🎫', tier: 'silver', category: 'convoy', xp: 110, target: 3, unit: 'rooms' },
  { id: 'social_butterfly', title: 'Brotherhood', description: 'Join 10 different trip rooms.', icon: '🫂', tier: 'gold', category: 'convoy', xp: 280, target: 10, unit: 'rooms' },

  // =========================================================================
  // 5. COMMS & TEAM SPIRIT (10)
  // =========================================================================
  { id: 'first_callout', title: 'First Callout', description: 'Send your first message in a ride.', icon: '💬', tier: 'bronze', category: 'comms', xp: 40, target: 1, unit: 'msg' },
  { id: 'check_in', title: 'Check-In', description: 'Send 5 messages or quick updates in rides.', icon: '📲', tier: 'bronze', category: 'comms', xp: 65, target: 5, unit: 'msgs' },
  { id: 'pit_crew', title: 'Radio Check', description: 'Send 10 messages or updates in convoy rides.', icon: '📻', tier: 'silver', category: 'comms', xp: 100, target: 10, unit: 'msgs' },
  { id: 'chatterbox', title: 'Squad Comms', description: 'Send 25 messages during rides.', icon: '🎙️', tier: 'silver', category: 'comms', xp: 140, target: 25, unit: 'msgs' },
  { id: 'convoy_broadcaster', title: 'Broadcaster', description: 'Send 50 messages during rides.', icon: '📡', tier: 'silver', category: 'comms', xp: 190, target: 50, unit: 'msgs' },
  { id: 'signal_tower', title: 'Signal Tower', description: 'Send 100 messages across rides.', icon: '🗼', tier: 'gold', category: 'comms', xp: 280, target: 100, unit: 'msgs' },
  { id: 'voice_of_pack', title: 'Voice of the Pack', description: 'Send 250 messages across rides.', icon: '📣', tier: 'gold', category: 'comms', xp: 420, target: 250, unit: 'msgs' },
  { id: 'town_crier', title: 'Highway DJ', description: 'Send 500 messages across rides.', icon: '🎧', tier: 'platinum', category: 'comms', xp: 650, target: 500, unit: 'msgs' },
  { id: 'finished_ride', title: 'Checkered Flag', description: 'Finish your first completed ride session.', icon: '🏁', tier: 'bronze', category: 'comms', xp: 75, target: 1, unit: 'finish' },
  { id: 'five_finishes', title: 'Season Finisher', description: 'Complete 5 full ride sessions.', icon: '🥇', tier: 'gold', category: 'comms', xp: 220, target: 5, unit: 'finishes' },

  // =========================================================================
  // 6. SAFETY & PREPAREDNESS (10)
  // =========================================================================
  { id: 'blood_type_ready', title: 'Blood Type Ready', description: 'Add your blood group to your Rider Profile.', icon: '🩸', tier: 'bronze', category: 'safety', xp: 40, target: 1, unit: 'field' },
  { id: 'ice_contact', title: 'ICE Contact', description: 'Save an emergency contact name & phone.', icon: '📞', tier: 'bronze', category: 'safety', xp: 50, target: 1, unit: 'contact' },
  { id: 'garage_entry', title: 'Garage Entry', description: 'Add your motorcycle model to your profile.', icon: '🔧', tier: 'bronze', category: 'safety', xp: 40, target: 1, unit: 'bike' },
  { id: 'plate_registered', title: 'Plate Registered', description: 'Add your bike registration number.', icon: '🪪', tier: 'bronze', category: 'safety', xp: 40, target: 1, unit: 'plate' },
  { id: 'licensed_rider', title: 'Street Legal', description: 'Add your driving license number to SOS passport.', icon: '📜', tier: 'silver', category: 'safety', xp: 75, target: 1, unit: 'license' },
  { id: 'safety_first', title: 'Safety First', description: 'Complete core SOS Card (blood, bike & ICE).', icon: '🛡️', tier: 'silver', category: 'safety', xp: 100, target: 1, unit: 'card' },
  { id: 'city_roots', title: 'Home Turf', description: 'Set your home city in your Rider Profile.', icon: '🏡', tier: 'bronze', category: 'safety', xp: 40, target: 1, unit: 'city' },
  { id: 'rider_bio', title: 'Rider Story', description: 'Write a rider bio in your profile.', icon: '✍️', tier: 'bronze', category: 'safety', xp: 40, target: 1, unit: 'bio' },
  { id: 'full_passport', title: 'Full Passport', description: 'Fill all 7 profile & SOS passport fields.', icon: '📘', tier: 'gold', category: 'safety', xp: 200, target: 7, unit: 'fields' },
  { id: 'guardian_angel', title: 'Guardian Angel', description: 'Complete SOS card and join 3+ rides.', icon: '🪽', tier: 'gold', category: 'safety', xp: 220, target: 1, unit: 'combo' },

  // =========================================================================
  // 7. MASTERY & META-BADGES (10)
  // =========================================================================
  { id: 'collector_1', title: 'Badge Rookie', description: 'Unlock any 5 Payanam achievements.', icon: '🥉', tier: 'bronze', category: 'mastery', xp: 100, target: 5, unit: 'badges' },
  { id: 'collector_2', title: 'Trophy Hunter', description: 'Unlock any 10 Payanam achievements.', icon: '🥈', tier: 'silver', category: 'mastery', xp: 175, target: 10, unit: 'badges' },
  { id: 'collector_3', title: 'Medal Collector', description: 'Unlock any 20 Payanam achievements.', icon: '🏅', tier: 'silver', category: 'mastery', xp: 280, target: 20, unit: 'badges' },
  { id: 'halfway_legend', title: 'Halfway Legend', description: 'Unlock 35 Payanam achievements (50%).', icon: '🌟', tier: 'gold', category: 'mastery', xp: 450, target: 35, unit: 'badges' },
  { id: 'grand_collector', title: 'Grand Collector', description: 'Unlock 50 Payanam achievements.', icon: '💠', tier: 'platinum', category: 'mastery', xp: 700, target: 50, unit: 'badges' },
  { id: 'completionist', title: 'Completionist', description: 'Unlock 65 Payanam achievements.', icon: '🔱', tier: 'platinum', category: 'mastery', xp: 1000, target: 65, unit: 'badges' },
  { id: 'speed_distance_combo', title: 'Touring Ace', description: 'Complete 5 rides and cover 100+ km.', icon: '🏁', tier: 'gold', category: 'mastery', xp: 250, target: 1, unit: 'combo' },
  { id: 'captain_crew_combo', title: 'Pack General', description: 'Lead a trip with 5+ riders in the convoy.', icon: '🎖️', tier: 'gold', category: 'mastery', xp: 260, target: 1, unit: 'combo' },
  { id: 'prepared_captain', title: 'Model Captain', description: 'Complete SOS card and lead at least 1 convoy.', icon: '⭐', tier: 'silver', category: 'mastery', xp: 180, target: 1, unit: 'combo' },
  { id: 'legend_of_road', title: 'Payanam Immortal', description: 'Unlock all 69 other Payanam achievements!', icon: '👑', tier: 'platinum', category: 'mastery', xp: 2000, target: 69, unit: 'badges' },
];

const DATA_DIR = path.resolve(process.cwd(), 'data');
const ACHIEVEMENTS_FILE = path.join(DATA_DIR, 'achievements.json');

interface LocalAchievementStore {
  unlocked: Record<string, Record<string, string>>;
  featured: Record<string, string[]>;
}

function readLocalStore(): LocalAchievementStore {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(ACHIEVEMENTS_FILE)) {
      const raw = fs.readFileSync(ACHIEVEMENTS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      return {
        unlocked: parsed?.unlocked || {},
        featured: parsed?.featured || {},
      };
    }
  } catch (err) {
    console.warn('[achievement.service] readLocalStore failed:', err);
  }
  return { unlocked: {}, featured: {} };
}

function writeLocalStore(store: LocalAchievementStore): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(ACHIEVEMENTS_FILE, JSON.stringify(store, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[achievement.service] writeLocalStore failed:', err);
  }
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getRankTitle(level: number): string {
  if (level >= 40) return 'Payanam Immortal';
  if (level >= 28) return 'Touring Legend';
  if (level >= 18) return 'Convoy Captain';
  if (level >= 11) return 'Highway Knight';
  if (level >= 6) return 'Pack Regular';
  if (level >= 3) return 'Road Explorer';
  return 'Rookie Rider';
}

async function computeRiderStats(userId: string): Promise<RiderAchievementStats> {
  const db = getDatabase();
  const stats: RiderAchievementStats = {
    tripsCreated: 0,
    ridesJoined: 0,
    ridesLed: 0,
    ridesCompleted: 0,
    maxConvoySize: 0,
    maxTripDays: 1,
    totalDistanceKm: 0,
    messagesSent: 0,
    sosCardComplete: false,
    hasBloodGroup: false,
    hasEmergencyContact: false,
    hasBikeModel: false,
    hasBikeReg: false,
    hasLicense: false,
    hasCity: false,
    hasBio: false,
    fullPassportCount: 0,
  };

  // 1. Trips created
  try {
    const { data: createdTrips } = await db
      .from('trips')
      .select('id, status, days')
      .eq('user_id', userId);
    if (Array.isArray(createdTrips)) {
      stats.tripsCreated = createdTrips.length;
      stats.ridesCompleted += createdTrips.filter((t) => t.status === 'completed').length;
      createdTrips.forEach((t) => {
        if (typeof t.days === 'number' && t.days > stats.maxTripDays) {
          stats.maxTripDays = t.days;
        }
      });
    }
  } catch { /* fallback */ }

  // 2. Room memberships & convoy sizes
  try {
    const { data: memberships } = await db
      .from('room_members')
      .select('room_id, status')
      .eq('user_id', userId);

    if (Array.isArray(memberships) && memberships.length > 0) {
      const approved = memberships.filter((m) => !m.status || m.status === 'approved');
      stats.ridesJoined = Math.max(stats.ridesJoined, approved.length);

      const roomIds = approved.map((m) => m.room_id).filter(Boolean);
      if (roomIds.length > 0) {
        const { data: allMembers } = await db
          .from('room_members')
          .select('room_id')
          .in('room_id', roomIds);

        if (Array.isArray(allMembers)) {
          const counts = new Map<string, number>();
          allMembers.forEach((m) => {
            counts.set(m.room_id, (counts.get(m.room_id) || 0) + 1);
          });
          counts.forEach((c) => {
            if (c > stats.maxConvoySize) stats.maxConvoySize = c;
          });
        }
      }
    }
  } catch { /* fallback */ }

  // 3. Ride sessions led / participated in
  try {
    const { data: ledSessions } = await db
      .from('ride_sessions')
      .select('id, status')
      .eq('started_by', userId);

    if (Array.isArray(ledSessions)) {
      stats.ridesLed = ledSessions.length;
      stats.ridesJoined = Math.max(stats.ridesJoined, ledSessions.length);
      const endedLed = ledSessions.filter((s) => s.status === 'ended').length;
      stats.ridesCompleted = Math.max(stats.ridesCompleted, endedLed);
    }

    const { data: locRows } = await db
      .from('rider_locations')
      .select('session_id')
      .eq('user_id', userId);

    if (Array.isArray(locRows) && locRows.length > 0) {
      const sessionIds = new Set(locRows.map((l) => l.session_id).filter(Boolean));
      stats.ridesJoined = Math.max(stats.ridesJoined, sessionIds.size);
    }
  } catch { /* fallback */ }

  // 4. Tracked distance from rider_position_history
  try {
    const { data: history } = await db
      .from('rider_position_history')
      .select('session_id, lat, lng, recorded_at')
      .eq('user_id', userId)
      .order('recorded_at', { ascending: true })
      .limit(2000);

    if (Array.isArray(history) && history.length > 1) {
      let totalKm = 0;
      for (let i = 1; i < history.length; i++) {
        const prev = history[i - 1];
        const curr = history[i];
        if (prev.session_id === curr.session_id && prev.lat && prev.lng && curr.lat && curr.lng) {
          const seg = haversineKm(Number(prev.lat), Number(prev.lng), Number(curr.lat), Number(curr.lng));
          if (seg < 25) totalKm += seg;
        }
      }
      stats.totalDistanceKm = Math.round(totalKm * 10) / 10;
    }
  } catch { /* fallback */ }

  // 5. Convoy messages sent
  try {
    const { count } = await db
      .from('ride_messages')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId);
    if (typeof count === 'number') {
      stats.messagesSent = count;
    }
  } catch { /* fallback */ }

  // 6. Granular SOS & Rider Profile completeness
  try {
    const profile = await getProfile(userId);
    stats.hasBloodGroup = Boolean(profile.bloodGroup?.trim());
    stats.hasEmergencyContact = Boolean(profile.emergencyContactName?.trim() && profile.emergencyContactPhone?.trim());
    stats.hasBikeModel = Boolean(profile.bikeModel?.trim());
    stats.hasBikeReg = Boolean(profile.bikeRegNo?.trim());
    stats.hasLicense = Boolean(profile.drivingLicenseNo?.trim());
    stats.hasCity = Boolean(profile.city?.trim());
    stats.hasBio = Boolean(profile.bio?.trim());
    stats.sosCardComplete = stats.hasBloodGroup && stats.hasEmergencyContact && stats.hasBikeModel;
    stats.fullPassportCount = [
      stats.hasBloodGroup,
      stats.hasEmergencyContact,
      stats.hasBikeModel,
      stats.hasBikeReg,
      stats.hasLicense,
      stats.hasCity,
      stats.hasBio,
    ].filter(Boolean).length;
  } catch { /* fallback */ }

  return stats;
}

const META_IDS = new Set([
  'collector_1',
  'collector_2',
  'collector_3',
  'halfway_legend',
  'grand_collector',
  'completionist',
  'legend_of_road',
]);

function evaluateProgress(def: AchievementDefinition, stats: RiderAchievementStats, baseUnlockedCount: number): number {
  const totalRides = Math.max(stats.ridesJoined, stats.ridesCompleted, stats.tripsCreated > 0 ? 1 : 0);
  const totalLed = Math.max(stats.ridesLed, stats.tripsCreated);

  switch (def.id) {
    // Rides
    case 'first_gear':
    case 'warmup_lap':
    case 'weekend_rider':
    case 'road_warrior':
    case 'veteran_tourer':
    case 'highway_regular':
    case 'seasoned_nomad':
    case 'half_century_rides':
    case 'century_tourer':
    case 'immortal_rider':
      return Math.min(def.target, totalRides);

    // Distance
    case 'shakedown_run':
    case 'city_hopper':
    case 'half_century_km':
    case 'century_cruiser':
    case 'quarter_thousand':
    case 'iron_saddle':
    case 'cross_state':
    case 'grand_tourer':
    case 'continental':
    case 'around_earth':
      return Math.min(def.target, Math.floor(stats.totalDistanceKm));

    // Captain & Planning
    case 'route_rookie':
    case 'trip_architect':
    case 'road_planner':
    case 'expedition_lead':
    case 'atlas_master':
      return Math.min(def.target, stats.tripsCreated);
    case 'convoy_captain':
    case 'pack_marshal':
    case 'fleet_commander':
    case 'grand_marshal':
    case 'legendary_captain':
      return Math.min(def.target, totalLed);

    // Convoy & Social
    case 'pack_rider':
    case 'trio_cruise':
    case 'squad_leader':
    case 'peloton':
    case 'thunder_pack':
    case 'mega_convoy':
      return Math.min(def.target, stats.maxConvoySize);
    case 'multi_day_nomad':
    case 'long_haul_planner':
      return Math.min(def.target, stats.maxTripDays);
    case 'crew_member':
    case 'social_butterfly':
      return Math.min(def.target, stats.ridesJoined);

    // Comms & Finishes
    case 'first_callout':
    case 'check_in':
    case 'pit_crew':
    case 'chatterbox':
    case 'convoy_broadcaster':
    case 'signal_tower':
    case 'voice_of_pack':
    case 'town_crier':
      return Math.min(def.target, stats.messagesSent);
    case 'finished_ride':
    case 'five_finishes':
      return Math.min(def.target, stats.ridesCompleted);

    // Safety & Profile
    case 'blood_type_ready':
      return stats.hasBloodGroup ? 1 : 0;
    case 'ice_contact':
      return stats.hasEmergencyContact ? 1 : 0;
    case 'garage_entry':
      return stats.hasBikeModel ? 1 : 0;
    case 'plate_registered':
      return stats.hasBikeReg ? 1 : 0;
    case 'licensed_rider':
      return stats.hasLicense ? 1 : 0;
    case 'safety_first':
      return stats.sosCardComplete ? 1 : 0;
    case 'city_roots':
      return stats.hasCity ? 1 : 0;
    case 'rider_bio':
      return stats.hasBio ? 1 : 0;
    case 'full_passport':
      return Math.min(def.target, stats.fullPassportCount);
    case 'guardian_angel':
      return stats.sosCardComplete && totalRides >= 3 ? 1 : 0;

    // Mastery & Combos
    case 'speed_distance_combo':
      return totalRides >= 5 && stats.totalDistanceKm >= 100 ? 1 : 0;
    case 'captain_crew_combo':
      return totalLed >= 1 && stats.maxConvoySize >= 5 ? 1 : 0;
    case 'prepared_captain':
      return stats.sosCardComplete && totalLed >= 1 ? 1 : 0;
    case 'collector_1':
    case 'collector_2':
    case 'collector_3':
    case 'halfway_legend':
    case 'grand_collector':
    case 'completionist':
    case 'legend_of_road':
      return Math.min(def.target, baseUnlockedCount);

    default:
      return 0;
  }
}

export async function getUserAchievements(userId: string): Promise<AchievementsResponse> {
  const stats = await computeRiderStats(userId);
  const store = readLocalStore();
  const userUnlockedMap: Record<string, string> = { ...(store.unlocked[userId] || {}) };
  const db = getDatabase();

  try {
    const { data: rows, error } = await db
      .from('user_achievements')
      .select('achievement_id, unlocked_at, featured')
      .eq('user_id', userId);
    if (!error && Array.isArray(rows)) {
      const dbFeatured: string[] = [];
      rows.forEach((r) => {
        if (r.achievement_id && r.unlocked_at) {
          userUnlockedMap[r.achievement_id] = r.unlocked_at;
        }
        if (r.featured && r.achievement_id) {
          dbFeatured.push(r.achievement_id);
        }
      });
      if (dbFeatured.length > 0 && !store.featured[userId]) {
        store.featured[userId] = dbFeatured.slice(0, 3);
      }
    }
  } catch { /* table optional */ }

  const nowIso = new Date().toISOString();
  let nonMetaUnlocked = 0;
  const newlyUnlocked: string[] = [];

  for (const def of ACHIEVEMENT_CATALOG) {
    if (META_IDS.has(def.id)) continue;
    const progress = evaluateProgress(def, stats, 0);
    const isUnlocked = Boolean(userUnlockedMap[def.id]) || progress >= def.target;
    if (isUnlocked) {
      nonMetaUnlocked++;
      if (!userUnlockedMap[def.id]) {
        userUnlockedMap[def.id] = nowIso;
        newlyUnlocked.push(def.id);
      }
    }
  }

  let totalUnlockedIncludingCollectors = nonMetaUnlocked;
  for (const def of ACHIEVEMENT_CATALOG) {
    if (!META_IDS.has(def.id) || def.id === 'legend_of_road') continue;
    const progress = evaluateProgress(def, stats, totalUnlockedIncludingCollectors);
    const isUnlocked = Boolean(userUnlockedMap[def.id]) || progress >= def.target;
    if (isUnlocked) {
      totalUnlockedIncludingCollectors++;
      if (!userUnlockedMap[def.id]) {
        userUnlockedMap[def.id] = nowIso;
        newlyUnlocked.push(def.id);
      }
    }
  }

  let featuredIds = (store.featured[userId] || []).filter((id) => Boolean(userUnlockedMap[id]));

  const achievements: UserAchievement[] = ACHIEVEMENT_CATALOG.map((def) => {
    const countRef = def.id === 'legend_of_road' ? totalUnlockedIncludingCollectors : nonMetaUnlocked;
    const progress = evaluateProgress(def, stats, countRef);
    let unlocked = Boolean(userUnlockedMap[def.id]) || progress >= def.target;
    if (def.id === 'legend_of_road' && progress >= def.target && !userUnlockedMap[def.id]) {
      userUnlockedMap[def.id] = nowIso;
      newlyUnlocked.push(def.id);
      unlocked = true;
    }
    return {
      ...def,
      progress: unlocked ? def.target : progress,
      unlocked,
      unlockedAt: unlocked ? (userUnlockedMap[def.id] || nowIso) : null,
      featured: false,
    };
  });

  if (featuredIds.length === 0) {
    featuredIds = achievements
      .filter((a) => a.unlocked)
      .slice(0, 3)
      .map((a) => a.id);
  }

  achievements.forEach((a) => {
    a.featured = a.unlocked && featuredIds.includes(a.id);
  });

  if (newlyUnlocked.length > 0 || !store.featured[userId]) {
    store.unlocked[userId] = userUnlockedMap;
    store.featured[userId] = featuredIds;
    writeLocalStore(store);

    if (newlyUnlocked.length > 0) {
      try {
        await db.from('user_achievements').upsert(
          newlyUnlocked.map((id) => ({
            user_id: userId,
            achievement_id: id,
            unlocked_at: userUnlockedMap[id],
            featured: featuredIds.includes(id),
          })),
          { onConflict: 'user_id,achievement_id' }
        );
      } catch { /* table optional */ }
    }
  }

  const unlockedCount = achievements.filter((a) => a.unlocked).length;
  const totalCount = achievements.length;
  const totalXp = achievements.reduce((sum, a) => sum + (a.unlocked ? a.xp : 0), 0);
  const maxXp = achievements.reduce((sum, a) => sum + a.xp, 0);
  const completionPercent = totalCount > 0 ? Math.round((unlockedCount / totalCount) * 100) : 0;
  const level = Math.max(1, Math.floor(totalXp / 150) + 1);
  const rankTitle = getRankTitle(level);

  return {
    achievements,
    summary: {
      unlockedCount,
      totalCount,
      totalXp,
      maxXp,
      completionPercent,
      level,
      rankTitle,
      featuredIds,
    },
    stats,
  };
}

export async function toggleFeaturedBadge(
  userId: string,
  achievementId: string
): Promise<{ featuredIds: string[] }> {
  const current = await getUserAchievements(userId);
  const target = current.achievements.find((a) => a.id === achievementId);
  if (!target || !target.unlocked) {
    throw new Error('Only unlocked achievements can be pinned as profile badges.');
  }

  const store = readLocalStore();
  let featuredIds = [...(store.featured[userId] || current.summary.featuredIds)];

  if (featuredIds.includes(achievementId)) {
    featuredIds = featuredIds.filter((id) => id !== achievementId);
  } else {
    if (featuredIds.length >= 3) {
      featuredIds.shift();
    }
    featuredIds.push(achievementId);
  }

  store.featured[userId] = featuredIds;
  writeLocalStore(store);

  try {
    const db = getDatabase();
    await db
      .from('user_achievements')
      .update({ featured: false })
      .eq('user_id', userId);
    if (featuredIds.length > 0) {
      await db
        .from('user_achievements')
        .update({ featured: true })
        .eq('user_id', userId)
        .in('achievement_id', featuredIds);
    }
  } catch { /* table optional */ }

  return { featuredIds };
}
