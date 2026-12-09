import fs from 'fs';
import path from 'path';
import { getDatabase } from '../config/database';
import { getProfile } from './profile.service';

export type AchievementTier = 'bronze' | 'silver' | 'gold' | 'platinum';

export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  icon: string;
  tier: AchievementTier;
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
  totalDistanceKm: number;
  messagesSent: number;
  sosCardComplete: boolean;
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
    featuredIds: string[];
  };
  stats: RiderAchievementStats;
}

export const ACHIEVEMENT_CATALOG: AchievementDefinition[] = [
  {
    id: 'first_gear',
    title: 'First Gear',
    description: 'Join or start your first Payanam ride.',
    icon: '🏍️',
    tier: 'bronze',
    xp: 50,
    target: 1,
    unit: 'ride',
  },
  {
    id: 'safety_first',
    title: 'Safety First',
    description: 'Complete your Rider SOS Card with blood group, bike model, and emergency contact.',
    icon: '🛡️',
    tier: 'bronze',
    xp: 50,
    target: 1,
    unit: 'card',
  },
  {
    id: 'pack_rider',
    title: 'Pack Rider',
    description: 'Ride in a group convoy with at least 2 riders.',
    icon: '🤝',
    tier: 'bronze',
    xp: 75,
    target: 2,
    unit: 'riders',
  },
  {
    id: 'convoy_captain',
    title: 'Convoy Captain',
    description: 'Create a trip or lead a live convoy session.',
    icon: '👑',
    tier: 'silver',
    xp: 100,
    target: 1,
    unit: 'trip',
  },
  {
    id: 'pit_crew',
    title: 'Radio Check',
    description: 'Send 10+ messages or quick updates in convoy rides.',
    icon: '📻',
    tier: 'silver',
    xp: 100,
    target: 10,
    unit: 'msgs',
  },
  {
    id: 'road_warrior',
    title: 'Road Warrior',
    description: 'Complete 5 riding trips with Payanam.',
    icon: '🛣️',
    tier: 'gold',
    xp: 150,
    target: 5,
    unit: 'rides',
  },
  {
    id: 'century_cruiser',
    title: 'Century Cruiser',
    description: 'Cover 100 km of tracked distance across your rides.',
    icon: '💯',
    tier: 'gold',
    xp: 200,
    target: 100,
    unit: 'km',
  },
  {
    id: 'squad_leader',
    title: 'Squad Leader',
    description: 'Lead a convoy trip with 5 or more riders.',
    icon: '🧭',
    tier: 'gold',
    xp: 200,
    target: 5,
    unit: 'riders',
  },
  {
    id: 'iron_saddle',
    title: 'Iron Saddle',
    description: 'Cover 500 km total across all tracked rides.',
    icon: '🏆',
    tier: 'platinum',
    xp: 350,
    target: 500,
    unit: 'km',
  },
  {
    id: 'legend_of_road',
    title: 'Legend of the Road',
    description: 'Unlock at least 6 other Payanam riding achievements.',
    icon: '🌟',
    tier: 'platinum',
    xp: 500,
    target: 6,
    unit: 'badges',
  },
];

const DATA_DIR = path.resolve(process.cwd(), 'data');
const ACHIEVEMENTS_FILE = path.join(DATA_DIR, 'achievements.json');

interface LocalAchievementStore {
  unlocked: Record<string, Record<string, string>>; // userId -> { achievementId: isoDate }
  featured: Record<string, string[]>; // userId -> achievementId[]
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

async function computeRiderStats(userId: string): Promise<RiderAchievementStats> {
  const db = getDatabase();
  const stats: RiderAchievementStats = {
    tripsCreated: 0,
    ridesJoined: 0,
    ridesLed: 0,
    ridesCompleted: 0,
    maxConvoySize: 0,
    totalDistanceKm: 0,
    messagesSent: 0,
    sosCardComplete: false,
  };

  // 1. Trips created
  try {
    const { data: createdTrips } = await db
      .from('trips')
      .select('id, status')
      .eq('user_id', userId);
    if (Array.isArray(createdTrips)) {
      stats.tripsCreated = createdTrips.length;
      stats.ridesCompleted += createdTrips.filter((t) => t.status === 'completed').length;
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
          if (seg < 25) totalKm += seg; // filter GPS jumps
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

  // 6. SOS Profile completeness
  try {
    const profile = await getProfile(userId);
    stats.sosCardComplete = Boolean(
      profile.bloodGroup &&
      profile.emergencyContactName &&
      profile.emergencyContactPhone &&
      profile.bikeModel
    );
  } catch { /* fallback */ }

  return stats;
}

function evaluateProgress(def: AchievementDefinition, stats: RiderAchievementStats, baseUnlockedCount: number): number {
  switch (def.id) {
    case 'first_gear':
      return Math.min(def.target, Math.max(stats.ridesJoined, stats.tripsCreated > 0 ? 1 : 0));
    case 'safety_first':
      return stats.sosCardComplete ? 1 : 0;
    case 'pack_rider':
      return Math.min(def.target, stats.maxConvoySize);
    case 'convoy_captain':
      return Math.min(def.target, Math.max(stats.tripsCreated, stats.ridesLed));
    case 'pit_crew':
      return Math.min(def.target, stats.messagesSent);
    case 'road_warrior':
      return Math.min(def.target, Math.max(stats.ridesCompleted, stats.ridesJoined));
    case 'century_cruiser':
    case 'iron_saddle':
      return Math.min(def.target, Math.floor(stats.totalDistanceKm));
    case 'squad_leader':
      return stats.ridesLed > 0 || stats.tripsCreated > 0 ? Math.min(def.target, stats.maxConvoySize) : 0;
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

  // Merge any persisted rows from Supabase user_achievements if table exists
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

  // First pass: evaluate base achievements (all except legend_of_road)
  const nowIso = new Date().toISOString();
  let baseUnlockedCount = 0;
  const newlyUnlocked: string[] = [];

  for (const def of ACHIEVEMENT_CATALOG) {
    if (def.id === 'legend_of_road') continue;
    const progress = evaluateProgress(def, stats, 0);
    const isUnlocked = Boolean(userUnlockedMap[def.id]) || progress >= def.target;
    if (isUnlocked) {
      baseUnlockedCount++;
      if (!userUnlockedMap[def.id]) {
        userUnlockedMap[def.id] = nowIso;
        newlyUnlocked.push(def.id);
      }
    }
  }

  // Second pass: evaluate meta-achievement + assemble list
  let featuredIds = (store.featured[userId] || []).filter((id) => Boolean(userUnlockedMap[id]));

  const achievements: UserAchievement[] = ACHIEVEMENT_CATALOG.map((def) => {
    const progress = evaluateProgress(def, stats, baseUnlockedCount);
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

  // Auto-pin up to 3 unlocked badges if user hasn't pinned any yet
  if (featuredIds.length === 0) {
    featuredIds = achievements
      .filter((a) => a.unlocked)
      .slice(0, 3)
      .map((a) => a.id);
  }

  achievements.forEach((a) => {
    a.featured = a.unlocked && featuredIds.includes(a.id);
  });

  // Persist locally & best-effort to Supabase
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

  return {
    achievements,
    summary: {
      unlockedCount,
      totalCount,
      totalXp,
      maxXp,
      completionPercent,
      level,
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
      featuredIds.shift(); // Keep max 3 pinned badges (Steam style)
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
