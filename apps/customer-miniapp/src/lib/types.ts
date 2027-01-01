// Shapes returned by the DS backend (/api/v1/miniapp). Mirrors src/modules/miniapp/views.ts and profile.ts.

export interface OpensNext { dayOffset: number; dayOfWeek: number; time: string }

/** Per-dish sale hours, computed by the server for this moment (absent from an older backend). LATER = not yet ("11:00 dan", see saleNext),
 *  SOLD_OUT = its hours are over or "Bugun tugadi", OFF = switched off; null = on sale. */
export interface SaleInfo { saleNote?: 'LATER' | 'SOLD_OUT' | 'OFF' | null; saleNext?: OpensNext | null }

/** What customers call the place: "restoran" or "do‘kon". Absent on an older backend = a restaurant. */
export type PlaceKind = 'RESTAURANT' | 'SHOP';

export interface Restaurant {
  id: string;
  slug: string;
  name: string;
  kind?: PlaceKind;
  isOpen: boolean;
  closedReason: 'PAUSED' | 'HOURS' | null;
  /** Next opening by the working hours, or the end of a timed pause (PAUSED; null = the end is not known). */
  opensNext: OpensNext | null;
  /** Why the administrator closed it for some days; null/absent = no reason to show. */
  pauseReason?: string | null;
  /** While open: today's closing time "HH:MM" (null = no schedule, always open). An older backend omits it. */
  closesAt?: string | null;
  prepMinutes: number;
  /** Relative URL of the restaurant's photo (null = none); an older backend omits it. */
  imageUrl?: string | null;
  /** The plain average, how many people rated, and how many of them wrote a text; null while nobody did. */
  rating?: { avg: number; count: number; reviews?: number } | null;
  /** The newest text (menu answer only). */
  latestReview?: { stars: number; note: string; at: string } | null;
  /** Present while the restaurant takes table reservations: the deposit the customer pays to the restaurant's card. */
  reservation?: { depositSom: number } | null;
}

/** One public review. The author is never named; `ordered` = has a delivered order from this restaurant. */
export interface Review { id: string; stars: number; note: string; reasons: string[]; at: string; ordered: boolean; dishes: string[] }
export interface ReviewsResponse {
  restaurant: { id: string; name: string; kind?: PlaceKind };
  rating: { avg: number; count: number; reviews: number } | null;
  stars: Record<1 | 2 | 3 | 4 | 5, number>;
  items: Review[];
  nextCursor: string | null;
  mine: { stars: number; note: string | null; reasons: string[] } | null;
}

/** One dish in a search answer, with the restaurant it belongs to (open / closed state included). */
export interface SearchDish extends SaleInfo {
  id: string; name: string; priceSom: number; imageUrl: string | null; isAvailable: boolean;
  categoryId: string | null; categoryName: string | null;
  restaurantId: string; restaurantName: string; isOpen: boolean; closedReason: 'PAUSED' | 'HOURS' | null;
}
export interface SearchResponse { restaurants: Restaurant[]; dishes: SearchDish[]; pricing: PublicPricing | null }

export interface Category { id: string; name: string; imageUrl?: string | null }

export interface Product extends SaleInfo {
  id: string;
  name: string;
  description: string | null;
  priceSom: number;
  /** The earlier price of a set offer, shown crossed out (display only; absent from an older backend). */
  oldPriceSom?: number | null;
  isAvailable: boolean;
  /** "HH:MM" in the last hour of the dish's sale hours, else null. */
  saleEndsAt?: string | null;
  categoryId: string | null;
  imageUrl: string | null;
  /** Packaging that goes with the dish ("soboy idishi"): the server adds one per unit (or by size, see Packaging); the app shows it as its own cart line. Absent from an older backend. */
  packaging?: Packaging | null;
  /** Sold by weight: priceSom is the price of 1 kg, the customer picks grams or a sum. Absent = by the piece. */
  weight?: { minGrams: number } | null;
}

/** A 1+1 offer that is on now (the cheaper of every two units of these products is free). */
export interface Promotion { id: string; title: string; kind: 'BUY1_GET1'; maxFreePerOrder: number | null; productIds: string[] }

