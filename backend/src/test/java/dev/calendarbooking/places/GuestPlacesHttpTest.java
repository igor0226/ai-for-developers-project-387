package dev.calendarbooking.places;

import static com.jayway.jsonpath.JsonPath.read;
import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import dev.calendarbooking.places.FakeMapboxServer.Reply;
import dev.calendarbooking.places.FakeMapboxServer.TestPlace;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"mapbox.access-token=test-mapbox-token", "mapbox.timeout-ms=350"})
class GuestPlacesHttpTest {

    private static final FakeMapboxServer MAPBOX = new FakeMapboxServer();
    private final HttpClient httpClient = HttpClient.newHttpClient();

    @Value("${local.server.port}")
    private int port;

    @DynamicPropertySource
    static void mapboxProperties(DynamicPropertyRegistry registry) {
        registry.add("mapbox.base-url", MAPBOX::baseUrl);
    }

    @AfterAll
    static void stopFakeMapbox() {
        MAPBOX.stop();
    }

    @BeforeEach
    void resetFakeMapbox() {
        MAPBOX.reset();
    }

    @Test
    void returnsNearestPlacesWithinTwoKilometresDeduplicatedSortedAndLimitedToTen()
            throws Exception {
        MAPBOX.setCategoryReply(
                "cafe",
                Reply.json(
                        FakeMapboxServer.features(
                                List.of(
                                        new TestPlace(
                                                "cafe-near",
                                                "Near cafe",
                                                "1 Main St",
                                                null,
                                                0.001,
                                                0),
                                        new TestPlace(
                                                "duplicate",
                                                "Dup cafe",
                                                null,
                                                "Dup district",
                                                0.002,
                                                0),
                                        new TestPlace(
                                                "cafe-far", "Far cafe", null, null, 0.018, 0)))));
        MAPBOX.setCategoryReply(
                "park",
                Reply.json(
                        FakeMapboxServer.features(
                                List.of(
                                        new TestPlace(
                                                "park-3", "Park 3", "Park address", null, 0.003, 0),
                                        new TestPlace("park-4", "Park 4", " ", "", 0.004, 0),
                                        new TestPlace(
                                                "park-5",
                                                "Park 5",
                                                null,
                                                "Park district",
                                                0.005,
                                                0),
                                        new TestPlace("park-6", "Park 6", null, null, 0.006, 0),
                                        new TestPlace("park-7", "Park 7", null, null, 0.007, 0),
                                        new TestPlace("park-8", "Park 8", null, null, 0.008, 0),
                                        new TestPlace("park-9", "Park 9", null, null, 0.009, 0),
                                        new TestPlace("park-10", "Park 10", null, null, 0.010, 0),
                                        new TestPlace("park-11", "Park 11", null, null, 0.011, 0),
                                        new TestPlace(
                                                "park-12", "Park 12", null, null, 0.012, 0)))));
        MAPBOX.setCategoryReply(
                "restaurant",
                Reply.json(
                        FakeMapboxServer.features(
                                List.of(
                                        new TestPlace(
                                                "restaurant-1",
                                                "Restaurant 1",
                                                null,
                                                null,
                                                0.0015,
                                                0),
                                        new TestPlace(
                                                "duplicate",
                                                "Dup restaurant",
                                                null,
                                                null,
                                                0.002,
                                                0),
                                        new TestPlace(
                                                "restaurant-far",
                                                "Far restaurant",
                                                null,
                                                null,
                                                0.03,
                                                0)))));
        MAPBOX.setCategoryReply(
                "beach",
                Reply.json(
                        FakeMapboxServer.features(
                                List.of(
                                        new TestPlace(
                                                "beach-2",
                                                "Beach 2",
                                                "Coast road",
                                                null,
                                                0,
                                                0.001)))));
        MAPBOX.setReverseReply(
                Reply.json(FakeMapboxServer.reverse("Москва", "Московская область")));

        HttpResponse<String> response = getPlaces("longitude=0&latitude=0");

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat((String) read(response.body(), "$.areaName")).isEqualTo("Москва");

        List<String> ids = JsonPath.read(response.body(), "$.places[*].id");
        assertThat(ids)
                .containsExactly(
                        "beach-2",
                        "cafe-near",
                        "restaurant-1",
                        "duplicate",
                        "park-3",
                        "park-4",
                        "park-5",
                        "park-6",
                        "park-7",
                        "park-8");
        List<String> types = JsonPath.read(response.body(), "$.places[*].type");
        assertThat(types)
                .containsExactly(
                        "beach",
                        "cafe",
                        "restaurant",
                        "cafe",
                        "park",
                        "park",
                        "park",
                        "park",
                        "park",
                        "park");
        List<Number> distances = JsonPath.read(response.body(), "$.places[*].distanceMeters");
        assertThat(distances).extracting(Number::intValue).isSorted();
        assertThat(JsonPath.<Number>read(response.body(), "$.places[0].distanceMeters").intValue())
                .isEqualTo(111);
        assertThat(JsonPath.<String>read(response.body(), "$.places[0].address"))
                .isEqualTo("Coast road");
        assertThat(JsonPath.<String>read(response.body(), "$.places[3].address"))
                .isEqualTo("Dup district");
        assertThat(JsonPath.<Map<String, Object>>read(response.body(), "$.places[4]"))
                .containsEntry("address", "Park address");
        assertThat(JsonPath.<Map<String, Object>>read(response.body(), "$.places[5]"))
                .doesNotContainKey("address");
        assertThat(JsonPath.<String>read(response.body(), "$.places[6].address"))
                .isEqualTo("Park district");

        List<URI> requests = MAPBOX.requests();
        assertThat(requests)
                .extracting(URI::getPath)
                .contains(
                        "/search/searchbox/v1/category/cafe",
                        "/search/searchbox/v1/category/park",
                        "/search/searchbox/v1/category/restaurant",
                        "/search/searchbox/v1/category/beach",
                        "/search/searchbox/v1/reverse");
        assertThat(requests)
                .filteredOn(uri -> uri.getPath().contains("/category/"))
                .allSatisfy(uri -> {
                    String query = uri.getQuery();
                    assertThat(query).contains("access_token=test-mapbox-token");
                    assertThat(query).contains("proximity=0.0,0.0");
                });
        URI reverseRequest =
                requests.stream()
                        .filter(uri -> uri.getPath().endsWith("/reverse"))
                        .findFirst()
                        .orElseThrow();
        assertThat(reverseRequest.getQuery())
                .contains("access_token=test-mapbox-token", "language=ru");
    }

