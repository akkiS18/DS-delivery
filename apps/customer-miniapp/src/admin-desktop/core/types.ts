/** Answers of /api/v1/admin/* used by DS Admin for Windows. The server is the only judge of what may be done; these are read-only pictures of it. */
export type TrackKey = 'PLACED' | 'PAID' | 'ACCEPTED' | 'READY' | 'ON_WAY' | 'DONE' | 'CLOSED';
export interface TrackStep { key: TrackKey; label: string; at: string | null; state: 'DONE' | 'CURRENT' | 'FUTURE' | 'CANCELLED' }

export interface Shortage {
  state: 'ASKED' | 'PAYING' | 'KEPT' | 'CANCELLED';
  missing: Array<{ name: string; quantity: number }>;
  added: Array<{ name: string; quantity: number }>;
  answerBy: string | null;
  newTotalSom: number | null; refundSom: number; extraSom: number;
}

export interface Order {
  code: string; createdAt: string; status: string; stage: 'DELIVERED' | 'CANCELLED' | 'IN_PROGRESS';
  restaurantId: string; restaurantName: string; restaurantPhone: string | null; restaurantPhone2: string | null;
  totalSom: number; shortage: Shortage | null; paid: boolean; accepted: boolean; track: TrackStep[];
  closeReason: string | null; openTicketId: string | null; paymentMethod: string | null;
  items: Array<{ name: string; quantity: number; subtotalSom: number }>;
  customer: { name: string | null; phone: string | null; telegramUserId: string | null; channel: 'TELEGRAM' | 'APP' | 'APP_OR_TELEGRAM'; earlierOrders: number };
  delivery: {
    mode: string; address: string; lat: number | null; lng: number | null; taxiCompany: string | null; courierName: string | null;
    confirmedBy: 'TAXI' | 'COURIER' | 'RESTAURANT' | null; deliveredAt: string | null; customerReceivedAt: string | null; roadM: number | null; canChangeAddress: boolean;
  };
  adminActions: string[]; rating: number | null; tickets: number; steps: Array<{ at: string; text: string }>;
}

export interface Today {
  day: string;
  orders: { total: number; accepted: number; delivered: number; cancelled: number; inProgress: number };
  revenueSom: number; cashSom: number;
  list: Order[]; active: Order[]; generatedAt: string;
}

export interface Problem {
  key: string; kind: string; severity: 'CRITICAL' | 'HIGH' | 'MEDIUM'; title: string; detail: string;
  restaurant: { id: string; name: string; phone: string | null } | null;
  orderCode: string | null; since: string | null; ageSeconds: number | null;
  acked: boolean; snoozeUntil: string | null; alarm: boolean; notify: boolean; resolvable: boolean;
}

export interface NewsItem { key: string; kind: string; title: string; detail: string; orderCode: string | null; at: string; ticketId?: string | null; customerName?: string | null; chatId?: string }

export interface Attention {
  now: string; quietActive: boolean; quiet?: { from: string; to: string } | null; items: Problem[]; news: NewsItem[]; waitingTickets: number; waitingRestaurantChats: number;
}

export interface BoardCourier {
  id: string; name: string; phone: string; isActive: boolean; state: string; blockedUntil: string | null;
  position: { lat: number; lng: number; ageSec: number } | null;
  active: Array<{ deliveryId: string; orderCode: string; status: string; restaurantName: string }>; activeCount: number;
  money?: { cardEarningDueSom: number; dsShareDebtSom: number; netPayoutDueSom: number; cashFoodHeldSom: number; earnedTodaySom: number };
}
export interface CourierBoard { couriers: BoardCourier[] }

export interface RestaurantPoint { id: string; name: string; lat: number | null; lng: number | null; pickupAddress: string | null }
export interface RestaurantRow { id: string; name: string; isActive: boolean; isPaused: boolean; phone: string | null; phone2: string | null; address: string | null; pausedUntil: string | null; pauseReason: string | null }
export interface CustomerRow { id: string; name: string | null; phone: string | null; blocked: boolean; cashAllowed: boolean; strikes: number }
export interface TaxiCompany { id: string; name: string; isActive: boolean; reachable: boolean }
export interface CourierRow { id: string; name: string; isActive: boolean; isOnline: boolean; blockedUntil: string | null }
export interface ThreadMessage { id: string; from: 'CUSTOMER' | 'ADMIN'; text: string; at: string; byName: string | null; failed: boolean; deleted: boolean }
export interface Thread { ticket: { id: string; number: number; status: string }; messages: ThreadMessage[] }
export interface AddressPrice { oldSom: number | null; newSom: number; arrived: boolean; roadM: number; collectSom: number; onCardSom: number | null }