/** A slide of the home carousel. `target` null = not clickable; promo = open that restaurant's "Chegirmalar" group. */
export interface Banner { id: string; title: string; imageUrl: string; target: { restaurantId: string; promo: boolean; categoryId?: string } | null;
  /** The slide in parts for the bubble slider; null or missing (older server) = only the flat picture. Prices are the restaurant's own, shown through `pricing`. */
  scene?: { headline: string; subline: string | null; tone: string; cutoutUrl: string; place: string | null; priceSom: number | null; oldPriceSom: number | null } | null }

/** The platform service fee model (src/modules/pricing/fee.ts). Dish prices shown to the customer already contain it; `Product.priceSom` is the restaurant's own price. */
export interface PublicPricing { mode: 'FLAT' | 'PERCENT' | 'TIERED' | 'LINE'; percentBp: number; kneeSom: number; lowBp: number; highBp: number; milestonesSom: number[]; lineSom?: number; lineWaived?: boolean }

export interface MenuResponse { restaurant: Restaurant; categories: Category[]; products: Product[]; pricing?: PublicPricing; promotions?: Promotion[];
  /** Load the menu again after this many seconds: a dish starts or ends then. */
  nextChangeInSeconds?: number | null }

export interface Address {
  id: string;
  label: string;
  addressText: string;
  lat: number | null;
  lng: number | null;
  isDefault: boolean;
  lastUsedAt: string | null;
}

export interface Profile {
  phone: string | null;
  displayName: string | null;
  /** False for an Android guest that has not linked a Telegram account. */
  telegramLinked: boolean;
  addresses: Address[];
  defaultAddressId: string | null;
  lastUsedAddressId: string | null;
}

export interface AppConfig {
  paymentMode: 'MOCK' | 'REAL'; mockPaymentAvailable: boolean; currency: string;
  /** Play versions of the customer APK (absent from an older server, null until an administrator sets them with /appversion). */
  androidApp?: { latestVersionCode: number | null; minVersionCode: number | null };
}

/** unitSom / subtotalSom are what the customer pays; baseUnitSom is the restaurant's own price (absent from an older backend: then they are the same). */
export interface QuoteLine { productId: string; name: string; unitSom: number; baseUnitSom?: number; quantity: number; subtotalSom: number; free?: boolean; packaging?: boolean; /** A weighed line; kgSom = the price of 1 kg now. */ grams?: number; kgSom?: number }
export type CheckoutIssue =
  | { kind: 'RESTAURANT_UNAVAILABLE' }
  | { kind: 'RESTAURANT_CLOSED'; opensNext: OpensNext | null }
  | ({ kind: 'PRODUCT_UNAVAILABLE'; productId: string } & SaleInfo)
  | { kind: 'PRICE_CHANGED'; productId: string; name: string; expectedUnitSom: number; currentUnitSom: number }
  | { kind: 'TOTAL_CHANGED'; expectedTotalSom: number; currentTotalSom: number }
  | { kind: 'TOTAL_TOO_LARGE' };
/** What the customer may choose for the food payment (server advice; the server decides again). Absent from an older backend: card only. */
export interface PaymentOptions {
  card: { state: 'FREE' | 'BUSY' | 'NONE' };
  cash: { available: boolean; reason?: 'OFF' | 'TOO_LARGE'; maxSom?: number };
}
export type PaymentMethod = 'CARD' | 'CASH';

export type CourierQuote =
  | { modeEnabled: false }
  | { modeEnabled: true; available: true; priceSom: number; taxiBackup: boolean }
  | { modeEnabled: true; available: false; reason: 'NO_COURIER' | 'NO_POINT' | 'RESTAURANT_NO_POINT' | 'RESTAURANT_OUTSIDE' | 'RESTAURANT_AMBIGUOUS' | 'CUSTOMER_OUTSIDE' | 'CUSTOMER_AMBIGUOUS' | 'NO_PRICE' | 'NO_ROAD' | 'TOO_FAR'; taxiBackup: boolean };

