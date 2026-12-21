package dev.calendarbooking.booking;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpStatus;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(GuestBookingHttpTest.FixedClockConfiguration.class)
class GuestBookingHttpTest {

    private static final Instant NOW = Instant.parse("2026-12-14T05:32:00Z");
    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();
    private final HttpClient httpClient = HttpClient.newHttpClient();

    @Value("${local.server.port}")
    private int port;

    private String twentyMinuteTypeId;
    private String tenMinuteTypeId;

    @BeforeEach
    void setUp() throws Exception {
        String suffix = UUID.randomUUID().toString().replace("-", "");
        twentyMinuteTypeId = "twenty-" + suffix;
        tenMinuteTypeId = "ten-" + suffix;
        createMeetingType(twentyMinuteTypeId, "Long consultation", 20);
        createMeetingType(tenMinuteTypeId, "Short consultation", 10);
        putAvailability(
                """
                {
                  "utcOffset": "+05:30",
                  "intervals": [{"weekday": 1, "start": "11:00", "end": "13:00"}]
                }
                """);
    }

    @Test
    void guestCanBookAnAvailableSlotAndAvailabilityNoLongerOffersIt() throws Exception {
        HttpResponse<String> response =
                createBooking(twentyMinuteTypeId, "2026-12-14T11:05:00+05:30");

        assertThat(response.statusCode()).isEqualTo(HttpStatus.CREATED.value());
        assertThat(response.body())
                .matches(".*\"bookingId\":\"[^\"]+\".*")
                .contains(
                        "\"guestProfileId\":\"guest-profile\"",
                        "\"meetingTypeSnapshot\":{\"id\":\""
                                + twentyMinuteTypeId
                                + "\",\"title\":\"Long consultation\",\"duration\":20}",
                        "\"startAt\":\"2026-12-14T11:05:00+05:30\"",
                        "\"endAt\":\"2026-12-14T11:25:00+05:30\"");

        HttpResponse<String> availability = getAvailability(twentyMinuteTypeId);
        assertThat(availability.statusCode()).isEqualTo(HttpStatus.OK.value());
        assertThat(availability.body()).doesNotContain("2026-12-14T11:05:00+05:30");
    }

    @Test
    void ownerCanReadUpcomingBookingsOfEveryTypeInStartOrderUsingTheirSnapshots() throws Exception {
        putAvailability(
                """
                {
                  "utcOffset": "+05:30",
                  "intervals": [{"weekday": 2, "start": "11:00", "end": "13:00"}]
                }
                """);
        createBooking(twentyMinuteTypeId, "2026-12-15T11:00:00+05:30");
        createBooking(tenMinuteTypeId, "2026-12-15T12:00:00+05:30");
        updateMeetingType(twentyMinuteTypeId, "Updated consultation", 35);

        HttpResponse<String> response = getOwnerBookings();

        assertThat(response.statusCode()).isEqualTo(HttpStatus.OK.value());
        assertThat(response.body())
                .contains(
                        "\"meetingTypeSnapshot\":{\"id\":\""
                                + twentyMinuteTypeId
                                + "\",\"title\":\"Long consultation\",\"duration\":20}",
                        "\"meetingTypeSnapshot\":{\"id\":\""
                                + tenMinuteTypeId
                                + "\",\"title\":\"Short consultation\",\"duration\":10}",
                        "\"startAt\":\"2026-12-15T11:00:00+05:30\"",
                        "\"startAt\":\"2026-12-15T12:00:00+05:30\"")
                .doesNotContain("Updated consultation");
        assertThat(response.body().indexOf("\"startAt\":\"2026-12-15T11:00:00+05:30\""))
                .isLessThan(response.body().indexOf("\"startAt\":\"2026-12-15T12:00:00+05:30\""));
    }

