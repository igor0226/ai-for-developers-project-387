package dev.calendarbooking.availability;

import static org.assertj.core.api.Assertions.assertThat;

import dev.calendarbooking.booking.BookingIntervalProvider;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpStatus;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(GuestAvailabilityHttpTest.FixedClockConfiguration.class)
class GuestAvailabilityHttpTest {

    private static final Instant NOW = Instant.parse("2026-12-14T05:32:00Z");

    @Value("${local.server.port}")
    private int port;

    @Autowired private BookingIntervalProvider bookingIntervals;

    @Test
    void guestAvailabilityIncludesAllOwnerDatesAndOnlyValidUnbookedStarts() throws Exception {
        createMeetingType();
        putAvailability(
                """
                {
                  "utcOffset": "+05:30",
                  "intervals": [
                    {"weekday": 1, "start": "11:00", "end": "12:00"},
                    {"weekday": 2, "start": "09:00", "end": "10:00"},
                    {"weekday": 2, "start": "10:05", "end": "10:25"}
                  ]
                }
                """);
        bookingIntervals.addInterval(
                Instant.parse("2026-12-15T03:45:00Z"), Instant.parse("2026-12-15T04:05:00Z"));

        HttpResponse<String> response = getAvailability("guest-calendar-test");

        assertThat(response.statusCode()).isEqualTo(HttpStatus.OK.value());
        assertThat(response.body())
                .contains("\"startDate\":\"2026-12-14\"", "\"endDate\":\"2026-12-27\"")
                .contains("\"date\":")
                .contains("\"date\":\"2026-12-14\",\"slots\":[")
                .contains("2026-12-14T11:05:00+05:30", "2026-12-14T11:30:00+05:30")
                .doesNotContain("2026-12-14T11:00:00+05:30");

        assertThat(countOccurrences(response.body(), "\"date\":")).isEqualTo(14);
        assertThat(response.body())
                .contains("\"date\":\"2026-12-15\",\"slots\":[")
                .contains(
                        "2026-12-15T09:35:00+05:30",
                        "2026-12-15T09:40:00+05:30",
                        "2026-12-15T10:05:00+05:30")
                .doesNotContain(
                        "2026-12-15T09:00:00+05:30",
                        "2026-12-15T09:15:00+05:30",
                        "2026-12-15T10:10:00+05:30");
        assertThat(response.body()).contains("\"date\":\"2026-12-16\",\"slots\":[]");

        deactivateMeetingType();
        HttpResponse<String> inactiveType = getAvailability("guest-calendar-test");
        assertThat(inactiveType.statusCode()).isEqualTo(HttpStatus.NOT_FOUND.value());
        assertThat(inactiveType.body()).contains("\"code\":\"RESOURCE_NOT_FOUND\"");

        HttpResponse<String> unknownType = getAvailability("unknown-type");
        assertThat(unknownType.statusCode()).isEqualTo(HttpStatus.NOT_FOUND.value());
        assertThat(unknownType.body()).contains("\"code\":\"RESOURCE_NOT_FOUND\"");

        HttpResponse<String> missingType = getAvailabilityWithoutType();
        assertThat(missingType.statusCode()).isEqualTo(HttpStatus.BAD_REQUEST.value());
        assertThat(missingType.body()).contains("\"code\":\"INVALID_REQUEST\"");
    }

    private void createMeetingType() throws Exception {
        HttpRequest request =
                HttpRequest.newBuilder(
                                URI.create(
                                        "http://localhost:" + port + "/api/v1/owner/meeting-types"))
                        .header("Content-Type", "application/json")
                        .POST(
                                HttpRequest.BodyPublishers.ofString(
                                        """
                                        {
                                          "id": "guest-calendar-test",
                                          "title": "Test meeting",
                                          "duration": 20
                                        }
                                        """))
                        .build();
        HttpResponse<String> response =
                HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(HttpStatus.CREATED.value());
    }

    private void deactivateMeetingType() throws Exception {
        HttpRequest request =
                HttpRequest.newBuilder(
                                URI.create(
                                        "http://localhost:"
                                                + port
                                                + "/api/v1/owner/meeting-types/guest-calendar-test"))
                        .header("Content-Type", "application/json")
                        .method(
                                "PATCH",
                                HttpRequest.BodyPublishers.ofString("{\"isActive\":false}"))
                        .build();
        HttpResponse<String> response =
                HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(HttpStatus.OK.value());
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
        return HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> getAvailabilityWithoutType() throws Exception {
        HttpRequest request =
                HttpRequest.newBuilder(
                                URI.create(
                                        "http://localhost:" + port + "/api/v1/guest/availability"))
                        .GET()
                        .build();
        return HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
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
                HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(HttpStatus.OK.value());
    }

    private static int countOccurrences(String value, String target) {
        return (value.length() - value.replace(target, "").length()) / target.length();
    }

    @TestConfiguration
    static class FixedClockConfiguration {

        @Bean
        @Primary
        Clock guestAvailabilityTestClock() {
            return Clock.fixed(NOW, ZoneOffset.UTC);
        }
    }
}
