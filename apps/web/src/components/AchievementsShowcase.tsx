import React, { useState } from 'react';
import type {
  AchievementCategory,
  AchievementItem,
  AchievementsResponse,
  AchievementTier,
} from '../services/api';

export interface AchievementsShowcaseProps {
  data: AchievementsResponse | null;
  loading?: boolean;
  variant?: 'strip' | 'shelf' | 'full';
  onToggleFeatured?: (achievementId: string) => void;
  togglingId?: string | null;
  onRetry?: () => void;
}

const CATEGORIES: { key: 'all' | AchievementCategory; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'rides', label: '🏍️ Rides' },
  { key: 'distance', label: '🛣️ Distance' },
  { key: 'captain', label: '👑 Captain' },
  { key: 'convoy', label: '🤝 Convoy' },
  { key: 'comms', label: '📻 Comms' },
  { key: 'safety', label: '🛡️ Safety' },
  { key: 'mastery', label: '🌟 Mastery' },
];

const TIER_STYLES: Record<
  AchievementTier,
  { label: string; color: string; bg: string; border: string; glow: string }
> = {
  bronze: {
    label: 'BRONZE',
    color: '#D97706',
    bg: 'rgba(217, 119, 6, 0.14)',
    border: 'rgba(217, 119, 6, 0.45)',
    glow: '0 0 14px rgba(217, 119, 6, 0.22)',
  },
  silver: {
    label: 'SILVER',
    color: '#CBD5E1',
    bg: 'rgba(203, 213, 225, 0.14)',
    border: 'rgba(203, 213, 225, 0.45)',
    glow: '0 0 14px rgba(203, 213, 225, 0.22)',
  },
  gold: {
    label: 'GOLD',
    color: '#F0C23A',
    bg: 'rgba(240, 194, 58, 0.16)',
    border: 'rgba(240, 194, 58, 0.55)',
    glow: '0 0 16px rgba(240, 194, 58, 0.28)',
  },
  platinum: {
    label: 'PLATINUM',
    color: '#38BDF8',
    bg: 'rgba(56, 189, 248, 0.16)',
    border: 'rgba(56, 189, 248, 0.55)',
    glow: '0 0 18px rgba(56, 189, 248, 0.3)',
  },
};