    @Test
    void guestReceivesConflictForAStaleRepeatedOrPartiallyOverlappingBooking() throws Exception {
        assertThat(createBooking(twentyMinuteTypeId, "2026-12-14T11:40:00+05:30").statusCode())
                .isEqualTo(HttpStatus.CREATED.value());

        HttpResponse<String> sameSlot =
                createBooking(twentyMinuteTypeId, "2026-12-14T11:40:00+05:30");
        HttpResponse<String> partialOverlap =
                createBooking(tenMinuteTypeId, "2026-12-14T11:45:00+05:30");
        HttpResponse<String> staleStart =
                createBooking(twentyMinuteTypeId, "2026-12-14T10:00:00+05:30");

        assertSlotUnavailable(sameSlot);
        assertSlotUnavailable(partialOverlap);
        assertSlotUnavailable(staleStart);
    }

    @Test
    void onlyOneConcurrentRequestForOverlappingSlotsCanSucceed() throws Exception {
        HttpRequest first = bookingRequest(twentyMinuteTypeId, "2026-12-14T12:00:00+05:30");
        HttpRequest second = bookingRequest(tenMinuteTypeId, "2026-12-14T12:10:00+05:30");

        CompletableFuture<HttpResponse<String>> firstResponse =
                httpClient.sendAsync(first, HttpResponse.BodyHandlers.ofString());
        CompletableFuture<HttpResponse<String>> secondResponse =
                httpClient.sendAsync(second, HttpResponse.BodyHandlers.ofString());
        HttpResponse<String> resultOne = firstResponse.join();
        HttpResponse<String> resultTwo = secondResponse.join();

        assertThat(java.util.List.of(resultOne.statusCode(), resultTwo.statusCode()))
                .containsExactlyInAnyOrder(HttpStatus.CREATED.value(), HttpStatus.CONFLICT.value());
        HttpResponse<String> conflict =
                resultOne.statusCode() == HttpStatus.CONFLICT.value() ? resultOne : resultTwo;
        assertSlotUnavailable(conflict);
    }

    @Test
    void savesImmutablePlaceSnapshotAndOwnerSeesIt() throws Exception {
        putAvailability(
                """
                {
                  "utcOffset": "+05:30",
                  "intervals": [{"weekday": 3, "start": "11:00", "end": "13:00"}]
                }
                """);
        HttpResponse<String> response =
                createBookingWithBody(
                        """
                        {
                          "meetingTypeId": "%s",
                          "startAt": "2026-12-16T11:05:00+05:30",
                          "longitude": 12.345,
                          "latitude": 56.789,
                          "areaName": "Testville",
                          "place": {
                            "id": "cafe-1",
                            "name": "Кофейня у парка",
                            "address": "ул. Тверская, 1",
                            "longitude": 37.61,
                            "latitude": 55.76,
                            "type": "cafe",
                            "source": "mapbox",
                            "distanceMeters": 450
                          }
                        }
                        """
                                .formatted(twentyMinuteTypeId));

        assertThat(response.statusCode()).isEqualTo(HttpStatus.CREATED.value());
        JsonNode created = OBJECT_MAPPER.readTree(response.body());
        JsonNode place = created.get("place");
        assertThat(place).isNotNull();
        assertThat(place.get("id").asText()).isEqualTo("cafe-1");
        assertThat(place.get("name").asText()).isEqualTo("Кофейня у парка");
        assertThat(place.get("address").asText()).isEqualTo("ул. Тверская, 1");
        assertThat(place.get("longitude").asDouble()).isEqualTo(37.61);
        assertThat(place.get("latitude").asDouble()).isEqualTo(55.76);
        assertThat(place.get("type").asText()).isEqualTo("cafe");
        assertThat(place.get("source").asText()).isEqualTo("mapbox");
        assertThat(place.size()).isEqualTo(7);
        assertThat(response.body())
                .doesNotContain("distanceMeters", "areaName", "Testville", "12.345", "56.789");

        HttpResponse<String> withoutAddress =
                createBookingWithBody(
                        """
                        {
                          "meetingTypeId": "%s",
                          "startAt": "2026-12-16T11:30:00+05:30",
                          "place": {
                            "id": "park-1",
                            "name": "Городской парк",
                            "longitude": 37.62,
                            "latitude": 55.77,
                            "type": "park",
                            "source": "mapbox"
                          }
                        }
                        """
                                .formatted(tenMinuteTypeId));
        assertThat(withoutAddress.statusCode()).isEqualTo(HttpStatus.CREATED.value());
        JsonNode placeWithoutAddress = OBJECT_MAPPER.readTree(withoutAddress.body()).get("place");
        assertThat(placeWithoutAddress.has("address")).isFalse();
        assertThat(placeWithoutAddress.size()).isEqualTo(6);

        updateMeetingType(twentyMinuteTypeId, "Updated consultation", 35);
        HttpResponse<String> ownerResponse = getOwnerBookings();
        assertThat(ownerResponse.statusCode()).isEqualTo(HttpStatus.OK.value());
        JsonNode storedBooking =
                findBooking(
                        OBJECT_MAPPER.readTree(ownerResponse.body()),
                        created.get("bookingId").asText());
        assertThat(storedBooking.get("place")).isEqualTo(place);
        assertThat(ownerResponse.body()).doesNotContain("distanceMeters", "areaName");
    }