export type FareReason = 'LOAD' | 'FUEL' | 'WEATHER';
/** The price of the way. onCard = a card payment here takes it together with the food; otherwise (also: older server) it is handed to the courier. som = baseSom + surchargeSom; reason = why it is higher than usual now. */
export interface KnownFare { ok: true; som: number; baseSom: number; surchargeSom: number; roadM: number; reason: FareReason | null; onCard?: boolean }
export type DeliveryFare = KnownFare | { ok: false; reason: 'NO_POINT' | 'NO_ROAD' };

/** The home banner's courier price: to the customer's own address from the nearest restaurant, or (exact: false) the lowest a way costs now. */
export type HomeFare = { som: number; exact: true; roadM: number; restaurant: string } | { som: number; exact: false };

export interface Nearby { meters: number; walkMinutes: number }

export type QuoteResponse =
  | { ok: true; lines: QuoteLine[]; totalSom: number; baseTotalSom?: number; pricing?: PublicPricing; paymentOptions?: PaymentOptions; estimatedPrepMinutes: number; walkingAvailable?: boolean;
    /** "O‘zim olib ketaman" may be chosen here, and where the customer collects the order. Missing (older server) = not offered. */
    pickupAvailable?: boolean; pickupAddress?: string | null; pickupPoint?: MapPoint | null; courier?: CourierQuote;
    /** Set when the customer is a short walk from the restaurant, along the streets (the server decides how short). Missing (older server) = far. */
    nearby?: Nearby | null;
    /** The way's price by the km tariff. Missing (older server) or null = no tariff. */
    fare?: DeliveryFare | null }
  | { ok: false; issues: CheckoutIssue[]; lines: QuoteLine[]; totalSom: number; baseTotalSom?: number; pricing?: PublicPricing };

export type CustomerStage =
  | 'PAYMENT_PENDING' | 'PAYMENT_CHECKING' | 'PREPARING' | 'READY' | 'SELF_DELIVERY' | 'PICKUP_READY'
  | 'COURIER_SEARCHING' | 'COURIER_ASSIGNED' | 'COURIER_ON_WAY'
  | 'TAXI_REQUESTED' | 'TAXI_ACCEPTED' | 'TAXI_SENT'
  | 'DELIVERED' | 'CANCELLATION_REQUESTED' | 'CANCELLED' | 'EXPIRED' | 'NEEDS_HELP';

export interface PaymentInstructions {
  cardLast4: string;
  isTest: boolean;
  /** The payee card number from operator configuration. null = not configured: the customer must NOT pay. */
  cardNumber: string | null;
  recipientUnavailable: boolean;
  /** The name on the card (null for older cards: the screen then shows the restaurant name). */
  cardHolder?: string | null;
  expiresAt: string | null;
  /** "Shirin" mode: the restaurant checks the money itself - no payment window and no countdown; the screen says the restaurant will confirm. */
  manualCheck?: boolean;
  /** Length of the payment window in seconds (the screen says "within N minutes" and counts down to expiresAt). */
  windowSeconds?: number | null;
}

/** A taxi service the customer can pick at checkout. */
/** `phone` = the service's short call number (e.g. 1424), shown for information only; absent from an older backend. */
export interface TaxiOption { id: string; name: string; phone?: string | null }

export interface PrepClock {
  minutes: number;
  startedAt: string | null;
  estimatedReadyAt: string | null;
  readyAt: string | null;
  remainingSeconds: number | null;
  overdueMinutes: number;
  isOverdue: boolean;
  /** What the restaurant chose ("ready in N minutes"); null while it has not chosen yet: no time is shown, only "aniqlanmoqda". */
  chosenMinutes?: number | null;
}

export type ReservationStatus = 'PENDING_PAYMENT' | 'PAID' | 'EXPIRED' | 'CANCELLED';

export interface ReservationView {
  serverNow: string;
  id: string;
  code: string;
  status: ReservationStatus;
  restaurantName: string;
  restaurantPhone: string | null;
  startsAt: string;
  partySize: number;
  note: string | null;
  depositSom: number;
  createdAt: string;
  paidAt: string | null;
  isTest: boolean;
  payment: { status: string; amountSom: number; mode: 'MOCK' | 'REAL'; queued: boolean; checking: boolean; instructions: PaymentInstructions | null };
}

