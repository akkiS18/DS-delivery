package com.dsdelivery.restaurant

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.result.contract.ActivityResultContracts
import com.dsdelivery.restaurant.data.notify.AppForeground
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.dsdelivery.restaurant.data.alarm.AlarmNotifier
import com.dsdelivery.restaurant.data.auth.SessionState
import com.dsdelivery.restaurant.data.chat.ChatTarget
import com.dsdelivery.restaurant.ui.navigation.Screen
import com.dsdelivery.restaurant.ui.screens.manager.LocalManagerCode
import com.dsdelivery.restaurant.ui.screens.manager.ManagerArea
import com.dsdelivery.restaurant.ui.screens.manager.run
import com.dsdelivery.restaurant.ui.screens.chat.ChatScreen
import com.dsdelivery.restaurant.ui.screens.chat.ChatTopic
import com.dsdelivery.restaurant.ui.screens.chat.ChatViewModel
import com.dsdelivery.restaurant.ui.screens.chat.ContactViewModel
import com.dsdelivery.restaurant.ui.screens.finance.FinanceViewModel
import com.dsdelivery.restaurant.ui.screens.manager.ManagerCodeHost
import com.dsdelivery.restaurant.ui.screens.manager.ManagerCodeViewModel
import com.dsdelivery.restaurant.ui.screens.ratings.RatingsViewModel
import com.dsdelivery.restaurant.ui.screens.reservations.ReservationsViewModel
import com.dsdelivery.restaurant.ui.screens.incoming.IncomingOrderHost
import com.dsdelivery.restaurant.ui.screens.login.LoginScreen
import com.dsdelivery.restaurant.ui.screens.login.LoginViewModel
import com.dsdelivery.restaurant.ui.screens.main.MainScreen
import com.dsdelivery.restaurant.ui.screens.menu.MenuScreen
import com.dsdelivery.restaurant.ui.screens.menu.MenuViewModel
import com.dsdelivery.restaurant.ui.screens.operations.OperationsViewModel
import com.dsdelivery.restaurant.ui.screens.orders.OrdersViewModel
import com.dsdelivery.restaurant.ui.screens.orders.detail.OrderDetailScreen
import com.dsdelivery.restaurant.ui.screens.orders.detail.OrderDetailViewModel
import com.dsdelivery.restaurant.ui.screens.products.ProductManagementScreen
import com.dsdelivery.restaurant.ui.screens.products.ProductManagementViewModel
import com.dsdelivery.restaurant.ui.screens.products.form.ProductFormScreen
import com.dsdelivery.restaurant.ui.screens.products.form.ProductFormViewModel
import com.dsdelivery.restaurant.ui.theme.DSRestaurantTheme

class MainActivity : ComponentActivity() {

    /** The alert of a new order opened the app: the full-screen page stands over whatever was open. */
    private var incoming by mutableStateOf(false)

    private fun takeIncomingRequest(intent: Intent?) {
        if (intent?.getBooleanExtra(AlarmNotifier.EXTRA_INCOMING, false) != true) return
        intent.removeExtra(AlarmNotifier.EXTRA_INCOMING)
        incoming = true
    }

    override fun onStart() {
        super.onStart()
        AppForeground.set(true)
        (application as RestaurantApp).alarm.refresh()
    }

    override fun onStop() {
        AppForeground.set(false)
        super.onStop()
    }

    /** A tapped chat notification: the navigation graph opens that conversation once. */
    private fun takeChatRequest(intent: Intent?) {
        val chatId = intent?.getStringExtra(AlarmNotifier.EXTRA_CHAT) ?: return
        intent.removeExtra(AlarmNotifier.EXTRA_CHAT)
        (application as RestaurantApp).chats.requestOpen(chatId)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        takeChatRequest(intent)
        takeIncomingRequest(intent)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) { takeChatRequest(intent); takeIncomingRequest(intent) }
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        }

        val app = application as RestaurantApp

        // Ask once for permission to show the "new order" notification (Android 13+). Without it the app still polls and
        // shows the in-app message and badge.
        if (Build.VERSION.SDK_INT >= 33) {
            registerForActivityResult(ActivityResultContracts.RequestPermission()) { }.launch(Manifest.permission.POST_NOTIFICATIONS)
        }

        setContent {
            DSRestaurantTheme {
                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = MaterialTheme.colorScheme.background
                ) {
                    val manager: ManagerCodeViewModel = viewModel(
                        factory = object : ViewModelProvider.Factory {
                            @Suppress("UNCHECKED_CAST")
                            override fun <T : ViewModel> create(modelClass: Class<T>): T = ManagerCodeViewModel(app.repository) as T
                        }
                    )
                    var openOrder by remember { mutableStateOf<String?>(null) }
                    ManagerCodeHost(manager) { RestaurantNavGraph(app = app, openOrder = openOrder, onOrderOpened = { openOrder = null }) }
                    IncomingOrderHost(incoming, app.alarm.watcher, app.repository, onOpenOrder = { openOrder = it }, onClose = { incoming = false })
                }
            }
        }
    }
}

