package dev.calendarbooking.booking;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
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

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(GuestBookingHttpTest.FixedClockConfiguration.class)
class GuestBookingHttpTest {

    private static final Instant NOW = Instant.parse("2026-12-14T05:32:00Z");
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
    void guestCanBookWithAnOptionalMeetingPlaceAndOwnerSeesIt() throws Exception {
        HttpRequest request =
                HttpRequest.newBuilder(
                                URI.create("http://localhost:" + port + "/api/v1/guest/bookings"))
                        .header("Content-Type", "application/json")
                        .POST(
                                HttpRequest.BodyPublishers.ofString(
                                        """
                                        {"meetingTypeId":"%s","startAt":"2026-12-14T12:30:00+05:30","meetingPlace":{"id":"poi-1","name":"Кафе у парка","address":"ул. Тверская, 1","latitude":55.7558,"longitude":37.6173,"type":"cafe","source":"mapbox"}}
                                        """
                                                .formatted(twentyMinuteTypeId)))
                        .build();
        HttpResponse<String> response =
                httpClient.send(request, HttpResponse.BodyHandlers.ofString());

        assertThat(response.statusCode()).isEqualTo(HttpStatus.CREATED.value());
        assertThat(response.body())
                .contains(
                        "\"meetingPlace\":{\"id\":\"poi-1\",\"name\":\"Кафе у парка\",\"address\":\"ул. Тверская, 1\",\"latitude\":55.7558,\"longitude\":37.6173,\"type\":\"cafe\",\"source\":\"mapbox\"}");
        assertThat(getOwnerBookings().body())
                .contains("\"meetingPlace\":{\"id\":\"poi-1\",\"name\":\"Кафе у парка\"");
    }

    @Test
    void guestCannotBookWithAnInvalidMeetingPlace() throws Exception {
        HttpRequest request =
                HttpRequest.newBuilder(
                                URI.create("http://localhost:" + port + "/api/v1/guest/bookings"))
                        .header("Content-Type", "application/json")
                        .POST(
                                HttpRequest.BodyPublishers.ofString(
                                        """
                                        {"meetingTypeId":"%s","startAt":"2026-12-14T11:05:00+05:30","meetingPlace":{"id":"poi-1","name":"Кафе","latitude":55.7558,"longitude":37.6173,"type":"cafe","source":"other"}}
                                        """
                                                .formatted(twentyMinuteTypeId)))
                        .build();
        HttpResponse<String> response =
                httpClient.send(request, HttpResponse.BodyHandlers.ofString());

        assertThat(response.statusCode()).isEqualTo(HttpStatus.BAD_REQUEST.value());
        assertThat(response.body()).contains("\"code\":\"INVALID_REQUEST\"");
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