export interface CourierLiveInfo {
  status: string;
  name: string | null;
  phone: string | null;
  transport?: string | null;
  vehicleModel?: string | null;
  vehicleColor?: string | null;
  vehiclePlate?: string | null;
  driverPhotoUrl?: string | null;
  vehiclePhotoUrl?: string | null;
  arrivedAt?: string | null;
  live?: { lat: number; lng: number; heading: number | null; updatedAt: string } | null;
  mapPoints?: {
    restaurant: { lat: number; lng: number } | null;
    customer: { lat: number; lng: number } | null;
  } | null;
}

export interface MapPoint { lat: number; lng: number }

/** Why the restaurant refused or cancelled an order (src/modules/restaurant/close-reason.ts). */
export type CloseReason = 'OUT_OF_STOCK' | 'PRICE_CHANGED' | 'RESTAURANT_CLOSED' | 'CANNOT_FULFIL' | 'OTHER';

/** "Bitta taom tugagan": the question to the customer, the answer, and where to pay the difference. */
export interface OrderShortage {
  state: 'ASKED' | 'PAYING' | 'KEPT' | 'CANCELLED';
  missing: Array<{ itemId: string; name: string; quantity: number }>;
  added: Array<{ name: string; quantity: number }>;
  answerBy: string;
  oldTotalSom: number; newTotalSom: number | null; refundSom: number; extraSom: number;
  refundStatus: string | null;
  payment: { status: string; amountSom: number; queued: boolean; instructions: PaymentInstructions | null } | null;
}
export interface ShortageChange { quantities: Record<string, number>; add: Array<{ productId: string; quantity: number }> }
export interface ShortageQuote { oldTotalSom: number; newTotalSom: number; diffSom: number; cash: boolean }

export interface OrderView {
  serverNow: string;
  id: string;
  /** The public order reference (short code like K7M2Q). The platform's internal sequence number is never sent. */
  code: string;
  status: string;
  stage: CustomerStage;
  /** null = not closed by the restaurant; absent on an older backend. */
  closeReason?: CloseReason | null;
  createdAt: string;
  restaurantName: string;
  restaurantKind?: PlaceKind;
  /** For "Shu buyurtmani takrorlash"; an older backend omits both. */
  restaurantId?: string;
  reorder?: Array<{ productId: string; quantity: number; grams?: number; sumSom?: number }>;
  /** The restaurant's photo (relative URL) for the round logo; null/absent = none (an older backend omits it). */
  restaurantImageUrl?: string | null;
  /** The restaurant's phone, for "contact the restaurant" notes (null/absent on an older backend or when not set). */
  restaurantPhone?: string | null;
  items: Array<{ id?: string; productId?: string | null; packaging?: boolean; name: string; unitSom: number; quantity: number; subtotalSom: number; /** A weighed piece (its name says the weight). */ grams?: number | null; /** The dish's photo (absent from an older backend). */ imageUrl?: string | null }>;
  /** null/absent = no dish ran out. */
  shortage?: OrderShortage | null;
  foodTotalSom: number;
  /** The separate platform line: charged on top of the items, or shown crossed out (waived). Absent/null for other fee modes and older backends. */
  platformLine?: { chargedSom: number; waivedSom: number } | null;
  /** Menu value of the free units of a 1+1 promotion (those lines are priced 0); absent/0 = none. */
  promoDiscountSom?: number;
  /** onCardSom = the way was paid by card with the food; doorSom = what is left for the courier (after a changed address). Absent = at the door. */
  delivery: { feeSom: number | null; note: 'TAXI_TARIFF' | 'DS_COURIER'; payAtDoor?: boolean; onCardSom?: number; doorSom?: number };
  address: string;
  /** The courier was called to another place: the way costs delivery.feeSom now, oldFeeSom before. Absent from an older backend; null = never changed. */
  addressChange?: { at: string; oldFeeSom: number | null } | null;
  phone: string | null;
  isTest: boolean;
  payment: {
    status: string; amountSom: number; mode: 'MOCK' | 'REAL'; queued: boolean; instructions: PaymentInstructions | null;
    /** Absent from an older backend: card. */
    method?: PaymentMethod;
    /** Cash on delivery: dueSom is handed to the driver/courier; acceptBy = when the restaurant's answer is due (null once accepted). */
    cash?: { dueSom: number; foodSom?: number; deliveryFeeSom?: number; accepted: boolean; acceptBy: string | null } | null;
  } | null;
  prep: PrepClock;
  readyAt: string | null;
  /** arrivedAt: the operator reported the courier at the door (absent from an older backend). */
  taxi: { stage: string | null; companyName: string; arrivedAt?: string | null } | null;
  /** The restaurant and the door while the food is on its way: two fixed points, not a live position. */
  mapPoints?: { restaurant: MapPoint | null; customer: MapPoint | null } | null;
  /** DS Kuryer assignment details (absent on non-courier orders and older backends; name/phone appear once ASSIGNED). */
  courier?: CourierLiveInfo | null;
  /** The taxi service chosen at checkout; known before any dispatch exists. */
  taxiCompanyName?: string | null;
  deliveredAt: string | null;
  /** Walking delivery: what the customer allowed at checkout, and what the restaurant decided at "Tayyor" (absent from an older backend: taxi). */
  deliveryPreference?: 'TAXI' | 'WALK_OK' | 'PICKUP' | 'COURIER';
  deliveryMode?: 'TAXI' | 'SELF' | 'PICKUP' | 'COURIER';
  /** Pickup only: the restaurant's address, where the customer collects the order. */
  pickupAddress?: string | null;
  pickupPoint?: MapPoint | null;
  /** "Did you receive it?": open once the courier is reported at the door or the order delivered; a signal only. */
  receivedAt?: string | null;
  canConfirmReceived?: boolean;
  /** K8: the customer said "Yo‘q, olmadim" (the operator was alerted); absent from an older backend. */
  notReceivedAt?: string | null;
  canReportNotReceived?: boolean;
  /** When the payment was accepted (null until then): used to announce the acceptance once. */
  paidAt?: string | null;
  cancel: { allowed: boolean; kind: 'UNPAID' | 'REFUND_REQUEST' | null };
  /** Paid by card but the restaurant has not tapped "Qabul qildim" yet (cancellation is still open); absent from an older backend. */
  awaitingRestaurant?: boolean;
  restaurantAccepted?: boolean;
  refund: { status: string; hasReceipt: boolean } | null;
  /** The customer's own rating of the food, and whether it can still be given or changed (24 h after delivery). */
  rating?: { stars: number; reasons: string[]; note: string | null } | null;
  canRate?: boolean;
  rateUntil?: string | null;
}

