import axios, { AxiosInstance } from 'axios';
import { ApiResponse, LoginRequest, RegisterRequest, AuthResponse } from '@payanam/types';

function getApiBaseUrl(): string {
  const envUrl = import.meta.env.VITE_API_URL as string | undefined;

  if (typeof window !== 'undefined') {
    const hostname = window.location.hostname;
    // If accessing from a phone/tablet or other machine on the local Wi-Fi/LAN (e.g. 192.168.x.x, 10.x.x.x)
    if (hostname !== 'localhost' && hostname !== '127.0.0.1') {
      if (!envUrl || envUrl.includes('localhost') || envUrl.includes('127.0.0.1')) {
        return `http://${hostname}:3001`;
      }
    }
  }

  return envUrl || 'http://localhost:3001';
}

const api: AxiosInstance = axios.create({
  baseURL: getApiBaseUrl(),
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('access_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const isAuthEndpoint = error.config?.url?.includes('/api/auth/login') ||
      error.config?.url?.includes('/api/auth/register') ||
      error.config?.url?.includes('/api/auth/phone/') ||
      error.config?.url?.includes('/api/rooms/status');
    if (error.response?.status === 401 && !isAuthEndpoint) {
      localStorage.removeItem('access_token');
      localStorage.removeItem('refresh_token');
      const currentPath = window.location.pathname + window.location.search;
      const redirectParam = currentPath && !['/login', '/register', '/welcome'].includes(currentPath)
        ? `?redirect=${encodeURIComponent(currentPath)}`
        : '';
      window.location.href = `/welcome${redirectParam}`;
    }
    return Promise.reject(error);
  },
);

export const authService = {
  login: async (data: LoginRequest): Promise<AuthResponse> => {
    const response = await api.post<ApiResponse<AuthResponse>>(
      '/api/auth/login',
      data,
    );
    return response.data.data!;
  },

  register: async (data: RegisterRequest): Promise<AuthResponse> => {
    const response = await api.post<ApiResponse<AuthResponse>>(
      '/api/auth/register',
      data,
    );
    return response.data.data!;
  },

  requestPhoneCode: async (phone: string): Promise<{ sent: true; devCode?: string }> => {
    const response = await api.post('/api/auth/phone/request', { phone });
    return response.data.data;
  },

  verifyPhoneCode: async (phone: string, code: string): Promise<AuthResponse> => {
    const response = await api.post<ApiResponse<AuthResponse>>('/api/auth/phone/verify', { phone, code });
    return response.data.data!;
  },

  completeOnboarding: async (data: {
    fullName: string;
    city: string;
    bike?: string;
    termsAccepted: boolean;
    locationConsent: boolean;
    recognitionOptIn: boolean;
  }) => {
    const response = await api.post('/api/auth/onboarding', data);
    return response.data.data;
  },

  getMe: async () => {
    const response = await api.get('/api/auth/me');
    return response.data.data;
  },

  exportMyData: async () => {
    const response = await api.get('/api/auth/me/export');
    return response.data.data;
  },

  deleteMyAccount: async (): Promise<void> => {
    await api.delete('/api/auth/me');
  },

  logout: async (): Promise<void> => {
    await api.post('/api/auth/logout');
  },
  forgotPassword: async (email: string) => {
    const response = await api.post('/api/auth/forgot-password', { email });
    return response.data.data;
  },
  resetPassword: async (token: string, password: string) => {
    const response = await api.post('/api/auth/reset-password', { token, password });
    return response.data.data;
  },
};

export const tripService = {
  createTrip: async (data: {
    from_place: string;
    to_place: string;
    days: number;
    bike_type: string;
    preferences?: string;
    trip_type?: string;
    from_lat?: number | null;
    from_lng?: number | null;
    to_lat?: number | null;
    to_lng?: number | null;
    itinerary_mode?: 'ai' | 'manual' | 'direct';
    tea_stop?: boolean;
    max_members?: number;
  }) => {
    const response = await api.post('/api/trips', data);
    return response.data.data;
  },

  getUserTrips: async () => {
    const response = await api.get('/api/trips');
    return response.data.data;
  },

  getTripById: async (id: string) => {
    const response = await api.get(`/api/trips/${id}`);
    return response.data.data;
  },

  joinRoom: async (invite_code: string) => {
    const response = await api.post('/api/rooms/join', { invite_code });
    return response.data.data;
  },

  getRoomPreview: async (inviteCode: string) => {
    const response = await api.get(`/api/rooms/preview/${inviteCode}`);
    return response.data.data;
  },

  getRoomMemberStatus: async (inviteCode: string) => {
    const response = await api.get(`/api/rooms/status/${inviteCode}`);
    return response.data.data;
  },

  getPendingCounts: async (): Promise<Record<string, number>> => {
    const response = await api.get('/api/trips/pending-counts');
    return response.data.data.counts;
  },

  getPendingRequests: async (tripId: string) => {
    const response = await api.get(`/api/trips/${tripId}/requests`);
    return response.data.data;
  },

  respondToRequest: async (tripId: string, memberId: string, action: 'approved' | 'rejected') => {
    const response = await api.put(`/api/trips/${tripId}/requests/${memberId}`, { action });
    return response.data.data;
  },

  getApprovedMembers: async (tripId: string) => {
    const response = await api.get(`/api/trips/${tripId}/members`);
    return response.data.data;
  },

  removeMember: async (tripId: string, memberId: string) => {
    const response = await api.delete(`/api/trips/${tripId}/members/${memberId}`);
    return response.data.data;
  },

  updateItinerary: async (tripId: string, stops: unknown[], days?: number) => {
    const response = await api.put(`/api/trips/${tripId}/itinerary`, days === undefined ? { stops } : { stops, days });
    return response.data;
  },

  addStop: async (tripId: string, stop: {
    place: string;
    item_type?: string;
    description?: string;
    day_number?: number;
    order_index?: number;
    lat?: number | null;
    lng?: number | null;
  }) => {
    const response = await api.post(`/api/trips/${tripId}/stops`, stop);
    return response.data.data;
  },

  deleteTrip: async (tripId: string) => {
    const response = await api.delete(`/api/trips/${tripId}`);
    return response.data;
  },

  updateTripStatus: async (tripId: string, status: 'planning' | 'active' | 'completed') => {
    const response = await api.patch(`/api/trips/${tripId}/status`, { status });
    return response.data.data;
  },

  getTripParticipants: async (tripId: string) => {
    const response = await api.get(`/api/trips/${tripId}/participants`);
    return response.data.data.participants;
  },

  getExpenses: async (tripId: string) => {
    const response = await api.get(`/api/trips/${tripId}/expenses`);
    return response.data.data.expenses;
  },

  addExpense: async (tripId: string, data: {
    title: string; amount: number; category: string; paid_by: string;
    split_type: 'equal' | 'custom'; split_among?: string[];
    custom_splits?: Array<{ user_id: string; amount: number }>;
  }) => {
    const response = await api.post(`/api/trips/${tripId}/expenses`, data);
    return response.data.data;
  },

  updateExpense: async (tripId: string, expenseId: string, data: {
    title: string; amount: number; category: string; paid_by: string;
    split_type: 'equal' | 'custom'; split_among?: string[];
    custom_splits?: Array<{ user_id: string; amount: number }>;
  }) => {
    const response = await api.put(`/api/trips/${tripId}/expenses/${expenseId}`, data);
    return response.data.data;
  },

  deleteExpense: async (tripId: string, expenseId: string) => {
    const response = await api.delete(`/api/trips/${tripId}/expenses/${expenseId}`);
    return response.data;
  },

  toggleSplitSettled: async (tripId: string, splitId: string) => {
    const response = await api.patch(`/api/trips/${tripId}/expenses/splits/${splitId}/settle`);
    return response.data.data;
  },

  recordSettlement: async (tripId: string, data: {
    fromUserId: string;
    toUserId: string;
    amount: number;
    notes?: string;
  }) => {
    const response = await api.post(`/api/trips/${tripId}/expenses/settle`, data);
    return response.data.data;
  },
};

export interface ResolvedMapPlace { name: string; lat: number; lng: number; source: 'google' | 'apple'; approximate?: boolean }

export interface PlaceSuggestion { name: string; subtitle: string; lat: number; lng: number; kind?: string }
export interface RoutePlace {
  id: string; name: string; lat: number; lng: number; kind: string; label: string;
  type: 'fuel_stop' | 'stay' | 'attraction' | 'meal' | 'rest'; km: number; offKm: number;
}
export interface AlongRoute { route: { distanceKm: number; durationMin: number } | null; places: RoutePlace[] }

export interface RouteStepDto { type: string; modifier?: string; name: string; distance: number; duration: number }
/** One way to get there: the quickest, the shortest or another road. */
export interface RouteOption {
  id: string; label: string; via: string;
  distanceKm: number; durationMin: number; extraMin: number; extraKm: number;
  coordinates: Array<[number, number]>; steps: RouteStepDto[];
}

export const placeService = {
  /** Fastest, shortest and other roads through the given points, in order (like Google Maps). */
  routes: async (points: Array<{ lat: number; lng: number }>): Promise<RouteOption[]> => {
    const response = await api.post('/api/places/routes', { points }, { timeout: 60000 });
    return response.data.data.routes ?? [];
  },

  /** Search-as-you-type: many results, biased toward `near` when given. */
  suggest: async (q: string, near?: { lat: number; lng: number }, signal?: AbortSignal): Promise<PlaceSuggestion[]> => {
    const response = await api.get('/api/places/suggest', { params: { q, lat: near?.lat, lng: near?.lng }, signal });
    return response.data.data.suggestions ?? [];
  },

  /** Real places that lie on the road between the trip's start and end. */
  alongRoute: async (p: { from: string; to: string; fromLat?: number | null; fromLng?: number | null; toLat?: number | null; toLng?: number | null }): Promise<AlongRoute> => {
    const response = await api.get('/api/places/along-route', { params: p, timeout: 60000 });
    return response.data.data;
  },

  /** Reads a pasted Google Maps directions link (short links included) into its stops, in order. */
  resolveRouteLink: async (url: string): Promise<Array<{ name: string; lat: number; lng: number; approximate?: boolean }>> => {
    try {
      const response = await api.post('/api/places/resolve-route-link', { url });
      return response.data.data.stops;
    } catch (err) {
      const e = err as { response?: { data?: { message?: string } } };
      throw new Error(e.response?.data?.message || 'Could not read that link. Check it and try again.');
    }
  },

  /** Reads a pasted Google Maps or Apple Maps link (short links included) into a named point. */
  resolveLink: async (url: string): Promise<ResolvedMapPlace> => {
    try {
      const response = await api.post('/api/places/resolve-link', { url });
      return response.data.data.place;
    } catch (err) {
      const e = err as { response?: { data?: { message?: string } } };
      throw new Error(e.response?.data?.message || 'Could not read that link. Check it and try again.');
    }
  },
};

export const rideService = {
  startRide: async (tripId: string) => {
    const response = await api.post('/api/rides/start', { tripId });
    return response.data.data;
  },
  endRide: async (sessionId: string) => {
    const response = await api.post(`/api/rides/${sessionId}/end`);
    return response.data.data;
  },
  getActiveSession: async (tripId: string) => {
    const response = await api.get(`/api/rides/active/${tripId}`);
    return response.data.data;
  },
  getSessionById: async (sessionId: string) => {
    const response = await api.get(`/api/rides/${sessionId}`);
    return response.data.data;
  },
  updateLocation: async (sessionId: string, data: { lat: number; lng: number; speedKmh?: number; heading?: number; userName?: string }) => {
    const response = await api.put(`/api/rides/${sessionId}/location`, data);
    return response.data.data;
  },
  uploadLocationBatch: async (
    sessionId: string,
    fixes: Array<{
      lat: number;
      lng: number;
      speedKmh?: number;
      heading?: number;
      userName?: string;
      seq: number;
      timestamp: string;
    }>,
    userName?: string,
  ) => {
    const response = await api.post(`/api/rides/${sessionId}/locations/batch`, { fixes, userName });
    return response.data.data;
  },
  getRiderTrails: async (sessionId: string) => {
    const response = await api.get(`/api/rides/${sessionId}/trails`);
    return response.data.data;
  },
  updateQuickStatus: async (sessionId: string, quickStatus: string) => {
    const response = await api.put(`/api/rides/${sessionId}/status`, { quickStatus });
    return response.data.data;
  },
  getAllLocations: async (sessionId: string) => {
    const response = await api.get(`/api/rides/${sessionId}/locations`);
    return response.data.data;
  },
  sendMessage: async (sessionId: string, data: { message: string; messageType?: string; userName?: string }) => {
    const response = await api.post(`/api/rides/${sessionId}/messages`, data);
    return response.data.data;
  },
  getMessages: async (sessionId: string, since?: string) => {
    const params = since ? `?since=${encodeURIComponent(since)}` : '';
    const response = await api.get(`/api/rides/${sessionId}/messages${params}`);
    return response.data.data;
  },
};

export interface RiderProfile {
  userId: string;
  fullName: string;
  email: string;
  avatarUrl?: string | null;
  phone?: string | null;
  bloodGroup?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  emergencyContactRelation?: string | null;
  allergies?: string | null;
  medicalNotes?: string | null;
  bikeModel?: string | null;
  bikeRegNo?: string | null;
  drivingLicenseNo?: string | null;
  ridingStyle?: string | null;
  city?: string | null;
  bio?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export type AchievementTier = 'bronze' | 'silver' | 'gold' | 'platinum';
export type AchievementCategory =
  | 'rides'
  | 'distance'
  | 'captain'
  | 'convoy'
  | 'comms'
  | 'safety'
  | 'mastery';

export interface AchievementItem {
  id: string;
  title: string;
  description: string;
  icon: string;
  tier: AchievementTier;
  category: AchievementCategory;
  xp: number;
  target: number;
  unit: string;
  progress: number;
  unlocked: boolean;
  unlockedAt: string | null;
  featured: boolean;
}

export interface AchievementsResponse {
  achievements: AchievementItem[];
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
  stats: {
    tripsCreated: number;
    ridesJoined: number;
    ridesLed: number;
    ridesCompleted: number;
    maxConvoySize: number;
    maxTripDays: number;
    totalDistanceKm: number;
    messagesSent: number;
    sosCardComplete: boolean;
  };
}

export const profileService = {
  getProfile: async (): Promise<{ profile: RiderProfile }> => {
    const response = await api.get('/api/profile');
    return response.data.data;
  },
  updateProfile: async (data: Partial<RiderProfile>): Promise<{ profile: RiderProfile; message: string }> => {
    const response = await api.put('/api/profile', data);
    return response.data.data;
  },
  getRiderCard: async (userId?: string): Promise<{ card: RiderProfile }> => {
    const url = userId ? `/api/profile/card/${userId}` : '/api/profile/card';
    const response = await api.get(url);
    return response.data.data;
  },
  getAchievements: async (userId?: string): Promise<AchievementsResponse> => {
    const url = userId ? `/api/profile/achievements/${userId}` : '/api/profile/achievements';
    const response = await api.get(url);
    return response.data.data;
  },
  toggleFeaturedBadge: async (achievementId: string): Promise<{ featuredIds: string[] }> => {
    const response = await api.put('/api/profile/achievements/featured', { achievementId });
    return response.data.data;
  },
};

export default api;

export interface ChatConversation {
  key: string;
  type: 'trip' | 'group' | 'dm';
  title: string;
  subtitle: string;
  lastMessage: string | null;
  lastAt: string | null;
  unread: number;
  lastSender?: string | null;
  lastMine?: boolean;
  markedUnread?: boolean;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  mine: boolean;
  kind: 'text' | 'location';
  body: string;
  meta: { place: string; lat: number; lng: number; confirmed: boolean; live?: { until: string }; updatedAt?: string; note?: string } | null;
  createdAt: string;
}

export interface ChatGroup {
  id: string;
  name: string;
  inviteCode: string;
  isAdmin: boolean;
  members: Array<{ userId: string; name: string; role: string; you: boolean }>;
  requests: Array<{ userId: string; name: string }>;
  description: string;
  region: string;
  requireApproval: boolean;
  membersCanEdit: boolean;
  onlyAdminsPost: boolean;
  canEdit: boolean;
}

export interface GroupSettingsPatch {
  name?: string;
  description?: string;
  region?: string;
  requireApproval?: boolean;
  membersCanEdit?: boolean;
  onlyAdminsPost?: boolean;
}

export const chatService = {
  conversations: async (): Promise<ChatConversation[]> =>
    (await api.get('/api/chat/conversations')).data.data.conversations,
  unread: async (stopsOnly: boolean): Promise<number> =>
    (await api.get('/api/chat/unread', { params: { stopsOnly } })).data.data.unread,
  contacts: async (): Promise<Array<{ userId: string; name: string; city: string | null; key: string }>> =>
    (await api.get('/api/chat/contacts')).data.data.contacts,
  messages: async (key: string): Promise<{
    messages: ChatMessage[];
    isLead: boolean;
    dm?: { sentUnreplied: number; blocked: boolean; limit: number };
  }> => (await api.get('/api/chat/messages', { params: { key } })).data.data,
  send: async (key: string, data: { body?: string; kind?: 'text' | 'location'; place?: string; note?: string; lat?: number; lng?: number; liveMinutes?: 15 | 60 | 480 }): Promise<ChatMessage> =>
    (await api.post('/api/chat/messages', data, { params: { key } })).data.data.message,
  updateLive: async (key: string, messageId: string, lat: number, lng: number): Promise<{ active: boolean }> =>
    (await api.put(`/api/chat/messages/${messageId}/live`, { lat, lng }, { params: { key } })).data.data,
  stopLive: async (key: string, messageId: string) =>
    (await api.post(`/api/chat/messages/${messageId}/stop-live`, {}, { params: { key } })).data.data,
  confirmStop: async (key: string, messageId: string) =>
    (await api.post(`/api/chat/messages/${messageId}/confirm-stop`, {}, { params: { key } })).data.data,
  createGroup: async (name: string): Promise<{ id: string; name: string; inviteCode: string }> =>
    (await api.post('/api/chat/groups', { name })).data.data,
  joinGroup: async (code: string): Promise<{ status: 'member' | 'pending'; groupId: string; name: string }> =>
    (await api.post('/api/chat/groups/join', { code })).data.data,
  group: async (id: string): Promise<ChatGroup> => (await api.get(`/api/chat/groups/${id}`)).data.data,
  mark: async (key: string, unread: boolean) =>
    (await api.put('/api/chat/mark', { unread }, { params: { key } })).data.data,
  readAll: async () => (await api.post('/api/chat/read-all', {})).data.data,
  renameTrip: async (key: string, name: string): Promise<{ name: string }> =>
    (await api.put('/api/chat/rename', { name }, { params: { key } })).data.data,
  updateGroup: async (id: string, patch: GroupSettingsPatch) =>
    (await api.put(`/api/chat/groups/${id}`, patch)).data.data,
  setMemberRole: async (id: string, userId: string, role: 'admin' | 'member') =>
    (await api.put(`/api/chat/groups/${id}/members/${userId}/role`, { role })).data.data,
  removeMember: async (id: string, userId: string) =>
    (await api.delete(`/api/chat/groups/${id}/members/${userId}`)).data.data,
  leaveGroup: async (id: string): Promise<{ closed: boolean }> =>
    (await api.post(`/api/chat/groups/${id}/leave`, {})).data.data,
  resetInviteCode: async (id: string): Promise<{ inviteCode: string }> =>
    (await api.post(`/api/chat/groups/${id}/reset-code`, {})).data.data,
  respondToGroupRequest: async (groupId: string, userId: string, action: 'accept' | 'decline') =>
    (await api.put(`/api/chat/groups/${groupId}/requests/${userId}`, { action })).data.data,
};
