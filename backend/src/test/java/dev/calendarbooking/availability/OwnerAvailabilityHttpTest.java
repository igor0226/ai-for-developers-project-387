package dev.calendarbooking.availability;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class OwnerAvailabilityHttpTest {

    @Value("${local.server.port}")
    private int port;

    @Test
    void ownerCanReplaceWeeklyAvailabilityAndInvalidSchedulesAreRejectedWithoutChangingIt()
            throws Exception {
        HttpResponse<String> initial = getAvailability();

        assertThat(initial.statusCode()).isEqualTo(HttpStatus.OK.value());
        assertThat(initial.body()).contains("\"utcOffset\":\"+00:00\"", "\"intervals\":[]");

        String schedule =
                """
                {
                  "utcOffset": "-04:30",
                  "intervals": [
                    {"weekday": 1, "start": "09:00", "end": "12:00"},
                    {"weekday": 1, "start": "12:00", "end": "13:30"},
                    {"weekday": 7, "start": "22:15", "end": "23:59"}
                  ]
                }
                """;
        HttpResponse<String> saved = putAvailability(schedule);

        assertThat(saved.statusCode()).isEqualTo(HttpStatus.OK.value());
        assertThat(saved.body())
                .contains(
                        "\"utcOffset\":\"-04:30\"",
                        "\"weekday\":1",
                        "\"start\":\"12:00\",\"end\":\"13:30\"",
                        "\"weekday\":7");

        for (String invalidSchedule :
                new String[] {
                    schedule.replace("-04:30", "UTC"),
                    schedule.replace("\"weekday\": 7", "\"weekday\": 0"),
                    schedule.replace("\"start\": \"09:00\"", "\"start\": \"9:00\""),
                    schedule.replace("\"start\": \"09:00\"", "\"start\": \"12:00\""),
                    schedule.replace(
                            "\"start\": \"09:00\", \"end\": \"12:00\"",
                            "\"start\": \"12:00\", \"end\": \"09:00\""),
                    schedule.replace(
                            "\"start\": \"12:00\", \"end\": \"13:30\"",
                            "\"start\": \"11:30\", \"end\": \"13:30\"")
                }) {
            HttpResponse<String> rejected = putAvailability(invalidSchedule);

            assertThat(rejected.statusCode()).isEqualTo(HttpStatus.BAD_REQUEST.value());
            assertThat(rejected.body()).contains("\"code\":\"INVALID_REQUEST\"");
        }

        HttpResponse<String> afterRejections = getAvailability();
        assertThat(afterRejections.body()).isEqualTo(saved.body());
    }

    private HttpResponse<String> getAvailability() throws Exception {
        HttpRequest request =
                HttpRequest.newBuilder(
                                URI.create(
                                        "http://localhost:" + port + "/api/v1/owner/availability"))
                        .GET()
                        .build();
        return HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> putAvailability(String body) throws Exception {
        HttpRequest request =
                HttpRequest.newBuilder(
                                URI.create(
                                        "http://localhost:" + port + "/api/v1/owner/availability"))
                        .header("Content-Type", "application/json")
                        .PUT(HttpRequest.BodyPublishers.ofString(body))
                        .build();
        return HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
    }
}