export interface OrderSummary {
  restaurantKind?: PlaceKind;
  /** A dish ran out and the restaurant waits for the customer. */
  needsAnswer?: boolean;
  id: string;
  code: string;
  status: string;
  stage: CustomerStage;
  createdAt: string;
  restaurantName: string;
  /** For "Yana buyurtma berish": the restaurant and the dishes (with quantities) of this order; an older backend omits them. */
  restaurantId?: string;
  reorder?: Array<{ productId: string; quantity: number }>;
  restaurantImageUrl?: string | null;
  foodTotalSom: number;
  itemsCount: number;
  /** The first dishes of the order (name and quantity) and how many more there are; an older backend omits them. */
  itemsPreview?: Array<{ name: string; quantity: number }>;
  itemsMore?: number;
  method?: PaymentMethod;
  /** PICKUP = the customer collects it at the restaurant. An older backend omits it. */
  deliveryMode?: 'TAXI' | 'SELF' | 'PICKUP' | 'COURIER';
  deliveryFeeSom?: number | null;
  /** Stars given to the food (null = not rated) and whether the 24 h window is still open. */
  rating?: number | null;
  canRate?: boolean;
  rateUntil?: string | null;
  /** Optional so an older backend (without these list fields) still works. */
  serverNow?: string;
  prep?: PrepClock;
  taxi?: { stage: string | null; companyName: string } | null;
  courier?: { status: string; name: string | null; phone: string | null } | null;
}

/** `priceSom` is the restaurant's own menu price; the customer-facing price comes from pricing (lib/fee.ts). */
/**
 * A dish's packaging. `id` is the base packaging (dishes sharing it are counted together). `sizes` (absent = one unit of this packaging per
 * dish unit) means containers hold several portions (Bobosher 2026-11-28: 3 osh = 5 000, 6 osh = 10 000) and the app picks them like the server.
 */