function formatUnlockDate(iso: string | null): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export const AchievementsShowcase: React.FC<AchievementsShowcaseProps> = ({
  data,
  loading = false,
  variant = 'full',
  onToggleFeatured,
  togglingId = null,
  onRetry,
}) => {
  const [filter, setFilter] = useState<'all' | 'unlocked' | 'locked'>('all');
  const [category, setCategory] = useState<'all' | AchievementCategory>('all');

  if (loading && !data) {
    return (
      <div style={{ padding: '10px 0', fontSize: 12.5, color: 'var(--pz-muted)' }}>
        Loading achievements...
      </div>
    );
  }

  if (!data) {
    if (variant === 'strip') return null;
    return (
      <div
        style={{
          padding: '14px',
          borderRadius: 14,
          backgroundColor: 'var(--pz-bg)',
          border: '1px solid var(--pz-line)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <span style={{ fontSize: 12.5, color: 'var(--pz-muted)' }}>
          Could not load achievements right now. Make sure the API server is running.
        </span>
        {onRetry && (
          <button type="button" className="pz-btn small" onClick={onRetry}>
            Retry
          </button>
        )}
      </div>
    );
  }

  const { achievements, summary } = data;
  const unlockedList = achievements.filter((a) => a.unlocked);
  const featuredBadges = unlockedList.filter((a) => a.featured);
  const stripBadges = (featuredBadges.length > 0 ? featuredBadges : unlockedList).slice(0, 3);

  // Top 3 closest locked achievements ("Almost Unlocked!" addictive hook)
  const almostUnlocked = achievements
    .filter((a) => !a.unlocked)
    .map((a) => ({
      item: a,
      pct: a.target > 0 ? a.progress / a.target : 0,
    }))
    .sort((a, b) => b.pct - a.pct)
    .slice(0, 3)
    .map((x) => x.item);

  // Compact Steam-style Profile Header Badge Strip
  if (variant === 'strip') {
    return (
      <div style={styles.stripWrap}>
        <div style={styles.levelPill}>
          <span style={styles.levelNum}>
            LVL {summary.level} · {summary.rankTitle}
          </span>
          <span style={styles.levelSub}>
            {summary.unlockedCount}/{summary.totalCount}
          </span>
        </div>

        {stripBadges.length > 0 ? (
          <div style={styles.stripBadgesRow}>
            {stripBadges.map((b) => {
              const tier = TIER_STYLES[b.tier];
              return (
                <div
                  key={b.id}
                  title={`${b.title} (${tier.label}) — ${b.description}`}
                  style={{
                    ...styles.stripBadgeChip,
                    backgroundColor: tier.bg,
                    borderColor: tier.border,
                    boxShadow: tier.glow,
                  }}
                >
                  <span style={{ fontSize: 14 }}>{b.icon}</span>
                  <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--pz-ink)' }}>
                    {b.title}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <span style={{ fontSize: 12, color: 'var(--pz-muted)' }}>
            Complete a ride or SOS card to unlock your first badge
          </span>
        )}
      </div>
    );
  }

  // Always-visible Medal Shelf (used on MeTab)
  if (variant === 'shelf') {
    const shelfPreview = [...unlockedList.slice(0, 4), ...almostUnlocked].slice(0, 8);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={styles.levelCircle}>
            <div style={{ fontSize: 8.5, fontWeight: 800, color: 'var(--pz-muted)', letterSpacing: 0.6 }}>
              LVL
            </div>
            <div style={{ fontSize: 19, fontWeight: 900, color: 'var(--pz-accent)', lineHeight: 1.05 }}>
              {summary.level}
            </div>
          </div>

          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 14, fontWeight: 900, color: 'var(--pz-ink)' }}>
                {summary.rankTitle} · {summary.unlockedCount}/{summary.totalCount} Badges
              </span>
              <span style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--pz-accent)' }}>
                {summary.totalXp} XP ({summary.completionPercent}%)
              </span>
            </div>
            <div style={styles.progressTrack}>
              <div style={{ ...styles.progressFill, width: `${summary.completionPercent}%` }} />
            </div>
          </div>
        </div>

        {/* Highlighted Medal Shelf (Earned + Next Up) */}
        <div style={styles.shelfGrid}>
          {shelfPreview.map((ach) => {
            const tier = TIER_STYLES[ach.tier];
            return (
              <div
                key={ach.id}
                title={`${ach.title} (${tier.label}) — ${ach.description}`}
                style={{
                  ...styles.shelfItem,
                  borderColor: ach.unlocked ? tier.border : 'var(--pz-line)',
                  backgroundColor: ach.unlocked ? tier.bg : 'var(--pz-bg)',
                  boxShadow: ach.unlocked ? tier.glow : 'none',
                  opacity: ach.unlocked ? 1 : 0.72,
                }}
              >
                <span style={{ fontSize: 20, filter: ach.unlocked ? 'none' : 'grayscale(100%)' }}>
                  {ach.icon}
                </span>
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 800,
                    color: ach.unlocked ? 'var(--pz-ink)' : 'var(--pz-muted)',
                    textAlign: 'center',
                    lineHeight: 1.2,
                  }}
                >
                  {ach.title}
                </span>
                <span style={{ fontSize: 9, fontWeight: 700, color: ach.unlocked ? tier.color : 'var(--pz-muted)' }}>
                  {ach.unlocked ? '✓ Earned' : `${ach.progress}/${ach.target}`}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // Full Steam-style 70-Achievement Trophy Case
  const filtered = achievements.filter((a) => {
    if (filter === 'unlocked' && !a.unlocked) return false;
    if (filter === 'locked' && a.unlocked) return false;
    if (category !== 'all' && a.category !== category) return false;
    return true;
  });

  return (
    <div style={styles.fullWrap}>
      {/* Steam-style XP, Rank & Completion Banner */}
      <div style={styles.summaryCard}>
        <div style={styles.summaryTop}>
          <div style={styles.levelCircle}>
            <div style={{ fontSize: 9, fontWeight: 800, color: 'var(--pz-muted)', letterSpacing: 0.6 }}>
              LEVEL
            </div>
            <div style={{ fontSize: 20, fontWeight: 900, color: 'var(--pz-accent)', lineHeight: 1.05 }}>
              {summary.level}
            </div>
          </div>

          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 15, fontWeight: 900, color: 'var(--pz-ink)' }}>
                {summary.rankTitle} · {summary.unlockedCount} of {summary.totalCount}
              </span>
              <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--pz-accent)' }}>
                {summary.totalXp.toLocaleString()} / {summary.maxXp.toLocaleString()} XP ({summary.completionPercent}%)
              </span>
            </div>

            <div style={styles.progressTrack}>
              <div
                style={{
                  ...styles.progressFill,
                  width: `${summary.completionPercent}%`,
                }}
              />
            </div>

            <div style={{ fontSize: 11.5, color: 'var(--pz-muted)', marginTop: 6 }}>
              Pin up to 3 unlocked badges to feature them on your rider profile header.
            </div>
          </div>
        </div>
      </div>

      {/* Addictive "Almost Unlocked" Spotlight */}
      {almostUnlocked.length > 0 && (
        <div style={styles.nextUpBox}>
          <div style={{ fontSize: 11, fontWeight: 900, letterSpacing: 0.7, textTransform: 'uppercase', color: 'var(--pz-accent)', marginBottom: 8 }}>
            🔥 Closest to Unlocking Next
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8 }}>
            {almostUnlocked.map((ach) => {
              const pct = ach.target > 0 ? Math.min(99, Math.round((ach.progress / ach.target) * 100)) : 0;
              return (
                <div key={ach.id} style={styles.nextUpItem}>
                  <span style={{ fontSize: 18 }}>{ach.icon}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 800, color: 'var(--pz-ink)' }}>
                      <span>{ach.title}</span>
                      <span style={{ color: 'var(--pz-accent)' }}>{pct}%</span>
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--pz-muted)', marginTop: 2 }}>
                      {ach.progress} / {ach.target} {ach.unit} · +{ach.xp} XP
                    </div>
                    <div style={{ ...styles.miniProgressTrack, marginTop: 4 }}>
                      <div style={{ ...styles.miniProgressFill, width: `${pct}%`, backgroundColor: 'var(--pz-accent)' }} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Status Filter Tabs */}
      <div style={styles.filterRow} role="tablist" aria-label="Filter achievements by status">
        {([
          { key: 'all', label: `All (${achievements.length})` },
          { key: 'unlocked', label: `Unlocked (${unlockedList.length})` },
          { key: 'locked', label: `In Progress (${achievements.length - unlockedList.length})` },
        ] as const).map((tab) => {
          const active = filter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(tab.key)}
              style={{
                ...styles.filterBtn,
                backgroundColor: active ? 'var(--pz-accent)' : 'var(--pz-bg)',
                color: active ? 'var(--pz-on-accent)' : 'var(--pz-muted)',
                borderColor: active ? 'var(--pz-accent)' : 'var(--pz-line)',
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Category Filter Pills */}
      <div style={styles.categoryRow} role="tablist" aria-label="Filter achievements by category">
        {CATEGORIES.map((cat) => {
          const active = category === cat.key;
          return (
            <button
              key={cat.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setCategory(cat.key)}
              style={{
                ...styles.categoryBtn,
                backgroundColor: active ? 'var(--pz-warn-bg)' : 'transparent',
                color: active ? 'var(--pz-accent)' : 'var(--pz-muted)',
                borderColor: active ? 'var(--pz-accent)' : 'var(--pz-line)',
              }}
            >
              {cat.label}
            </button>
          );
        })}
      </div>

      {/* Achievement Cards Grid */}
      <div style={styles.grid}>
        {filtered.map((ach: AchievementItem) => {
          const tier = TIER_STYLES[ach.tier];
          const pct = ach.target > 0 ? Math.min(100, Math.round((ach.progress / ach.target) * 100)) : 0;

          return (
            <div
              key={ach.id}
              style={{
                ...styles.card,
                borderColor: ach.unlocked ? tier.border : 'var(--pz-line)',
                boxShadow: ach.unlocked ? tier.glow : 'none',
                opacity: ach.unlocked ? 1 : 0.82,
              }}
            >
              <div style={styles.cardHeader}>
                <div
                  style={{
                    ...styles.medalBox,
                    backgroundColor: ach.unlocked ? tier.bg : 'var(--pz-bg)',
                    borderColor: ach.unlocked ? tier.border : 'var(--pz-line)',
                    filter: ach.unlocked ? 'none' : 'grayscale(100%)',
                  }}
                >
                  <span style={{ fontSize: 22 }}>{ach.icon}</span>
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 14, fontWeight: 800, color: 'var(--pz-ink)' }}>
                      {ach.title}
                    </span>
                    <span
                      style={{
                        fontSize: 9.5,
                        fontWeight: 900,
                        letterSpacing: 0.6,
                        padding: '2px 6px',
                        borderRadius: 6,
                        color: ach.unlocked ? tier.color : 'var(--pz-muted)',
                        backgroundColor: ach.unlocked ? tier.bg : 'var(--pz-bg)',
                        border: `1px solid ${ach.unlocked ? tier.border : 'var(--pz-line)'}`,
                      }}
                    >
                      {tier.label} · +{ach.xp} XP
                    </span>
                  </div>

                  <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--pz-muted)', lineHeight: 1.4 }}>
                    {ach.description}
                  </p>
                </div>
              </div>

              <div style={styles.cardFooter}>
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>
                    <span style={{ color: ach.unlocked ? 'var(--pz-ok)' : 'var(--pz-muted)' }}>
                      {ach.unlocked ? `✓ Unlocked ${formatUnlockDate(ach.unlockedAt)}` : '🔒 Locked'}
                    </span>
                    <span style={{ color: 'var(--pz-ink)' }}>
                      {ach.progress} / {ach.target} {ach.unit}
                    </span>
                  </div>
                  <div style={styles.miniProgressTrack}>
                    <div
                      style={{
                        ...styles.miniProgressFill,
                        width: `${pct}%`,
                        backgroundColor: ach.unlocked ? tier.color : 'var(--pz-muted)',
                      }}
                    />
                  </div>
                </div>

                {ach.unlocked && onToggleFeatured && (
                  <button
                    type="button"
                    disabled={togglingId === ach.id}
                    onClick={() => onToggleFeatured(ach.id)}
                    style={{
                      ...styles.pinBtn,
                      backgroundColor: ach.featured ? 'var(--pz-warn-bg)' : 'var(--pz-bg)',
                      borderColor: ach.featured ? 'var(--pz-accent)' : 'var(--pz-line)',
                      color: ach.featured ? 'var(--pz-accent)' : 'var(--pz-muted)',
                    }}
                    title={ach.featured ? 'Unpin from profile header' : 'Pin badge to profile header'}
                  >
                    {ach.featured ? '★ Featured' : '☆ Pin'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const styles: Record<string, React.CSSProperties> = {
  stripWrap: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    marginTop: 10,
  },
  levelPill: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
    padding: '3px 10px',
    borderRadius: 999,
    backgroundColor: 'var(--pz-warn-bg)',
    border: '1px solid var(--pz-accent)',
  },
  levelNum: {
    fontSize: 10.5,
    fontWeight: 900,
    color: 'var(--pz-accent)',
    letterSpacing: 0.6,
  },
  levelSub: {
    fontSize: 11,
    fontWeight: 700,
    color: 'var(--pz-ink)',
  },
  stripBadgesRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 6,
  },
  stripBadgeChip: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
    padding: '4px 9px',
    borderRadius: 10,
    border: '1px solid',
  },
  shelfGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(84px, 1fr))',
    gap: 8,
  },
  shelfItem: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    padding: '8px 6px',
    borderRadius: 12,
    border: '1.5px solid',
  },
  fullWrap: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
  },
  summaryCard: {
    backgroundColor: 'var(--pz-surface)',
    border: '1px solid var(--pz-line)',
    borderRadius: 16,
    padding: 14,
  },
  summaryTop: {
    display: 'flex',
    alignItems: 'center',
    gap: 14,
  },
  levelCircle: {
    width: 54,
    height: 54,
    borderRadius: 14,
    border: '1.5px solid var(--pz-accent)',
    backgroundColor: 'var(--pz-warn-bg)',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  progressTrack: {
    marginTop: 8,
    height: 8,
    borderRadius: 999,
    backgroundColor: 'var(--pz-bg)',
    border: '1px solid var(--pz-line)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: 'var(--pz-accent)',
    transition: 'width 0.3s ease',
  },
  nextUpBox: {
    backgroundColor: 'var(--pz-surface)',
    border: '1px solid rgba(240, 194, 58, 0.35)',
    borderRadius: 14,
    padding: 12,
  },
  nextUpItem: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '8px 10px',
    borderRadius: 10,
    backgroundColor: 'var(--pz-bg)',
    border: '1px solid var(--pz-line)',
  },
  filterRow: {
    display: 'flex',
    gap: 8,
    flexWrap: 'wrap',
  },
  filterBtn: {
    padding: '6px 12px',
    borderRadius: 999,
    border: '1px solid',
    fontSize: 12,
    fontWeight: 800,
    cursor: 'pointer',
    touchAction: 'manipulation',
  },
  categoryRow: {
    display: 'flex',
    gap: 6,
    flexWrap: 'wrap',
  },
  categoryBtn: {
    padding: '4px 10px',
    borderRadius: 8,
    border: '1px solid',
    fontSize: 11,
    fontWeight: 700,
    cursor: 'pointer',
    touchAction: 'manipulation',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
    gap: 10,
  },
  card: {
    backgroundColor: 'var(--pz-surface)',
    border: '1.5px solid',
    borderRadius: 14,
    padding: 12,
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  cardHeader: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 10,
  },
  medalBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    border: '1.5px solid',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cardFooter: {
    display: 'flex',
    alignItems: 'flex-end',
    gap: 10,
    paddingTop: 6,
    borderTop: '1px solid var(--pz-line)',
  },
  miniProgressTrack: {
    height: 5,
    borderRadius: 999,
    backgroundColor: 'var(--pz-bg)',
    overflow: 'hidden',
  },
  miniProgressFill: {
    height: '100%',
    borderRadius: 999,
    transition: 'width 0.3s ease',
  },
  pinBtn: {
    padding: '5px 9px',
    borderRadius: 8,
    border: '1px solid',
    fontSize: 11,
    fontWeight: 800,
    cursor: 'pointer',
    flexShrink: 0,
    touchAction: 'manipulation',
  },
};

export default AchievementsShowcase;