    @Test
    void createsBookingWithoutPlaceAndOmitsPlaceSnapshot() throws Exception {
        putAvailability(
                """
                {
                  "utcOffset": "+05:30",
                  "intervals": [{"weekday": 4, "start": "11:00", "end": "13:00"}]
                }
                """);
        HttpResponse<String> response =
                createBooking(twentyMinuteTypeId, "2026-12-17T11:05:00+05:30");

        assertThat(response.statusCode()).isEqualTo(HttpStatus.CREATED.value());
        JsonNode created = OBJECT_MAPPER.readTree(response.body());
        assertThat(created.has("place")).isFalse();

        HttpResponse<String> ownerResponse = getOwnerBookings();
        JsonNode storedBooking =
                findBooking(
                        OBJECT_MAPPER.readTree(ownerResponse.body()),
                        created.get("bookingId").asText());
        assertThat(storedBooking.has("place")).isFalse();
    }

    @Test
    void rejectsInvalidPlaceSnapshotsWithoutConsumingTheSlot() throws Exception {
        putAvailability(
                """
                {
                  "utcOffset": "+05:30",
                  "intervals": [{"weekday": 5, "start": "11:00", "end": "13:00"}]
                }
                """);
        String startAt = "2026-12-18T11:05:00+05:30";
        List<String> invalidPlaces =
                List.of(
                        "\"cafe-1\"",
                        "[]",
                        "{}",
                        placeJson(
                                "\"\"",
                                "\"Cafe\"",
                                "\"1 St\"",
                                "37.6",
                                "55.75",
                                "\"cafe\"",
                                "\"mapbox\""),
                        placeJson(
                                "\"   \"",
                                "\"Cafe\"",
                                "\"1 St\"",
                                "37.6",
                                "55.75",
                                "\"cafe\"",
                                "\"mapbox\""),
                        placeJson(
                                "\"" + "a".repeat(257) + "\"",
                                "\"Cafe\"",
                                "\"1 St\"",
                                "37.6",
                                "55.75",
                                "\"cafe\"",
                                "\"mapbox\""),
                        placeJson(
                                "\"cafe-1\"",
                                "\"\"",
                                "\"1 St\"",
                                "37.6",
                                "55.75",
                                "\"cafe\"",
                                "\"mapbox\""),
                        placeJson(
                                "\"cafe-1\"",
                                "\" \"",
                                "\"1 St\"",
                                "37.6",
                                "55.75",
                                "\"cafe\"",
                                "\"mapbox\""),
                        placeJson(
                                "\"cafe-1\"",
                                "\"" + "n".repeat(201) + "\"",
                                "\"1 St\"",
                                "37.6",
                                "55.75",
                                "\"cafe\"",
                                "\"mapbox\""),
                        placeJson(
                                "\"cafe-1\"",
                                "\"Cafe\"",
                                "\"\"",
                                "37.6",
                                "55.75",
                                "\"cafe\"",
                                "\"mapbox\""),
                        placeJson(
                                "\"cafe-1\"",
                                "\"Cafe\"",
                                "\" \"",
                                "37.6",
                                "55.75",
                                "\"cafe\"",
                                "\"mapbox\""),
                        placeJson(
                                "\"cafe-1\"",
                                "\"Cafe\"",
                                "\"" + "x".repeat(501) + "\"",
                                "37.6",
                                "55.75",
                                "\"cafe\"",
                                "\"mapbox\""),
                        placeJson(
                                "\"cafe-1\"",
                                "\"Cafe\"",
                                "\"1 St\"",
                                "180.1",
                                "55.75",
                                "\"cafe\"",
                                "\"mapbox\""),
                        placeJson(
                                "\"cafe-1\"",
                                "\"Cafe\"",
                                "\"1 St\"",
                                "-180.1",
                                "55.75",
                                "\"cafe\"",
                                "\"mapbox\""),
                        placeJson(
                                "\"cafe-1\"",
                                "\"Cafe\"",
                                "\"1 St\"",
                                "37.6",
                                "90.1",
                                "\"cafe\"",
                                "\"mapbox\""),
                        placeJson(
                                "\"cafe-1\"",
                                "\"Cafe\"",
                                "\"1 St\"",
                                "37.6",
                                "-90.1",
                                "\"cafe\"",
                                "\"mapbox\""),
                        placeJson(
                                "\"cafe-1\"",
                                "\"Cafe\"",
                                "\"1 St\"",
                                "\"37.6\"",
                                "55.75",
                                "\"cafe\"",
                                "\"mapbox\""),
                        placeJson(
                                "\"cafe-1\"",
                                "\"Cafe\"",
                                "\"1 St\"",
                                "37.6",
                                "null",
                                "\"cafe\"",
                                "\"mapbox\""),
                        placeJson(
                                "\"cafe-1\"",
                                "\"Cafe\"",
                                "\"1 St\"",
                                "37.6",
                                "55.75",
                                "\"museum\"",
                                "\"mapbox\""),
                        placeJson(
                                "\"cafe-1\"",
                                "\"Cafe\"",
                                "\"1 St\"",
                                "37.6",
                                "55.75",
                                "null",
                                "\"mapbox\""),
                        placeJson(
                                "\"cafe-1\"",
                                "\"Cafe\"",
                                "\"1 St\"",
                                "37.6",
                                "55.75",
                                "\"cafe\"",
                                "\"google\""),
                        placeJson(
                                "\"cafe-1\"",
                                "\"Cafe\"",
                                "\"1 St\"",
                                "37.6",
                                "55.75",
                                "\"cafe\"",
                                "null"),
                        "{\"id\":\"cafe-1\",\"name\":\"Cafe\",\"longitude\":37.6,\"latitude\":55.75,\"type\":\"cafe\"}");
        for (String place : invalidPlaces) {
            HttpResponse<String> response =
                    createBookingWithBody(
                            """
                            {"meetingTypeId":"%s","startAt":"%s","place":%s}
                            """
                                    .formatted(twentyMinuteTypeId, startAt, place));
            assertThat(response.statusCode()).as(place).isEqualTo(HttpStatus.BAD_REQUEST.value());
            JsonNode error = OBJECT_MAPPER.readTree(response.body());
            assertThat(error.get("code").asText()).as(place).isEqualTo("INVALID_REQUEST");
            assertThat(error.get("message").asText()).as(place).isNotBlank();
        }

        assertThat(createBooking(twentyMinuteTypeId, startAt).statusCode())
                .isEqualTo(HttpStatus.CREATED.value());
    }

