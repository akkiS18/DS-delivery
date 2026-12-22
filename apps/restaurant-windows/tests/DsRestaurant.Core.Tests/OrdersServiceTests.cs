using System.Net;
using DsRestaurant.Core.Api;
using DsRestaurant.Core.Orders;
using FluentAssertions;
using RichardSzalay.MockHttp;
using Xunit;

namespace DsRestaurant.Core.Tests;

public class OrdersServiceTests
{
    private const string BaseUrl = "https://api.sultonxoja.uz/";

    [Fact]
    public async Task AcceptOrder_SendsExpectedStatus_AndInvalidatesList()
    {
        var mockHttp = new MockHttpMessageHandler();
        mockHttp.When(HttpMethod.Post, $"{BaseUrl}api/v1/restaurant/orders/ord_101/accept")
            .WithContent("""{"prepMinutes":25,"expectedStatus":"WAITING_RESTAURANT"}""")
            .Respond(HttpStatusCode.OK, "application/json", "{}");

        var httpClient = mockHttp.ToHttpClient();
        var api = new RestaurantApi(httpClient, BaseUrl) { AccessToken = "valid-token" };
        var poller = new OrderPoller(api, new NewOrderAttention(), new TestAlarmSink());
        var ordersService = new OrdersService(api, poller);

        bool invalidated = false;
        ordersService.OnOrdersListInvalidated += () => invalidated = true;

        var result = await ordersService.AcceptOrderAsync("ord_101", 25, "WAITING_RESTAURANT");

        result.IsSuccess.Should().BeTrue();
        invalidated.Should().BeTrue();
    }

    [Fact]
    public async Task Action_Stale409_ReturnsUzbekError_AndInvalidatesList()
    {
        var mockHttp = new MockHttpMessageHandler();
        mockHttp.When(HttpMethod.Post, $"{BaseUrl}api/v1/restaurant/orders/ord_101/ready")
            .Respond(HttpStatusCode.Conflict, "application/json", """
            {
                "error": "STALE"
            }
            """);

        var httpClient = mockHttp.ToHttpClient();
        var api = new RestaurantApi(httpClient, BaseUrl) { AccessToken = "valid-token" };
        var poller = new OrderPoller(api, new NewOrderAttention(), new TestAlarmSink());
        var ordersService = new OrdersService(api, poller);

        bool invalidated = false;
        ordersService.OnOrdersListInvalidated += () => invalidated = true;

        var result = await ordersService.SetOrderReadyAsync("ord_101", delivery: null, "PREPARING");

        result.IsSuccess.Should().BeFalse();
        result.StatusCode.Should().Be(409);
        result.ErrorMessage.Should().Be("Buyurtma allaqachon o‘zgargan. Yangilandi.");
        invalidated.Should().BeTrue(); // Plan 4.2: After any 409 reload the order list!
    }

    [Fact]
    public async Task RejectOrder_SendsReasonAndExpectedStatus()
    {
        var mockHttp = new MockHttpMessageHandler();
        mockHttp.When(HttpMethod.Post, $"{BaseUrl}api/v1/restaurant/orders/ord_101/reject")
            .WithContent("""{"reason":"OUT_OF_STOCK","expectedStatus":"WAITING_RESTAURANT"}""")
            .Respond(HttpStatusCode.OK, "application/json", "{}");

        var httpClient = mockHttp.ToHttpClient();
        var api = new RestaurantApi(httpClient, BaseUrl) { AccessToken = "valid-token" };
        var poller = new OrderPoller(api, new NewOrderAttention(), new TestAlarmSink());
        var ordersService = new OrdersService(api, poller);

        var result = await ordersService.RejectOrderAsync("ord_101", "OUT_OF_STOCK", "WAITING_RESTAURANT");

        result.IsSuccess.Should().BeTrue();
    }

    [Fact]
    public async Task VerifyPayment_SendsConfirmReceivedTrue()
    {
        var mockHttp = new MockHttpMessageHandler();
        mockHttp.When(HttpMethod.Post, $"{BaseUrl}api/v1/restaurant/orders/ord_101/verify-payment")
            .WithContent("""{"confirmReceived":true,"expectedStatus":"PAYMENT_MATCHED_UNVERIFIED"}""")
            .Respond(HttpStatusCode.OK, "application/json", "{}");

        var httpClient = mockHttp.ToHttpClient();
        var api = new RestaurantApi(httpClient, BaseUrl) { AccessToken = "valid-token" };
        var poller = new OrderPoller(api, new NewOrderAttention(), new TestAlarmSink());
        var ordersService = new OrdersService(api, poller);

        var result = await ordersService.VerifyPaymentAsync("ord_101", true, "PAYMENT_MATCHED_UNVERIFIED");

        result.IsSuccess.Should().BeTrue();
    }

