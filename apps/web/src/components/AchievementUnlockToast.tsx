import React, { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../context/AuthContext';
import { profileService, AchievementItem, AchievementTier } from '../services/api';
import { ACHIEVEMENT_CHECK_EVENT, playAchievementChime } from '../utils/achievementSound';

const TIER_COLORS: Record<AchievementTier, { color: string; border: string; bg: string }> = {
  bronze: { color: '#D97706', border: 'rgba(217, 119, 6, 0.7)', bg: 'rgba(217, 119, 6, 0.16)' },
  silver: { color: '#CBD5E1', border: 'rgba(203, 213, 225, 0.7)', bg: 'rgba(203, 213, 225, 0.16)' },
  gold: { color: '#F0C23A', border: 'rgba(240, 194, 58, 0.8)', bg: 'rgba(240, 194, 58, 0.18)' },
  platinum: { color: '#38BDF8', border: 'rgba(56, 189, 248, 0.8)', bg: 'rgba(56, 189, 248, 0.18)' },
};

const STORAGE_PREFIX = 'payanam_seen_achievements_';

function getSeenIds(userId: string): Set<string> | null {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed) : null;
  } catch {
    return null;
  }
}

function saveSeenIds(userId: string, ids: string[]): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(ids));
  } catch {
    /* ignore storage error */
  }
}

export const AchievementNotifier: React.FC = () => {
  const { isAuthenticated, user } = useAuth();
  const [queue, setQueue] = useState<AchievementItem[]>([]);
  const [current, setCurrent] = useState<AchievementItem | null>(null);
  const [visible, setVisible] = useState(false);
  const checkingRef = useRef(false);

  const checkAchievements = useCallback(async () => {
    if (!isAuthenticated || !user?.id || checkingRef.current) return;
    checkingRef.current = true;
    try {
      const res = await profileService.getAchievements();
      const unlocked = res.achievements.filter((a) => a.unlocked);
      const unlockedIds = unlocked.map((a) => a.id);

      const seen = getSeenIds(user.id);
      if (seen === null) {
        // First time checking on this device: seed existing unlocked IDs without spamming
        saveSeenIds(user.id, unlockedIds);
        return;
      }

      const newlyUnlocked = unlocked.filter((a) => !seen.has(a.id));
      if (newlyUnlocked.length > 0) {
        saveSeenIds(user.id, unlockedIds);
        setQueue((prev) => {
          const existingIds = new Set(prev.map((p) => p.id));
          return [...prev, ...newlyUnlocked.filter((n) => !existingIds.has(n.id))];
        });
      }
    } catch {
      /* ignore transient network errors */
    } finally {
      checkingRef.current = false;
    }
  }, [isAuthenticated, user?.id]);

  // Initial seed/check, custom event listener, and gentle background polling
  useEffect(() => {
    if (!isAuthenticated || !user?.id) return;

    const initialTimer = window.setTimeout(() => {
      void checkAchievements();
    }, 1800);

    const onTrigger = () => {
      void checkAchievements();
    };
    window.addEventListener(ACHIEVEMENT_CHECK_EVENT, onTrigger);

    const interval = window.setInterval(() => {
      void checkAchievements();
    }, 60000);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
      window.removeEventListener(ACHIEVEMENT_CHECK_EVENT, onTrigger);
    };
  }, [isAuthenticated, user?.id, checkAchievements]);

  // Drain toast queue one at a time, non-intrusively
  useEffect(() => {
    if (current || queue.length === 0) return;
    const [next, ...rest] = queue;
    setQueue(rest);
    setCurrent(next);
    setVisible(true);
    playAchievementChime();

    const hideTimer = window.setTimeout(() => {
      setVisible(false);
    }, 4200);

    const clearTimer = window.setTimeout(() => {
      setCurrent(null);
    }, 4550);

    return () => {
      window.clearTimeout(hideTimer);
      window.clearTimeout(clearTimer);
    };
  }, [current, queue]);

  if (!current || typeof document === 'undefined') return null;

  const tier = TIER_COLORS[current.tier];

  return createPortal(
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        top: 'calc(14px + env(safe-area-inset-top, 0px))',
        left: '50%',
        transform: `translate(-50%, ${visible ? '0px' : '-20px'})`,
        opacity: visible ? 1 : 0,
        transition: 'transform 0.3s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.3s ease',
        zIndex: 99990,
        pointerEvents: 'none', // Never blocks map taps, buttons, or riding controls!
        width: 'min(92vw, 350px)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '10px 14px',
          borderRadius: 16,
          backgroundColor: 'rgba(10, 13, 19, 0.94)',
          backdropFilter: 'blur(14px)',
          WebkitBackdropFilter: 'blur(14px)',
          border: `1.5px solid ${tier.border}`,
          boxShadow: `0 12px 32px rgba(0, 0, 0, 0.7), 0 0 18px ${tier.bg}`,
        }}
      >
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: 12,
            backgroundColor: tier.bg,
            border: `1.5px solid ${tier.border}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 22,
            flexShrink: 0,
          }}
        >
          {current.icon}
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontSize: 9.5,
              fontWeight: 900,
              letterSpacing: 0.7,
              textTransform: 'uppercase',
              color: tier.color,
            }}
          >
            🎉 Congratulations! Achievement Unlocked
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
              marginTop: 2,
            }}
          >
            <span style={{ fontSize: 13.5, fontWeight: 900, color: '#FFFFFF' }}>
              {current.title}
            </span>
            <span
              style={{
                fontSize: 10,
                fontWeight: 800,
                color: tier.color,
                backgroundColor: tier.bg,
                padding: '1px 6px',
                borderRadius: 6,
                flexShrink: 0,
              }}
            >
              +{current.xp} XP
            </span>
          </div>
          <div
            style={{
              fontSize: 11,
              color: '#9CA3AF',
              marginTop: 2,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {current.description}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default AchievementNotifier;