export interface Packaging { id: string; name: string; priceSom: number; sizes?: Array<{ id: string; name: string; priceSom: number; capacity: number; /** The container's icon; null/absent = none. */ imageUrl?: string | null }> }
/** How much of a weighed good was asked: grams (by 'g') or a sum (by 's'). Its cart line is one piece: quantity 1, priceSom = the price of the piece. */
export interface LineWeight { by: 'g' | 's'; value: number; kgSom: number; minGrams: number }
export interface CartLine { weight?: LineWeight; productId: string; name: string; priceSom: number; quantity: number; packaging?: Packaging | null; /** What the dish is (e.g. what a set contains) and its earlier price: display only, filled from the menu. */ description?: string | null; oldPriceSom?: number | null; /** The dish's photo (undefined = a cart saved before photos were kept: read from the menu once). */ imageUrl?: string | null }
export interface CartState { restaurantId: string | null; restaurantName: string | null; restaurantKind?: PlaceKind; lines: CartLine[]; pricing?: PublicPricing; /** 1+1 offers of the cart's restaurant (from its menu). */ promos?: Array<{ id: string; maxFreePerOrder: number | null; productIds: string[] }> }

/** Support chat (the customer's side; the admins answer in Telegram). `lastFrom` tells whose message is newest. */
export type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
export interface TicketSummary {
  /** orderId null = a general question about no order (orderCode and restaurantName are then empty). */
  id: string; number: number; orderId: string | null; orderCode: string; restaurantName: string; status: TicketStatus;
  createdAt: string; lastAt: string; lastFrom: 'CUSTOMER' | 'ADMIN'; lastText: string; unread: boolean;
}
export interface TicketThread {
  ticket: { id: string; number: number; orderId: string | null; orderCode: string; restaurantName: string; status: TicketStatus; createdAt: string };
  messages: Array<{ id: string; from: 'CUSTOMER' | 'ADMIN'; text: string; at: string }>;
}

/** Conversations with restaurants about the food. The restaurant does not see who writes. */
export interface FeedbackChat {
  id: string; status: 'OPEN' | 'MOVED' | 'CLOSED'; restaurantId: string; restaurantName: string; restaurantKind?: PlaceKind; orderId: string | null; orderCode: string | null;
  lastText: string; lastFrom: 'CUSTOMER' | 'RESTAURANT'; lastAt: string; unread: number;
}
export interface FeedbackOptions {
  /** Delivered in the last three days; chatId = already being talked about. */
  orders: Array<{ id: string; code: string; restaurantName: string; restaurantKind?: PlaceKind; deliveredAt: string; items: string; chatId: string | null }>;
  restaurants: Array<{ id: string; name: string; kind?: PlaceKind; chatId: string | null }>;
}
export interface FeedbackThread {
  /** ticketId = the DS conversation this one was passed on to. */
  chat: { id: string; status: 'OPEN' | 'MOVED' | 'CLOSED'; restaurantName: string; restaurantKind?: PlaceKind; orderId: string | null; orderCode: string | null; ticketId: string | null };
  messages: Array<{ id: string; from: 'CUSTOMER' | 'RESTAURANT'; text: string; at: string; seen: boolean }>;
}

export type LinkState = 'CREATED' | 'BOT_BOUND' | 'BOT_CONFIRMED' | 'COMPLETED' | 'CANCELLED' | 'EXPIRED';
export interface LinkStatus {
  id: string;
  status: LinkState;
  expiresAt: string;
  /** Present only after the Telegram user confirmed in the bot. */
  telegram?: { name: string | null; username: string | null } | null;
  existingAccount?: boolean;
}

/** An order put together by the administrator after a phone call: it exists only after the customer says yes. */
export interface PreparedOrder {
  id: string; restaurantName: string; restaurantKind: PlaceKind; lines: Array<{ name: string; quantity: number; subtotalSom: number }>;
  totalSom: number; deliveryFeeSom: number | null; delivery: 'COURIER' | 'TAXI' | 'WALK_OK' | 'PICKUP'; address: string | null; expiresAt: string;
}
