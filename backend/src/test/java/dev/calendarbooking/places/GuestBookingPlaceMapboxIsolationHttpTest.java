package dev.calendarbooking.places;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpStatus;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(GuestBookingPlaceMapboxIsolationHttpTest.FixedClockConfiguration.class)
class GuestBookingPlaceMapboxIsolationHttpTest {

    private static final FakeMapboxServer MAPBOX = FakeMapboxServer.start();
    private static final Instant NOW = Instant.parse("2026-12-14T05:32:00Z");

    private final HttpClient httpClient = HttpClient.newHttpClient();

    @Value("${local.server.port}")
    private int port;

    @DynamicPropertySource
    static void mapboxProperties(DynamicPropertyRegistry registry) {
        registry.add("calendar.booking.mapbox.base-url", MAPBOX::baseUrl);
        registry.add("calendar.booking.mapbox.timeout", () -> "500ms");
        registry.add("MAPBOX_ACCESS_TOKEN", () -> "test-mapbox-token");
    }

    @Test
    void creatingBookingWithPlaceSnapshotDoesNotCallMapbox() throws Exception {
        String meetingTypeId = "place-" + UUID.randomUUID().toString().replace("-", "");
        HttpResponse<String> createType =
                send(
                        HttpRequest.newBuilder(
                                        URI.create(
                                                "http://localhost:"
                                                        + port
                                                        + "/api/v1/owner/meeting-types"))
                                .header("Content-Type", "application/json")
                                .POST(
                                        HttpRequest.BodyPublishers.ofString(
                                                """
                                                {"id":"%s","title":"Place booking","duration":20}
                                                """
                                                        .formatted(meetingTypeId))));
        assertThat(createType.statusCode()).isEqualTo(HttpStatus.CREATED.value());

        HttpResponse<String> availability =
                send(
                        HttpRequest.newBuilder(
                                        URI.create(
                                                "http://localhost:"
                                                        + port
                                                        + "/api/v1/owner/availability"))
                                .header("Content-Type", "application/json")
                                .PUT(
                                        HttpRequest.BodyPublishers.ofString(
                                                """
                                                {
                                                  "utcOffset": "+05:30",
                                                  "intervals": [{"weekday": 1, "start": "11:00", "end": "13:00"}]
                                                }
                                                """)));
        assertThat(availability.statusCode()).isEqualTo(HttpStatus.OK.value());

        HttpResponse<String> booking =
                send(
                        HttpRequest.newBuilder(
                                        URI.create(
                                                "http://localhost:"
                                                        + port
                                                        + "/api/v1/guest/bookings"))
                                .header("Content-Type", "application/json")
                                .POST(
                                        HttpRequest.BodyPublishers.ofString(
                                                """
                                                {
                                                  "meetingTypeId": "%s",
                                                  "startAt": "2026-12-14T11:05:00+05:30",
                                                  "place": {
                                                    "id": "cafe-1",
                                                    "name": "Cafe",
                                                    "longitude": 37.6,
                                                    "latitude": 55.75,
                                                    "type": "cafe",
                                                    "source": "mapbox"
                                                  }
                                                }
                                                """
                                                        .formatted(meetingTypeId))));

        assertThat(booking.statusCode()).isEqualTo(HttpStatus.CREATED.value());
        assertThat(booking.body()).contains("\"source\":\"mapbox\"");
        assertThat(MAPBOX.requests()).isEmpty();
    }

    private HttpResponse<String> send(HttpRequest.Builder request) throws Exception {
        return httpClient.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    @TestConfiguration
    static class FixedClockConfiguration {

        @Bean
        @Primary
        Clock placeBookingTestClock() {
            return Clock.fixed(NOW, ZoneOffset.UTC);
        }
    }
}