    @Test
    void failedCategoryDoesNotHideOtherCategoriesAndEmptySuccessStillReturnsOk() throws Exception {
        MAPBOX.setCategoryReply("cafe", Reply.failure());
        MAPBOX.setCategoryReply(
                "park",
                Reply.json(
                        FakeMapboxServer.features(
                                List.of(new TestPlace("park-1", "Park 1", null, null, 0, 0.001)))));
        MAPBOX.setCategoryReply("restaurant", Reply.failure());
        MAPBOX.setCategoryReply("beach", Reply.failure());

        HttpResponse<String> partial = getPlaces("longitude=0&latitude=0");

        assertThat(partial.statusCode()).isEqualTo(200);
        assertThat(JsonPath.<List<String>>read(partial.body(), "$.places[*].id"))
                .containsExactly("park-1");

        MAPBOX.setCategoryReply("park", Reply.json(FakeMapboxServer.features(List.of())));
        HttpResponse<String> empty = getPlaces("longitude=0&latitude=0");

        assertThat(empty.statusCode()).isEqualTo(200);
        assertThat(JsonPath.<List<String>>read(empty.body(), "$.places")).isEmpty();
    }

    @Test
    void allFailedCategoriesReturn502WithUpstreamCode() throws Exception {
        MAPBOX.setAllCategoryReplies(Reply.failure());

        HttpResponse<String> response = getPlaces("longitude=0&latitude=0");

        assertThat(response.statusCode()).isEqualTo(502);
        assertThat(response.body()).contains("\"code\":\"PLACES_UPSTREAM_ERROR\"");
    }

    @Test
    void slowUpstreamRequestsReturn502AfterTimeout() throws Exception {
        MAPBOX.setAllCategoryReplies(Reply.delayed(2_000));

        long startedAt = System.nanoTime();
        HttpResponse<String> response = getPlaces("longitude=0&latitude=0");
        long elapsedMillis = (System.nanoTime() - startedAt) / 1_000_000;

        assertThat(response.statusCode()).isEqualTo(502);
        assertThat(response.body()).contains("\"code\":\"PLACES_UPSTREAM_ERROR\"");
        assertThat(elapsedMillis).isLessThan(1_500);
    }