// ---- conversations
export interface TicketRow {
  id: string; number: number; status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED'; assignedAdminName: string | null; mine: boolean;
  orderCode: string; restaurantName: string; customerName: string | null; createdAt: string; lastAt: string; lastFrom: 'CUSTOMER' | 'ADMIN'; lastText: string;
  waiting: boolean; unanswered: number; seen: boolean;
}
export interface TicketThread {
  ticket: TicketRow & { resolvedAt: string | null };
  order: { code: string; status: string; totalSom: number; restaurantName: string; items: string };
  /** Who asks; `me` and `customer.id` are absent on an older server. */
  me?: string;
  customer: { id?: string; name: string | null; phone: string | null; viaApp: boolean; earlierOrders: number };
  customerSeenAt: string | null; messages: ThreadMessage[]; others: Array<{ telegramId: string; name: string }>;
}
export interface ShopChatRow {
  id: string; kind: 'DS' | 'FEEDBACK'; restaurantId: string; restaurantName: string; orderCode: string | null;
  lastText: string; lastFrom: 'RESTAURANT' | 'ADMIN' | 'CUSTOMER'; lastAt: string; unread: number; callWaiting: boolean;
}
export interface ShopThread {
  chat: { id: string; kind: 'DS' | 'FEEDBACK'; restaurantId: string; restaurantName: string; restaurantPhone: string | null; orderCode: string | null };
  rating: { stars: number; note: string | null } | null;
  messages: Array<{ id: string; from: 'RESTAURANT' | 'ADMIN' | 'CUSTOMER'; text: string; at: string; seen: boolean; byName?: string | null; call: { phone: string; state: 'WAITING' | 'DONE' | 'CANCELLED' } | null }>;
}

// ---- history and customers
export interface History { summary: { total: number; delivered: number; cancelled: number; inProgress: number; revenueSom: number; cashSom: number }; list: Order[]; hasMore: boolean; nextOffset: number | null }
export interface DirectoryRow { id: string; name: string | null; phone: string | null; delivered: number; deliveredSom: number; lastOrderAt: string | null; cashAllowed: boolean; blocked: boolean }
export interface Directory { customers: DirectoryRow[]; counts: { cashOff: number; blocked: number }; nextOffset: number | null }
export interface StrikeLine { id: string; note: string | null; createdAt: string; orderCode: string | null; revokedAt: string | null }
export interface CustomerDetail extends CustomerRow {
  manuallyBlocked: boolean; blockNote: string | null; blockedAt: string | null; strikeLines: StrikeLine[];
  recentOrders: Array<{ code: string; status: string; totalSom: number; at: string; payment: string | null }>;
}
export interface Place { text: string; lat: number | null; lng: number | null; lastAt: string | null }
export interface CustomerProfile {
  id: string; name: string | null; phone: string | null; channel: 'TELEGRAM' | 'APP' | 'APP_OR_TELEGRAM'; cashAllowed: boolean; blocked: boolean;
  delivered: number; deliveredSom: number; cancelled: number; lastRating: number | null; places: Place[];
}

// ---- a new order for a customer who phoned
export interface MenuProduct { id: string; name: string; priceSom: number; isAvailable: boolean; weight?: { minGrams: number } | null }
export interface Menu { restaurant: { id: string; name: string; isOpen: boolean }; products: MenuProduct[] }
export interface Prepared {
  id: string; status: 'WAITING' | 'CONFIRMED' | 'DECLINED' | 'CANCELLED' | 'EXPIRED'; customerName: string | null; customerPhone: string | null; viaTelegram: boolean;
  restaurantName: string; totalSom: number; deliveryFeeSom: number | null; createdAt: string; expiresAt: string; orderCode: string | null;
}
