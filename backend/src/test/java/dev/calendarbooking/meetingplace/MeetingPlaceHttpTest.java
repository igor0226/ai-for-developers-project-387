package dev.calendarbooking.meetingplace;

import static org.assertj.core.api.Assertions.assertThat;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class MeetingPlaceHttpTest {

    private static final double LATITUDE = 55.7558;
    private static final double LONGITUDE = 37.6173;
    private static final AtomicBoolean FAIL_UPSTREAM = new AtomicBoolean(false);
    private static final List<URI> MAPBOX_REQUESTS =
            Collections.synchronizedList(new ArrayList<>());
    private static final HttpServer MAPBOX_SERVER = startMapboxServer();

    private final HttpClient httpClient = HttpClient.newHttpClient();

    @Value("${local.server.port}")
    private int port;

    @DynamicPropertySource
    static void mapboxProperties(DynamicPropertyRegistry registry) {
        registry.add(
                "calendar.mapbox.base-url",
                () -> "http://127.0.0.1:" + MAPBOX_SERVER.getAddress().getPort());
        registry.add("calendar.mapbox.access-token", () -> "test-mapbox-token");
    }

    @BeforeEach
    void resetStub() {
        FAIL_UPSTREAM.set(false);
        MAPBOX_REQUESTS.clear();
    }

    @AfterAll
    static void stopServer() {
        MAPBOX_SERVER.stop(0);
    }

    @Test
    void returnsNearestTenPlacesWithinTwoKilometersAndDetectedArea() throws Exception {
        HttpResponse<String> response = search(LATITUDE, LONGITUDE);

        assertThat(response.statusCode()).isEqualTo(200);
        String body = response.body();
        assertThat(body)
                .contains("\"area\":\"Москва\"")
                .contains("\"source\":\"mapbox\"")
                .contains("\"type\":\"cafe\"")
                .contains("\"type\":\"park\"")
                .contains("\"type\":\"beach\"");
        assertThat(countOccurrences(body, "\"source\":\"mapbox\""))
                .as("matched Mapbox categories should be deduplicated and capped at 10")
                .isEqualTo(10);
        assertThat(body).doesNotContain("Far restaurant").doesNotContain("Over-limit park");

        assertThat(MAPBOX_REQUESTS)
                .extracting(uri -> uri.getPath())
                .contains(
                        "/search/searchbox/v1/category/cafe",
                        "/search/searchbox/v1/category/park",
                        "/search/searchbox/v1/category/restaurant",
                        "/search/searchbox/v1/category/beach",
                        "/search/searchbox/v1/reverse");

        Map<String, String> categoryQuery =
                queryParameters(
                        MAPBOX_REQUESTS.stream()
                                .filter(uri -> uri.getPath().endsWith("/category/cafe"))
                                .findFirst()
                                .orElseThrow());
        assertThat(categoryQuery)
                .containsEntry("access_token", "test-mapbox-token")
                .containsEntry("language", "ru")
                .containsEntry("limit", "10")
                .containsEntry("proximity", LONGITUDE + "," + LATITUDE);
        assertThat(Double.parseDouble(categoryQuery.get("radius")))
                .isCloseTo(2000.0 / 111_320.0, org.assertj.core.data.Offset.offset(0.000001));
        Map<String, String> reverseQuery =
                queryParameters(
                        MAPBOX_REQUESTS.stream()
                                .filter(uri -> uri.getPath().endsWith("/reverse"))
                                .findFirst()
                                .orElseThrow());
        assertThat(reverseQuery)
                .containsEntry("longitude", String.valueOf(LONGITUDE))
                .containsEntry("latitude", String.valueOf(LATITUDE))
                .containsEntry("types", "place,locality,district,region");
    }

    @Test
    void rejectsMissingOrOutOfRangeCoordinates() throws Exception {
        HttpResponse<String> missing =
                httpClient.send(
                        HttpRequest.newBuilder(
                                        URI.create(
                                                "http://localhost:"
                                                        + port
                                                        + "/api/v1/guest/meeting-places?latitude=55"))
                                .GET()
                                .build(),
                        HttpResponse.BodyHandlers.ofString());
        HttpResponse<String> outOfRange = search(91, LONGITUDE);

        assertThat(missing.statusCode()).isEqualTo(400);
        assertThat(missing.body()).contains("\"code\":\"INVALID_REQUEST\"");
        assertThat(outOfRange.statusCode()).isEqualTo(400);
        assertThat(outOfRange.body()).contains("\"code\":\"INVALID_REQUEST\"");
        assertThat(MAPBOX_REQUESTS).isEmpty();
    }

    @Test
    void reportsServiceUnavailableWhenMapboxFails() throws Exception {
        FAIL_UPSTREAM.set(true);

        HttpResponse<String> response = search(LATITUDE, LONGITUDE);

        assertThat(response.statusCode()).isEqualTo(503);
        assertThat(response.body()).contains("\"code\":\"PLACES_UNAVAILABLE\"");
    }

    private HttpResponse<String> search(double latitude, double longitude) throws Exception {
        HttpRequest request =
                HttpRequest.newBuilder(
                                URI.create(
                                        "http://localhost:"
                                                + port
                                                + "/api/v1/guest/meeting-places?latitude="
                                                + latitude
                                                + "&longitude="
                                                + longitude))
                        .GET()
                        .build();
        return httpClient.send(request, HttpResponse.BodyHandlers.ofString());
    }

    private static long countOccurrences(String value, String target) {
        int count = 0;
        int index = 0;
        while ((index = value.indexOf(target, index)) >= 0) {
            count++;
            index += target.length();
        }
        return count;
    }

    private static Map<String, String> queryParameters(URI uri) {
        Map<String, String> parameters = new LinkedHashMap<>();
        String query = uri.getRawQuery();
        if (query == null) {
            return parameters;
        }
        int start = 0;
        while (start <= query.length()) {
            int end = query.indexOf('&', start);
            if (end < 0) {
                end = query.length();
            }
            String pair = query.substring(start, end);
            int equals = pair.indexOf('=');
            String key =
                    URLDecoder.decode(
                            equals >= 0 ? pair.substring(0, equals) : pair, StandardCharsets.UTF_8);
            String value =
                    equals >= 0
                            ? URLDecoder.decode(pair.substring(equals + 1), StandardCharsets.UTF_8)
                            : "";
            parameters.put(key, value);
            if (end == query.length()) {
                break;
            }
            start = end + 1;
        }
        return parameters;
    }

    private static HttpServer startMapboxServer() {
        try {
            HttpServer server =
                    HttpServer.create(
                            new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
            server.createContext("/", MeetingPlaceHttpTest::handleMapboxRequest);
            server.start();
            return server;
        } catch (IOException exception) {
            throw new UncheckedIOException(exception);
        }
    }

    private static void handleMapboxRequest(HttpExchange exchange) throws IOException {
        URI uri = exchange.getRequestURI();
        MAPBOX_REQUESTS.add(uri);
        if (FAIL_UPSTREAM.get()) {
            respond(exchange, 500, "{\"message\":\"upstream failure\"}");
            return;
        }
        String path = uri.getPath();
        if (path.endsWith("/reverse")) {
            respond(
                    exchange,
                    200,
                    """
                    {"features":[{"properties":{"name":"Москва","context":{"place":{"name":"Москва"},"region":{"name":"Московская область"}}}}]}
                    """);
            return;
        }

        String category = path.substring(path.lastIndexOf('/') + 1);
        List<String> features;
        if ("cafe".equals(category)) {
            features = cafeFeatures();
        } else if ("park".equals(category)) {
            features = parkFeatures();
        } else if ("restaurant".equals(category)) {
            features = restaurantFeatures();
        } else if ("beach".equals(category)) {
            features = beachFeatures();
        } else {
            features = List.of();
        }
        respond(exchange, 200, featureCollection(features));
    }

    private static List<String> cafeFeatures() {
        List<String> features = new ArrayList<>();
        for (int index = 0; index < 8; index++) {
            features.add(
                    feature(
                            "cafe-" + index,
                            "Cafe " + index,
                            "Cafe " + index + ", Moscow",
                            LATITUDE + 0.001 * (index + 1),
                            LONGITUDE));
        }
        return features;
    }

    private static List<String> parkFeatures() {
        return List.of(
                feature("park-1", "Park 1", "Park 1, Moscow", LATITUDE + 0.002, LONGITUDE),
                // Duplicate ID returned by more than one category must be kept once.
                feature("cafe-0", "Cafe 0", "Cafe 0, Moscow", LATITUDE + 0.001, LONGITUDE),
                feature("park-far", "Over-limit park", "Too far", LATITUDE + 0.03, LONGITUDE));
    }

    private static List<String> restaurantFeatures() {
        return List.of(
                feature(
                        "restaurant-1",
                        "Near restaurant",
                        "Near restaurant, Moscow",
                        LATITUDE + 0.004,
                        LONGITUDE),
                feature(
                        "restaurant-far",
                        "Far restaurant",
                        "Far restaurant, Moscow",
                        LATITUDE + 0.04,
                        LONGITUDE));
    }

    private static List<String> beachFeatures() {
        return List.of(
                feature("beach-1", "Beach 1", "Beach 1, Moscow", LATITUDE + 0.0065, LONGITUDE));
    }

    private static String feature(
            String id, String name, String address, double latitude, double longitude) {
        return """
        {"type":"Feature","geometry":{"type":"Point","coordinates":[%f,%f]},"properties":{"name":"%s","mapbox_id":"%s","address":"%s","full_address":"%s","coordinates":{"latitude":%f,"longitude":%f},"context":{"place":{"name":"Москва"},"region":{"name":"Московская область"}}}}
        """
                .formatted(longitude, latitude, name, id, address, address, latitude, longitude);
    }

    private static String featureCollection(List<String> features) {
        return "{\"type\":\"FeatureCollection\",\"features\":[" + String.join(",", features) + "]}";
    }

    private static void respond(HttpExchange exchange, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        try (OutputStream output = exchange.getResponseBody()) {
            output.write(bytes);
        }
    }
}
