package dev.calendarbooking.places;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class GuestPlacesHttpTest {

    private static final FakeMapboxServer MAPBOX = FakeMapboxServer.start();
    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

    private final HttpClient httpClient = HttpClient.newHttpClient();

    @Value("${local.server.port}")
    private int port;

    @DynamicPropertySource
    static void mapboxProperties(DynamicPropertyRegistry registry) {
        registry.add("calendar.booking.mapbox.base-url", MAPBOX::baseUrl);
        registry.add("calendar.booking.mapbox.timeout", () -> "500ms");
        registry.add("MAPBOX_ACCESS_TOKEN", () -> "test-mapbox-token");
    }

    @BeforeEach
    void resetMapbox() {
        MAPBOX.reset();
    }

    @Test
    void returnsNearbyPlacesSortedFilteredDeduplicatedAndLimited() throws Exception {
        MAPBOX.stubCategory(
                "cafe",
                featureCollection(
                        feature("cafe-near", "Cafe Near", "1 Main St", "", 0.001, 0.0),
                        feature("shared-place", "Shared Cafe", "2 Main St", "", 0.002, 0.0),
                        feature("cafe-far", "Far Cafe", "10 Main St", "", 0.030, 0.0)));
        MAPBOX.stubCategory(
                "park",
                featureCollection(
                        feature("shared-place", "Shared Cafe", "2 Main St", "", 0.002, 0.0),
                        feature(
                                "park-near",
                                "Park Near",
                                "",
                                "Central Park, Testville",
                                0.003,
                                0.0),
                        feature("park-far", "Far Park", "", "Far Park, Testville", 0.020, 0.0)));
        MAPBOX.stubCategory(
                "restaurant",
                featureCollection(
                        feature("restaurant-near", "Restaurant Near", "", "", 0.004, 0.0)));
        MAPBOX.stubCategory("beach", featureCollection());
        MAPBOX.stubReverse(
                reverseFeatureCollection(
                        reverseFeature("region", "Test Oblast"),
                        reverseFeature("place", "Testville")));

        HttpResponse<String> response = getPlaces("0", "0");

        assertThat(response.statusCode()).isEqualTo(200);
        JsonNode body = OBJECT_MAPPER.readTree(response.body());
        assertThat(body.get("areaName").asText()).isEqualTo("Testville");
        JsonNode places = body.get("places");
        assertThat(places).hasSize(4);
        assertThat(places.findValuesAsString("id"))
                .containsExactly("cafe-near", "shared-place", "park-near", "restaurant-near");
        assertThat(places.findValuesAsString("type"))
                .containsExactly("cafe", "cafe", "park", "restaurant");

        JsonNode first = places.get(0);
        assertThat(first.get("name").asText()).isEqualTo("Cafe Near");
        assertThat(first.get("address").asText()).isEqualTo("1 Main St");
        assertThat(first.get("longitude").asDouble()).isEqualTo(0.0);
        assertThat(first.get("latitude").asDouble()).isEqualTo(0.001);
        assertThat(first.get("distanceMeters").asInt()).isEqualTo(111);

        JsonNode park = places.get(2);
        assertThat(park.get("address").asText()).isEqualTo("Central Park, Testville");
        assertThat(park.get("distanceMeters").asInt()).isEqualTo(334);
        assertThat(places.findValuesAsString("id")).doesNotContain("cafe-far", "park-far");
        assertThat(places.get(3).has("address")).isFalse();

        assertThat(MAPBOX.requests())
                .extracting(FakeMapboxServer.RequestRecord::path)
                .contains(
                        "/search/searchbox/v1/category/cafe",
                        "/search/searchbox/v1/category/park",
                        "/search/searchbox/v1/category/restaurant",
                        "/search/searchbox/v1/category/beach",
                        "/search/searchbox/v1/reverse");
        FakeMapboxServer.RequestRecord cafeRequest =
                MAPBOX.requests().stream()
                        .filter(request -> request.path().endsWith("/category/cafe"))
                        .findFirst()
                        .orElseThrow();
        assertThat(cafeRequest.query())
                .containsEntry("access_token", "test-mapbox-token")
                .containsEntry("proximity", "0.0,0.0")
                .containsEntry("language", "ru");
        FakeMapboxServer.RequestRecord reverseRequest =
                MAPBOX.requests().stream()
                        .filter(request -> request.path().endsWith("/reverse"))
                        .findFirst()
                        .orElseThrow();
        assertThat(reverseRequest.query())
                .containsEntry("access_token", "test-mapbox-token")
                .containsEntry("longitude", "0.0")
                .containsEntry("latitude", "0.0")
                .containsEntry("language", "ru");
    }

    @Test
    void limitsMergedResultsToTenNearestPlaces() throws Exception {
        List<String> cafeFeatures = new ArrayList<>();
        List<String> restaurantFeatures = new ArrayList<>();
        for (int index = 1; index <= 12; index++) {
            String feature =
                    feature(
                            "place-" + index,
                            "Place " + index,
                            "Address " + index,
                            "",
                            index * 0.001,
                            0.0);
            if (index % 2 == 0) {
                restaurantFeatures.add(feature);
            } else {
                cafeFeatures.add(feature);
            }
        }
        MAPBOX.stubCategory("cafe", featureCollection(cafeFeatures.toArray(String[]::new)));
        MAPBOX.stubCategory(
                "restaurant", featureCollection(restaurantFeatures.toArray(String[]::new)));

        HttpResponse<String> response = getPlaces("0", "0");

        assertThat(response.statusCode()).isEqualTo(200);
        JsonNode places = OBJECT_MAPPER.readTree(response.body()).get("places");
        assertThat(places).hasSize(10);
        List<String> ids = new ArrayList<>();
        places.forEach(place -> ids.add(place.get("id").asText()));
        assertThat(ids)
                .containsExactly(
                        "place-1",
                        "place-2",
                        "place-3",
                        "place-4",
                        "place-5",
                        "place-6",
                        "place-7",
                        "place-8",
                        "place-9",
                        "place-10");
    }

    @Test
    void searchesAllFourCategoriesInParallel() throws Exception {
        MAPBOX.requireParallelCategories(1000);
        MAPBOX.stubCategory(
                "cafe", featureCollection(feature("cafe", "Cafe", "1 St", "", 0.001, 0.0)));
        MAPBOX.stubCategory(
                "park", featureCollection(feature("park", "Park", "2 St", "", 0.002, 0.0)));
        MAPBOX.stubCategory(
                "restaurant",
                featureCollection(feature("restaurant", "Restaurant", "3 St", "", 0.003, 0.0)));
        MAPBOX.stubCategory(
                "beach", featureCollection(feature("beach", "Beach", "4 St", "", 0.004, 0.0)));

        HttpResponse<String> response = getPlaces("0", "0");

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(OBJECT_MAPPER.readTree(response.body()).get("places")).hasSize(4);
        assertThat(MAPBOX.requests())
                .extracting(FakeMapboxServer.RequestRecord::path)
                .contains(
                        "/search/searchbox/v1/category/cafe",
                        "/search/searchbox/v1/category/park",
                        "/search/searchbox/v1/category/restaurant",
                        "/search/searchbox/v1/category/beach");
    }

    @Test
    void keepsResultsWhenSomeCategoriesFail() throws Exception {
        MAPBOX.stubCategory("cafe", FakeMapboxServer.Stub.status(500, "{\"message\":\"boom\"}"));
        MAPBOX.stubCategory(
                "park", featureCollection(feature("park", "Park", "2 St", "", 0.001, 0.0)));
        MAPBOX.stubCategory("restaurant", FakeMapboxServer.Stub.status(503, "{}"));
        MAPBOX.stubCategory("beach", FakeMapboxServer.Stub.status(500, "{}"));

        HttpResponse<String> response = getPlaces("0", "0");

        assertThat(response.statusCode()).isEqualTo(200);
        JsonNode places = OBJECT_MAPPER.readTree(response.body()).get("places");
        assertThat(places).hasSize(1);
        assertThat(places.get(0).get("id").asText()).isEqualTo("park");
    }

    @Test
    void returnsOkWhenOnlySuccessfulCategoryIsEmpty() throws Exception {
        MAPBOX.stubCategory("cafe", FakeMapboxServer.EMPTY_FEATURE_COLLECTION);
        MAPBOX.stubCategory("park", FakeMapboxServer.Stub.status(500, "{}"));
        MAPBOX.stubCategory("restaurant", FakeMapboxServer.Stub.status(500, "{}"));
        MAPBOX.stubCategory("beach", FakeMapboxServer.Stub.status(500, "{}"));

        HttpResponse<String> response = getPlaces("0", "0");

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(OBJECT_MAPPER.readTree(response.body()).get("places")).isEmpty();
    }

    @Test
    void returnsBadGatewayWhenAllCategoriesFail() throws Exception {
        MAPBOX.stubAllCategories(FakeMapboxServer.Stub.status(500, "{\"message\":\"boom\"}"));
        MAPBOX.stubReverse(FakeMapboxServer.Stub.status(500, "{}"));

        HttpResponse<String> response = getPlaces("0", "0");

        assertThat(response.statusCode()).isEqualTo(502);
        JsonNode body = OBJECT_MAPPER.readTree(response.body());
        assertThat(body.get("code").asText()).isEqualTo("PLACES_UPSTREAM_ERROR");
        assertThat(body.get("message").asText()).isNotBlank();
    }

    @Test
    void returnsBadGatewayWhenOutgoingRequestsTimeOut() throws Exception {
        MAPBOX.stubAllCategories(
                FakeMapboxServer.Stub.json(FakeMapboxServer.EMPTY_FEATURE_COLLECTION)
                        .delayed(1500));

        HttpResponse<String> response = getPlaces("0", "0");

        assertThat(response.statusCode()).isEqualTo(502);
        assertThat(OBJECT_MAPPER.readTree(response.body()).get("code").asText())
                .isEqualTo("PLACES_UPSTREAM_ERROR");
    }

    @Test
    void usesRegionWhenPlaceIsMissingFromReverseGeocoding() throws Exception {
        MAPBOX.stubCategory(
                "cafe", featureCollection(feature("cafe", "Cafe", "1 St", "", 0.001, 0.0)));
        MAPBOX.stubReverse(reverseFeatureCollection(reverseFeature("region", "Test Oblast")));

        HttpResponse<String> response = getPlaces("0", "0");

        assertThat(response.statusCode()).isEqualTo(200);
        JsonNode body = OBJECT_MAPPER.readTree(response.body());
        assertThat(body.get("areaName").asText()).isEqualTo("Test Oblast");
        assertThat(body.get("places")).hasSize(1);
    }

    @Test
    void omitsAreaNameWhenReverseGeocodingFailsOrReturnsNothing() throws Exception {
        MAPBOX.stubCategory(
                "cafe", featureCollection(feature("cafe", "Cafe", "1 St", "", 0.001, 0.0)));
        MAPBOX.stubReverse(FakeMapboxServer.Stub.status(500, "{}"));

        HttpResponse<String> failedReverse = getPlaces("0", "0");

        assertThat(failedReverse.statusCode()).isEqualTo(200);
        JsonNode body = OBJECT_MAPPER.readTree(failedReverse.body());
        assertThat(body.has("areaName")).isFalse();
        assertThat(body.get("places")).hasSize(1);

        MAPBOX.stubReverse(FakeMapboxServer.EMPTY_FEATURE_COLLECTION);
        HttpResponse<String> emptyReverse = getPlaces("0", "0");

        assertThat(emptyReverse.statusCode()).isEqualTo(200);
        assertThat(OBJECT_MAPPER.readTree(emptyReverse.body()).has("areaName")).isFalse();
    }

    @Test
    void rejectsMissingAndInvalidCoordinates() throws Exception {
        List<String> invalidQueries =
                List.of(
                        "",
                        "?longitude=0",
                        "?latitude=0",
                        "?longitude=abc&latitude=0",
                        "?longitude=0&latitude=abc",
                        "?longitude=181&latitude=0",
                        "?longitude=-181&latitude=0",
                        "?longitude=0&latitude=91",
                        "?longitude=0&latitude=-91",
                        "?longitude=NaN&latitude=0",
                        "?longitude=0&latitude=Infinity",
                        "?longitude=&latitude=0",
                        "?longitude=%200&latitude=0",
                        "?longitude=0x1p0&latitude=0",
                        "?longitude=1d&latitude=0");
        for (String query : invalidQueries) {
            HttpRequest request =
                    HttpRequest.newBuilder(
                                    URI.create(
                                            "http://localhost:"
                                                    + port
                                                    + "/api/v1/guest/places"
                                                    + query))
                            .GET()
                            .build();
            HttpResponse<String> response =
                    httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            assertThat(response.statusCode()).as(query).isEqualTo(400);
            JsonNode body = OBJECT_MAPPER.readTree(response.body());
            assertThat(body.get("code").asText()).as(query).isEqualTo("INVALID_REQUEST");
            assertThat(body.get("message").asText()).as(query).isNotBlank();
        }
        assertThat(MAPBOX.requests()).isEmpty();
    }

    @Test
    void ignoresClientSearchParametersAndKeepsFixedBackendSettings() throws Exception {
        MAPBOX.stubAllCategories(FakeMapboxServer.EMPTY_FEATURE_COLLECTION);

        HttpRequest request =
                HttpRequest.newBuilder(
                                URI.create(
                                        "http://localhost:"
                                                + port
                                                + "/api/v1/guest/places"
                                                + "?longitude=0&latitude=0"
                                                + "&categories=beach&radius=50&limit=1&language=en"))
                        .GET()
                        .build();
        HttpResponse<String> response =
                httpClient.send(request, HttpResponse.BodyHandlers.ofString());

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(MAPBOX.requests())
                .extracting(FakeMapboxServer.RequestRecord::path)
                .contains(
                        "/search/searchbox/v1/category/cafe",
                        "/search/searchbox/v1/category/park",
                        "/search/searchbox/v1/category/restaurant",
                        "/search/searchbox/v1/category/beach");
        assertThat(MAPBOX.requests())
                .filteredOn(requestRecord -> requestRecord.path().contains("/category/"))
                .allSatisfy(requestRecord ->
                        assertThat(requestRecord.query()).containsEntry("language", "ru"));
    }

    @Test
    void doesNotLogGuestCoordinates() throws Exception {
        MAPBOX.stubAllCategories(FakeMapboxServer.EMPTY_FEATURE_COLLECTION);
        Logger rootLogger = (Logger) LoggerFactory.getLogger(org.slf4j.Logger.ROOT_LOGGER_NAME);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        rootLogger.addAppender(appender);
        try {
            HttpResponse<String> response = getPlaces("12.345678", "23.456789");
            assertThat(response.statusCode()).isEqualTo(200);
        } finally {
            rootLogger.detachAppender(appender);
        }

        assertThat(appender.list)
                .noneMatch(event ->
                        event.getFormattedMessage().contains("12.345678")
                                || event.getFormattedMessage().contains("23.456789"));
    }

    private HttpResponse<String> getPlaces(String longitude, String latitude) throws Exception {
        HttpRequest request =
                HttpRequest.newBuilder(
                                URI.create(
                                        "http://localhost:"
                                                + port
                                                + "/api/v1/guest/places?longitude="
                                                + longitude
                                                + "&latitude="
                                                + latitude))
                        .GET()
                        .build();
        return httpClient.send(request, HttpResponse.BodyHandlers.ofString());
    }

    private static String featureCollection(String... features) {
        return "{\"type\":\"FeatureCollection\",\"features\":[" + String.join(",", features) + "]}";
    }

    private static String feature(
            String id,
            String name,
            String fullAddress,
            String placeFormatted,
            double latitude,
            double longitude) {
        StringBuilder properties = new StringBuilder();
        properties.append("\"mapbox_id\":\"").append(id).append("\"");
        properties.append(",\"name\":\"").append(name).append("\"");
        if (!fullAddress.isEmpty()) {
            properties.append(",\"full_address\":\"").append(fullAddress).append("\"");
        }
        if (!placeFormatted.isEmpty()) {
            properties.append(",\"place_formatted\":\"").append(placeFormatted).append("\"");
        }
        properties
                .append(",\"coordinates\":{\"longitude\":")
                .append(longitude)
                .append(",\"latitude\":")
                .append(latitude)
                .append("}");
        return "{\"type\":\"Feature\",\"geometry\":{\"type\":\"Point\",\"coordinates\":["
                + longitude
                + ","
                + latitude
                + "]},\"properties\":{"
                + properties
                + "}}";
    }

    private static String reverseFeatureCollection(String... features) {
        return "{\"type\":\"FeatureCollection\",\"features\":[" + String.join(",", features) + "]}";
    }

    private static String reverseFeature(String featureType, String name) {
        return "{\"type\":\"Feature\",\"properties\":{\"feature_type\":\""
                + featureType
                + "\",\"name\":\""
                + name
                + "\"}}";
    }
}