/** Set on the main screen's entry by the dish form: the id of the dish to take off the menu. */
private const val DELETE_DISH = "deleteDish"

@Composable
fun RestaurantNavGraph(
    app: RestaurantApp,
    modifier: Modifier = Modifier,
    /** An order chosen on the full-screen page. */
    openOrder: String? = null,
    onOrderOpened: () -> Unit = {}
) {
    val navController = rememberNavController()

    // A 401 on any protected call clears the session (AuthInterceptor). Send the user back to
    // login instead of leaving a dead screen; the public demo menu does not need a session.
    val sessionState by app.repository.sessionState.collectAsState()
    LaunchedEffect(sessionState) {
        if (sessionState is SessionState.LoggedOut) {
            val route = navController.currentDestination?.route
            if (route != null && route != Screen.Login.route && route != Screen.Menu.route) {
                navController.navigate(Screen.Login.route) {
                    popUpTo(0) { inclusive = true }
                    launchSingleTop = true
                }
            }
        }
    }

    val openChat by app.chats.openRequest.collectAsState()
    LaunchedEffect(openChat, sessionState) {
        val id = openChat ?: return@LaunchedEffect
        if (sessionState !is SessionState.LoggedIn || navController.currentDestination?.route == Screen.Login.route) return@LaunchedEffect
        app.chats.requestOpen(null)
        navController.navigate(Screen.Chat.existing(id))
    }

    LaunchedEffect(openOrder) {
        val id = openOrder ?: return@LaunchedEffect
        onOrderOpened()
        if (sessionState is SessionState.LoggedIn) navController.navigate(Screen.OrderDetail.createRoute(id))
    }

    // A saved session opens the orders screen at once (no login/"Yuklanmoqda" screen in between). The server still checks it:
    // a 401 on the first call clears the session and the effect above sends the user to login.
    val startRoute = remember {
        (app.repository.sessionState.value as? SessionState.LoggedIn)?.restaurant?.slug
            ?.let { Screen.Main.createRoute(it) } ?: Screen.Login.route
    }

    NavHost(
        navController = navController,
        startDestination = startRoute,
        modifier = modifier
    ) {
        composable(Screen.Login.route) {
            val loginViewModel: LoginViewModel = viewModel(
                factory = object : ViewModelProvider.Factory {
                    @Suppress("UNCHECKED_CAST")
                    override fun <T : ViewModel> create(modelClass: Class<T>): T {
                        return LoginViewModel(
                            apiConfig = app.apiConfig,
                            repository = app.repository
                        ) as T
                    }
                }
            )

            LoginScreen(
                viewModel = loginViewModel,
                onNavigateToManagement = { slug ->
                    navController.navigate(Screen.Main.createRoute(slug)) {
                        popUpTo(Screen.Login.route) { inclusive = true }
                    }
                },
                onNavigateToDemoMenu = { slug ->
                    navController.navigate(Screen.Menu.createRoute(slug))
                }
            )
        }

        composable(
            route = Screen.Main.route,
            arguments = listOf(
                navArgument("slug") {
                    type = NavType.StringType
                    defaultValue = "demo-restoran"
                }
            )
        ) { backStackEntry ->
            val slug = backStackEntry.arguments?.getString("slug") ?: "demo-restoran"

            val ordersViewModel: OrdersViewModel = viewModel(
                key = "OrdersViewModel_$slug",
                factory = object : ViewModelProvider.Factory {
                    @Suppress("UNCHECKED_CAST")
                    override fun <T : ViewModel> create(modelClass: Class<T>): T {
                        return OrdersViewModel(app.repository, app.network.reconnected) as T
                    }
                }
            )

            val managementViewModel: ProductManagementViewModel = viewModel(
                key = "ProductManagementViewModel_$slug",
                factory = object : ViewModelProvider.Factory {
                    @Suppress("UNCHECKED_CAST")
                    override fun <T : ViewModel> create(modelClass: Class<T>): T {
                        return ProductManagementViewModel(
                            slug = slug,
                            repository = app.repository
                        ) as T
                    }
                }
            )

            val financeViewModel: FinanceViewModel = viewModel(
                key = "FinanceViewModel_$slug",
                factory = object : ViewModelProvider.Factory {
                    @Suppress("UNCHECKED_CAST")
                    override fun <T : ViewModel> create(modelClass: Class<T>): T {
                        return FinanceViewModel(app.repository) as T
                    }
                }
            )

            val ratingsViewModel: RatingsViewModel = viewModel(
                key = "RatingsViewModel_$slug",
                factory = object : ViewModelProvider.Factory {
                    @Suppress("UNCHECKED_CAST")
                    override fun <T : ViewModel> create(modelClass: Class<T>): T {
                        return RatingsViewModel(app.repository) as T
                    }
                }
            )

            val reservationsViewModel: ReservationsViewModel = viewModel(
                key = "ReservationsViewModel_$slug",
                factory = object : ViewModelProvider.Factory {
                    @Suppress("UNCHECKED_CAST")
                    override fun <T : ViewModel> create(modelClass: Class<T>): T {
                        return ReservationsViewModel(app.repository) as T
                    }
                }
            )

            val operationsViewModel: OperationsViewModel = viewModel(
                key = "OperationsViewModel_$slug",
                factory = object : ViewModelProvider.Factory {
                    @Suppress("UNCHECKED_CAST")
                    override fun <T : ViewModel> create(modelClass: Class<T>): T {
                        return OperationsViewModel(
                            repository = app.repository,
                            apiConfig = app.apiConfig
                        ) as T
                    }
                }
            )

            val contactViewModel: ContactViewModel = viewModel(factory = object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T = ContactViewModel(app.repository, app.chats) as T
            })
            // "Menyudan olib tashlash" in the dish form comes back here: the menu asks for the manager code and for confirmation.
            val manager = LocalManagerCode.current
            val deleteDish by backStackEntry.savedStateHandle.getStateFlow<String?>(DELETE_DISH, null).collectAsState()
            LaunchedEffect(deleteDish) {
                val id = deleteDish ?: return@LaunchedEffect
                backStackEntry.savedStateHandle[DELETE_DISH] = null
                managementViewModel.uiState.value.products.firstOrNull { it.id == id }?.let { dish -> manager.run(ManagerArea.DELETE) { managementViewModel.setProductToDelete(dish) } }
            }

            MainScreen(
                chats = app.chats,
                restaurantSlug = slug,
                contactViewModel = contactViewModel,
                onOpenChat = { id -> navController.navigate(if (id == null) Screen.Chat.support() else Screen.Chat.existing(id)) },
                ordersViewModel = ordersViewModel,
                productManagementViewModel = managementViewModel,
                financeViewModel = financeViewModel,
                ratingsViewModel = ratingsViewModel,
                reservationsViewModel = reservationsViewModel,
                operationsViewModel = operationsViewModel,
                onNavigateToOrderDetail = { orderId ->
                    navController.navigate(Screen.OrderDetail.createRoute(orderId))
                },
                onNavigateToCreateProduct = {
                    navController.navigate(Screen.ProductForm.createNewRoute(slug))
                },
                onNavigateToEditProduct = { productId ->
                    navController.navigate(Screen.ProductForm.createEditRoute(slug, productId))
                },
                onLoggedOut = {
                    navController.navigate(Screen.Login.route) {
                        popUpTo(0) { inclusive = true }
                    }
                }
            )
        }

        composable(
            route = Screen.OrderDetail.route,
            arguments = listOf(
                navArgument("orderId") {
                    type = NavType.StringType
                }
            )
        ) { backStackEntry ->
            val orderId = backStackEntry.arguments?.getString("orderId") ?: ""

            val orderDetailViewModel: OrderDetailViewModel = viewModel(
                key = "OrderDetailViewModel_$orderId",
                factory = object : ViewModelProvider.Factory {
                    @Suppress("UNCHECKED_CAST")
                    override fun <T : ViewModel> create(modelClass: Class<T>): T {
                        return OrderDetailViewModel(
                            orderId = orderId,
                            repository = app.repository
                        ) as T
                    }
                }
            )

            OrderDetailScreen(
                viewModel = orderDetailViewModel,
                supportPhone = app.chats.supportPhone,
                onHelp = { code, topic -> navController.navigate(Screen.Chat.aboutOrder(orderId, code, topic.name)) },
                onNavigateBack = {
                    navController.popBackStack()
                }
            )
        }

        composable(
            route = Screen.Chat.route,
            arguments = listOf("chatId", "orderId", "code", "topic").map { name -> navArgument(name) { type = NavType.StringType; nullable = true; defaultValue = null } }
        ) { entry ->
            val target = ChatTarget(chatId = entry.arguments?.getString("chatId"), orderId = entry.arguments?.getString("orderId"))
            val chatViewModel: ChatViewModel = viewModel(factory = object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T = ChatViewModel(target, app.repository, app.chats) as T
            })
            ChatScreen(
                viewModel = chatViewModel, center = app.chats, orderCode = entry.arguments?.getString("code"), orderId = target.orderId,
                topic = ChatTopic.entries.firstOrNull { it.name == entry.arguments?.getString("topic") },
                onBack = { navController.popBackStack() },
                onOpenOrder = { id -> navController.navigate(Screen.OrderDetail.createRoute(id)) { launchSingleTop = true } }
            )
        }

        composable(
            route = Screen.Menu.route,
            arguments = listOf(
                navArgument("slug") {
                    type = NavType.StringType
                    defaultValue = "demo-restoran"
                }
            )
        ) { backStackEntry ->
            val slug = backStackEntry.arguments?.getString("slug") ?: "demo-restoran"

            val menuViewModel: MenuViewModel = viewModel(
                key = "MenuViewModel_$slug",
                factory = object : ViewModelProvider.Factory {
                    @Suppress("UNCHECKED_CAST")
                    override fun <T : ViewModel> create(modelClass: Class<T>): T {
                        return MenuViewModel(
                            slug = slug,
                            repository = app.repository,
                            apiConfig = app.apiConfig
                        ) as T
                    }
                }
            )

            MenuScreen(
                viewModel = menuViewModel,
                onNavigateBack = {
                    navController.popBackStack()
                },
                onNavigateToManagement = {
                    navController.navigate(Screen.Main.createRoute(slug))
                },
                onNavigateToEditProduct = { productId ->
                    navController.navigate(Screen.ProductForm.createEditRoute(slug, productId))
                }
            )
        }

        composable(
            route = Screen.ProductManagement.route,
            arguments = listOf(
                navArgument("slug") {
                    type = NavType.StringType
                    defaultValue = "demo-restoran"
                }
            )
        ) { backStackEntry ->
            val slug = backStackEntry.arguments?.getString("slug") ?: "demo-restoran"

            val managementViewModel: ProductManagementViewModel = viewModel(
                key = "ProductManagementViewModel_$slug",
                factory = object : ViewModelProvider.Factory {
                    @Suppress("UNCHECKED_CAST")
                    override fun <T : ViewModel> create(modelClass: Class<T>): T {
                        return ProductManagementViewModel(
                            slug = slug,
                            repository = app.repository
                        ) as T
                    }
                }
            )

            ProductManagementScreen(
                viewModel = managementViewModel,
                onNavigateBack = {
                    navController.popBackStack()
                },
                onNavigateToCreateProduct = {
                    navController.navigate(Screen.ProductForm.createNewRoute(slug))
                },
                onNavigateToEditProduct = { productId ->
                    navController.navigate(Screen.ProductForm.createEditRoute(slug, productId))
                },
                onLoggedOut = {
                    navController.navigate(Screen.Login.route) {
                        popUpTo(0) { inclusive = true }
                    }
                }
            )
        }

        composable(
            route = Screen.ProductForm.route,
            arguments = listOf(
                navArgument("slug") {
                    type = NavType.StringType
                    defaultValue = "demo-restoran"
                },
                navArgument("productId") {
                    type = NavType.StringType
                    nullable = true
                    defaultValue = null
                }
            )
        ) { backStackEntry ->
            val slug = backStackEntry.arguments?.getString("slug") ?: "demo-restoran"
            val productId = backStackEntry.arguments?.getString("productId")

            val formViewModel: ProductFormViewModel = viewModel(
                key = "ProductFormViewModel_${slug}_${productId ?: "new"}",
                factory = object : ViewModelProvider.Factory {
                    @Suppress("UNCHECKED_CAST")
                    override fun <T : ViewModel> create(modelClass: Class<T>): T {
                        return ProductFormViewModel(
                            slug = slug,
                            productId = productId,
                            repository = app.repository
                        ) as T
                    }
                }
            )

            ProductFormScreen(
                viewModel = formViewModel,
                onDelete = {
                    productId?.let { navController.previousBackStackEntry?.savedStateHandle?.set(DELETE_DISH, it) }
                    navController.popBackStack()
                },
                onNavigateBack = {
                    navController.popBackStack()
                }
            )
        }
    }
}