    @Test
    void reverseGeocodingFallsBackToRegionWhenPlaceIsMissing() throws Exception {
        MAPBOX.setCategoryReply(
                "cafe",
                Reply.json(
                        FakeMapboxServer.features(
                                List.of(new TestPlace("cafe-1", "Cafe", null, null, 0, 0.001)))));
        MAPBOX.setReverseReply(Reply.json(FakeMapboxServer.reverse(null, "Московская область")));

        HttpResponse<String> response = getPlaces("longitude=0&latitude=0");

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat((String) read(response.body(), "$.areaName")).isEqualTo("Московская область");
    }

    @Test
    void reverseGeocodingFailureReturnsPlacesWithoutAreaName() throws Exception {
        MAPBOX.setCategoryReply(
                "cafe",
                Reply.json(
                        FakeMapboxServer.features(
                                List.of(new TestPlace("cafe-1", "Cafe", null, null, 0, 0.001)))));
        MAPBOX.setReverseReply(Reply.failure());

        HttpResponse<String> response = getPlaces("longitude=0&latitude=0");

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(JsonPath.<List<String>>read(response.body(), "$.places[*].id"))
                .containsExactly("cafe-1");
        assertThat(JsonPath.<Map<String, Object>>read(response.body(), "$"))
                .doesNotContainKey("areaName");
    }

    @Test
    void slowReverseGeocodingDoesNotBlockFoundPlaces() throws Exception {
        MAPBOX.setCategoryReply(
                "cafe",
                Reply.json(
                        FakeMapboxServer.features(
                                List.of(new TestPlace("cafe-1", "Cafe", null, null, 0, 0.001)))));
        MAPBOX.setReverseReply(Reply.delayed(2_000));

        HttpResponse<String> response = getPlaces("longitude=0&latitude=0");

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(JsonPath.<List<String>>read(response.body(), "$.places[*].id"))
                .containsExactly("cafe-1");
        assertThat(JsonPath.<Map<String, Object>>read(response.body(), "$"))
                .doesNotContainKey("areaName");
    }

    @Test
    void missingAreaNameIsOmittedWhenReverseGeocodingHasNeitherPlaceNorRegion() throws Exception {
        MAPBOX.setCategoryReply(
                "beach",
                Reply.json(
                        FakeMapboxServer.features(
                                List.of(new TestPlace("beach-1", "Beach", null, null, 0, 0.001)))));

        HttpResponse<String> response = getPlaces("longitude=0&latitude=0");

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(JsonPath.<Map<String, Object>>read(response.body(), "$"))
                .doesNotContainKey("areaName");
        assertThat(JsonPath.<List<String>>read(response.body(), "$.places[*].id"))
                .containsExactly("beach-1");
    }

    @ParameterizedTest
    @ValueSource(
            strings = {
                "",
                "?longitude=abc&latitude=0",
                "?longitude=0&latitude=abc",
                "?longitude=181&latitude=0",
                "?longitude=-181&latitude=0",
                "?longitude=0&latitude=91",
                "?longitude=0&latitude=-91",
                "?longitude=NaN&latitude=0",
                "?longitude=0&latitude=Infinity",
                "?longitude=0"
            })
    void rejectsMissingOrInvalidCoordinatesWithInvalidRequest(String query) throws Exception {
        HttpResponse<String> response = getPlaces(query);

        assertThat(response.statusCode()).isEqualTo(400);
        assertThat(response.body()).contains("\"code\":\"INVALID_REQUEST\"");
    }

    private HttpResponse<String> getPlaces(String query) throws Exception {
        String normalizedQuery = query.isEmpty() || query.startsWith("?") ? query : "?" + query;
        HttpRequest request =
                HttpRequest.newBuilder(
                                URI.create(
                                        "http://127.0.0.1:"
                                                + port
                                                + "/api/v1/guest/places"
                                                + normalizedQuery))
                        .GET()
                        .build();
        return httpClient.send(request, HttpResponse.BodyHandlers.ofString());
    }
}
