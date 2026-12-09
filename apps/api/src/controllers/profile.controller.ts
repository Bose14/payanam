import { Request, Response, NextFunction } from 'express';
import { sendSuccess } from '../utils/response';
import { getProfile, updateProfile, getRiderCard } from '../services/profile.service';
import { getUserAchievements, toggleFeaturedBadge } from '../services/achievement.service';

export async function getProfileHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.userId!;
    const profile = await getProfile(userId);
    return sendSuccess(res, { profile });
  } catch (err) {
    next(err);
  }
}

export async function updateProfileHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.userId!;
    const updated = await updateProfile(userId, req.body);
    return sendSuccess(res, { profile: updated, message: 'Profile updated successfully' });
  } catch (err) {
    next(err);
  }
}

export async function getRiderCardHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const targetUserId = req.params.userId || req.userId!;
    const card = await getRiderCard(targetUserId);
    return sendSuccess(res, { card });
  } catch (err) {
    next(err);
  }
}

export async function getAchievementsHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const targetUserId = req.params.userId || req.userId!;
    const data = await getUserAchievements(targetUserId);
    return sendSuccess(res, data);
  } catch (err) {
    next(err);
  }
}

export async function toggleFeaturedBadgeHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.userId!;
    const achievementId = String(req.body?.achievementId || '').trim();
    if (!achievementId) {
      return res.status(400).json({ status: 'error', message: 'achievementId is required' });
    }
    const result = await toggleFeaturedBadge(userId, achievementId);
    return sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