    private HttpResponse<String> createBooking(String meetingTypeId, String startAt)
            throws Exception {
        return httpClient.send(
                bookingRequest(meetingTypeId, startAt), HttpResponse.BodyHandlers.ofString());
    }

    private HttpRequest bookingRequest(String meetingTypeId, String startAt) {
        return HttpRequest.newBuilder(
                        URI.create("http://localhost:" + port + "/api/v1/guest/bookings"))
                .header("Content-Type", "application/json")
                .POST(
                        HttpRequest.BodyPublishers.ofString(
                                """
                                {"meetingTypeId":"%s","startAt":"%s"}
                                """
                                        .formatted(meetingTypeId, startAt)))
                .build();
    }

    private HttpResponse<String> createBookingWithBody(String body) throws Exception {
        HttpRequest request =
                HttpRequest.newBuilder(
                                URI.create("http://localhost:" + port + "/api/v1/guest/bookings"))
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(body))
                        .build();
        return httpClient.send(request, HttpResponse.BodyHandlers.ofString());
    }

    private static String placeJson(
            String id,
            String name,
            String address,
            String longitude,
            String latitude,
            String type,
            String source) {
        return "{"
                + "\"id\":"
                + id
                + ",\"name\":"
                + name
                + ",\"address\":"
                + address
                + ",\"longitude\":"
                + longitude
                + ",\"latitude\":"
                + latitude
                + ",\"type\":"
                + type
                + ",\"source\":"
                + source
                + "}";
    }

    private static JsonNode findBooking(JsonNode bookings, String bookingId) {
        for (JsonNode booking : bookings) {
            if (bookingId.equals(booking.get("bookingId").asText())) {
                return booking;
            }
        }
        throw new AssertionError("Booking not found: " + bookingId);
    }

    private HttpResponse<String> getAvailability(String meetingTypeId) throws Exception {
        HttpRequest request =
                HttpRequest.newBuilder(
                                URI.create(
                                        "http://localhost:"
                                                + port
                                                + "/api/v1/guest/availability?meetingTypeId="
                                                + meetingTypeId))
                        .GET()
                        .build();
        return httpClient.send(request, HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> getOwnerBookings() throws Exception {
        HttpRequest request =
                HttpRequest.newBuilder(
                                URI.create("http://localhost:" + port + "/api/v1/owner/bookings"))
                        .GET()
                        .build();
        return httpClient.send(request, HttpResponse.BodyHandlers.ofString());
    }

    private void createMeetingType(String id, String title, int duration) throws Exception {
        HttpRequest request =
                HttpRequest.newBuilder(
                                URI.create(
                                        "http://localhost:" + port + "/api/v1/owner/meeting-types"))
                        .header("Content-Type", "application/json")
                        .POST(
                                HttpRequest.BodyPublishers.ofString(
                                        """
                                        {"id":"%s","title":"%s","duration":%d}
                                        """
                                                .formatted(id, title, duration)))
                        .build();
        HttpResponse<String> response =
                httpClient.send(request, HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(HttpStatus.CREATED.value());
    }

    private void updateMeetingType(String id, String title, int duration) throws Exception {
        HttpRequest request =
                HttpRequest.newBuilder(
                                URI.create(
                                        "http://localhost:"
                                                + port
                                                + "/api/v1/owner/meeting-types/"
                                                + id))
                        .header("Content-Type", "application/json")
                        .method(
                                "PATCH",
                                HttpRequest.BodyPublishers.ofString(
                                        """
                                        {"title":"%s","duration":%d}
                                        """
                                                .formatted(title, duration)))
                        .build();
        HttpResponse<String> response =
                httpClient.send(request, HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(HttpStatus.OK.value());
    }

    private void putAvailability(String body) throws Exception {
        HttpRequest request =
                HttpRequest.newBuilder(
                                URI.create(
                                        "http://localhost:" + port + "/api/v1/owner/availability"))
                        .header("Content-Type", "application/json")
                        .PUT(HttpRequest.BodyPublishers.ofString(body))
                        .build();
        HttpResponse<String> response =
                httpClient.send(request, HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(HttpStatus.OK.value());
    }

    private void assertSlotUnavailable(HttpResponse<String> response) throws Exception {
        assertThat(response.statusCode()).isEqualTo(HttpStatus.CONFLICT.value());
        assertThat(response.body()).contains("\"code\":\"SLOT_UNAVAILABLE\"");
    }

    @TestConfiguration
    static class FixedClockConfiguration {

        @Bean
        @Primary
        Clock guestBookingTestClock() {
            return Clock.fixed(NOW, ZoneOffset.UTC);
        }
    }
}