    [Fact]
    public async Task SetPickedUp_SendsPickedUpPost_AndInvalidatesList()
    {
        var mockHttp = new MockHttpMessageHandler();
        mockHttp.When(HttpMethod.Post, $"{BaseUrl}api/v1/restaurant/orders/ord_101/picked-up")
            .WithContent("""{"expectedStatus":"READY"}""")
            .Respond(HttpStatusCode.OK, "application/json", "{}");

        var httpClient = mockHttp.ToHttpClient();
        var api = new RestaurantApi(httpClient, BaseUrl) { AccessToken = "valid-token" };
        var poller = new OrderPoller(api, new NewOrderAttention(), new TestAlarmSink());
        var ordersService = new OrdersService(api, poller);

        bool invalidated = false;
        ordersService.OnOrdersListInvalidated += () => invalidated = true;

        var result = await ordersService.SetPickedUpAsync("ord_101", "READY");

        result.IsSuccess.Should().BeTrue();
        invalidated.Should().BeTrue();
    }

    [Fact]
    public async Task CancelOrder_SendsCleanReasonAndOptionalNoteSeparately()
    {
        var mockHttp = new MockHttpMessageHandler();
        mockHttp.When(HttpMethod.Post, $"{BaseUrl}api/v1/restaurant/orders/ord_101/cancel")
            .WithContent("""{"reason":"OUT_OF_STOCK","expectedStatus":"PREPARING","note":"Palov tugadi"}""")
            .Respond(HttpStatusCode.OK, "application/json", "{}");

        var httpClient = mockHttp.ToHttpClient();
        var api = new RestaurantApi(httpClient, BaseUrl) { AccessToken = "valid-token" };
        var poller = new OrderPoller(api, new NewOrderAttention(), new TestAlarmSink());
        var ordersService = new OrdersService(api, poller);

        var result = await ordersService.CancelOrderAsync("ord_101", "OUT_OF_STOCK", "PREPARING", "  Palov tugadi  ");

        result.IsSuccess.Should().BeTrue();
    }

    [Fact]
    public async Task GetOrdersHistory_423FinanceLocked_DoesNotTriggerSessionExpired()
    {
        var mockHttp = new MockHttpMessageHandler();
        mockHttp.When(HttpMethod.Get, $"{BaseUrl}api/v1/restaurant/orders?filter=history&limit=20")
            .Respond((HttpStatusCode)423, "application/json", """{"error":"FINANCE_LOCKED"}""");

        var httpClient = mockHttp.ToHttpClient();
        var api = new RestaurantApi(httpClient, BaseUrl) { AccessToken = "valid-token" };
        bool sessionExpired = false;
        api.OnSessionExpired += () => sessionExpired = true;

        var poller = new OrderPoller(api, new NewOrderAttention(), new TestAlarmSink());
        var ordersService = new OrdersService(api, poller);

        var result = await ordersService.GetOrdersAsync("history");

        result.IsSuccess.Should().BeFalse();
        result.StatusCode.Should().Be(423);
        result.ErrorCode.Should().Be("FINANCE_LOCKED");
        sessionExpired.Should().BeFalse();
    }

    [Fact]
    public async Task GetOrders_DeserializesCourierAndPickupFields()
    {
        var mockHttp = new MockHttpMessageHandler();
        mockHttp.When(HttpMethod.Get, $"{BaseUrl}api/v1/restaurant/orders?filter=ready&limit=20")
            .Respond("application/json", """
            {
                "orders": [
                    {
                        "id": "ord_1",
                        "code": "1042",
                        "status": "READY",
                        "totalSom": 85000,
                        "createdAt": "2026-12-08T10:00:00Z",
                        "delivery": {
                            "preference": "PICKUP",
                            "mode": "PICKUP",
                            "pickedUpAt": null
                        },
                        "allowedActions": ["PICKED_UP"]
                    },
                    {
                        "id": "ord_2",
                        "code": "1043",
                        "status": "READY",
                        "totalSom": 95000,
                        "createdAt": "2026-12-08T10:05:00Z",
                        "delivery": {
                            "preference": "TAXI",
                            "mode": "COURIER"
                        },
                        "courier": {
                            "status": "ASSIGNED",
                            "name": "Jasur",
                            "phone": "+998901234567",
                            "assignedAt": "2026-12-08T10:15:00Z"
                        },
                        "allowedActions": []
                    }
                ]
            }
            """);

        var httpClient = mockHttp.ToHttpClient();
        var api = new RestaurantApi(httpClient, BaseUrl) { AccessToken = "valid-token" };
        var poller = new OrderPoller(api, new NewOrderAttention(), new TestAlarmSink());
        var ordersService = new OrdersService(api, poller);

        var result = await ordersService.GetOrdersAsync("ready");

        result.IsSuccess.Should().BeTrue();
        result.Value!.Orders.Should().HaveCount(2);
        result.Value.Orders![0].Delivery!.Mode.Should().Be("PICKUP");
        result.Value.Orders[0].AllowedActions.Should().Contain("PICKED_UP");
        result.Value.Orders[1].Courier!.Status.Should().Be("ASSIGNED");
        result.Value.Orders[1].Courier!.Name.Should().Be("Jasur");
        result.Value.Orders[1].Courier!.Phone.Should().Be("+998901234567");
    }
}
