package com.dsdelivery.admin.data

/**
 * Process-wide in-memory cache of the latest fetched screen payloads and slide preview images.
 * Switching tabs or sub-sections shows the cached data immediately while a background refresh runs;
 * [clear] is invoked on sign-out so no account data survives across sessions.
 */
class UiCache {
    @Volatile var today: TodayDto? = null
    @Volatile var courierBoard: CourierBoardResponse? = null
    @Volatile var zoneBoard: ZoneBoardResponse? = null
    @Volatile var restaurantPoints: List<RestaurantPointDto>? = null
    @Volatile var couriers: CouriersResponse? = null
    @Volatile var courierDeliveries: CourierDeliveriesResponse? = null
    @Volatile var courierMoney: CourierMoneyResponse? = null
    @Volatile var courierSettings: CourierSettingsDto? = null
    @Volatile var money: MoneyResponse? = null
    @Volatile var payouts: PayoutsResponse? = null
    @Volatile var refunds: RefundsResponse? = null
    @Volatile var commission: List<StatementDto>? = null
    @Volatile var cards: CardsResponse? = null
    @Volatile var pool: PoolResponse? = null
    @Volatile var tickets: InboxResponse? = null
    @Volatile var restaurantChats: List<RestaurantChatRowDto>? = null
    @Volatile var restaurants: List<AdminRestaurantDto>? = null
    @Volatile var taxiProblems: List<ProblemRowDto>? = null
    @Volatile var taxiCompanies: List<CompanyRowDto>? = null
    @Volatile var customersDefault: List<CustomerRowDto>? = null
    @Volatile var promo: PromoOverviewDto? = null
    @Volatile var landmarks: LandmarksResponse? = null
    @Volatile var settings: SettingsDto? = null
    @Volatile var ratings: RatingsDto? = null

    private val lock = Any()
    private val statsByDays = HashMap<Int, CourierStatsResponse>()
    private val slideImages = object : LinkedHashMap<String, ByteArray>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, ByteArray>?): Boolean =
            size > MAX_SLIDE_IMAGES
    }

    fun courierStats(days: Int): CourierStatsResponse? = synchronized(lock) { statsByDays[days] }

    fun putCourierStats(days: Int, data: CourierStatsResponse) {
        synchronized(lock) { statsByDays[days] = data }
    }

    fun slideImage(key: String): ByteArray? = synchronized(lock) { slideImages[key] }

    fun putSlideImage(key: String, bytes: ByteArray) {
        synchronized(lock) { slideImages[key] = bytes }
    }

    fun clear() {
        today = null
        courierBoard = null
        zoneBoard = null
        restaurantPoints = null
        couriers = null
        courierDeliveries = null
        courierMoney = null
        courierSettings = null
        money = null
        payouts = null
        refunds = null
        commission = null
        cards = null
        pool = null
        tickets = null
        restaurantChats = null
        restaurants = null
        taxiProblems = null
        taxiCompanies = null
        customersDefault = null
        promo = null
        landmarks = null
        settings = null
        ratings = null
        synchronized(lock) {
            statsByDays.clear()
            slideImages.clear()
        }
    }

    internal companion object {
        const val MAX_SLIDE_IMAGES = 16
    }
}
