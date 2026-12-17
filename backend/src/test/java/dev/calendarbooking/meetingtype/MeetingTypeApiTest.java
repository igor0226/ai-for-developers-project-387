package dev.calendarbooking.meetingtype;

import static org.assertj.core.api.Assertions.assertThat;

import dev.calendarbooking.CalendarBookingApplication;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.web.server.context.WebServerApplicationContext;
import org.springframework.context.ConfigurableApplicationContext;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class MeetingTypeApiTest {

    private final HttpClient httpClient = HttpClient.newHttpClient();
    private final ObjectMapper objectMapper = new ObjectMapper();
    private ConfigurableApplicationContext applicationContext;
    private String baseUrl;

    @BeforeAll
    void startHttpServer() {
        applicationContext =
                SpringApplication.run(CalendarBookingApplication.class, "--server.port=0");
        int port = ((WebServerApplicationContext) applicationContext).getWebServer().getPort();
        baseUrl = "http://127.0.0.1:" + port;
    }

    @AfterAll
    void stopHttpServer() {
        applicationContext.close();
    }

    @Test
    void ownerCanCreateMeetingTypeAndGuestsSeeActiveTypes() throws Exception {
        HttpResponse<String> created =
                request(
                        "POST",
                        "/api/v1/owner/meeting-types",
                        """
                        {
                          "id": "intro-call",
                          "title": "Вводный звонок",
                          "description": "Знакомство",
                          "duration": 30
                        }
                        """);

        assertThat(created.statusCode()).isEqualTo(201);
        assertThat(json(created).path("id").asText()).isEqualTo("intro-call");
        assertThat(json(created).path("title").asText()).isEqualTo("Вводный звонок");
        assertThat(json(created).path("isActive").asBoolean()).isTrue();
        assertContainsMeetingType(
                request("GET", "/api/v1/owner/meeting-types", null), "intro-call");
        assertContainsMeetingType(
                request("GET", "/api/v1/guest/meeting-types", null), "intro-call");
    }

    @Test
    void omitsOptionalDescriptionWhenTheOwnerDoesNotProvideOne() throws Exception {
        HttpResponse<String> created = createMeetingType("no-description");

        assertThat(created.statusCode()).isEqualTo(201);
        assertThat(json(created).has("description")).isFalse();
    }

    @Test
    void ownerCanEditDeactivateAndReactivateWithoutDeletingMeetingType() throws Exception {
        assertThat(createMeetingType("follow-up").statusCode()).isEqualTo(201);

        HttpResponse<String> deactivated =
                request(
                        "PATCH",
                        "/api/v1/owner/meeting-types/follow-up",
                        """
                        {
                          "title": "Повторный звонок",
                          "duration": 45,
                          "isActive": false
                        }
                        """);
        assertThat(deactivated.statusCode()).isEqualTo(200);
        assertThat(json(deactivated).path("title").asText()).isEqualTo("Повторный звонок");
        assertThat(json(deactivated).path("duration").asInt()).isEqualTo(45);
        assertThat(json(deactivated).path("isActive").asBoolean()).isFalse();
        assertDoesNotContainMeetingType(
                request("GET", "/api/v1/guest/meeting-types", null), "follow-up");
        assertContainsMeetingType(request("GET", "/api/v1/owner/meeting-types", null), "follow-up");

        HttpResponse<String> reactivated =
                request("PATCH", "/api/v1/owner/meeting-types/follow-up", "{\"isActive\":true}");
        assertThat(reactivated.statusCode()).isEqualTo(200);
        assertThat(json(reactivated).path("isActive").asBoolean()).isTrue();
        assertContainsMeetingType(request("GET", "/api/v1/guest/meeting-types", null), "follow-up");
    }

    @Test
    void rejectsInvalidAndDuplicateMeetingTypesAndReportsUnknownIds() throws Exception {
        HttpResponse<String> invalidId =
                request(
                        "POST",
                        "/api/v1/owner/meeting-types",
                        "{\"id\":\"bad/id\",\"title\":\"Call\",\"duration\":30}");
        assertThat(invalidId.statusCode()).isEqualTo(400);
        assertThat(json(invalidId).path("code").asText()).isEqualTo("INVALID_REQUEST");

        assertThat(createMeetingType("duplicate").statusCode()).isEqualTo(201);
        HttpResponse<String> duplicate =
                request(
                        "POST",
                        "/api/v1/owner/meeting-types",
                        "{\"id\":\"duplicate\",\"title\":\"Again\",\"duration\":30}");
        assertThat(duplicate.statusCode()).isEqualTo(400);
        assertThat(json(duplicate).path("code").asText()).isEqualTo("INVALID_REQUEST");

        HttpResponse<String> invalidFields =
                request(
                        "POST",
                        "/api/v1/owner/meeting-types",
                        "{\"id\":\"too-short\",\"title\":\"\",\"duration\":4}");
        assertThat(invalidFields.statusCode()).isEqualTo(400);

        HttpResponse<String> unknown =
                request("PATCH", "/api/v1/owner/meeting-types/missing", "{\"title\":\"Updated\"}");
        assertThat(unknown.statusCode()).isEqualTo(404);
        assertThat(json(unknown).path("code").asText()).isEqualTo("RESOURCE_NOT_FOUND");
    }

    @Test
    void enforcesMeetingTypeLengthAndDurationLimits() throws Exception {
        String validId = "a".repeat(64);
        String validTitle = "T".repeat(100);
        String validDescription = "D".repeat(1000);
        HttpResponse<String> atLimits =
                request(
                        "POST",
                        "/api/v1/owner/meeting-types",
                        """
                        {"id":"%s","title":"%s","description":"%s","duration":480}
                        """
                                .formatted(validId, validTitle, validDescription));
        assertThat(atLimits.statusCode()).isEqualTo(201);

        assertInvalidCreate(
                "{\"id\":\"%s\",\"title\":\"Call\",\"duration\":30}".formatted("a".repeat(65)));
        assertInvalidCreate(
                "{\"id\":\"long-title\",\"title\":\"%s\",\"duration\":30}"
                        .formatted("T".repeat(101)));
        assertInvalidCreate(
                "{\"id\":\"long-description\",\"title\":\"Call\",\"description\":\"%s\",\"duration\":30}"
                        .formatted("D".repeat(1001)));
        assertInvalidCreate("{\"id\":\"too-long\",\"title\":\"Call\",\"duration\":481}");
        assertInvalidCreate("{\"id\":\"fraction\",\"title\":\"Call\",\"duration\":30.5}");
    }

    @Test
    void measuresUnicodeTitlesAndDescriptionsByCharacters() throws Exception {
        HttpResponse<String> created =
                request(
                        "POST",
                        "/api/v1/owner/meeting-types",
                        """
                        {"id":"unicode-limit","title":"%s","description":"%s","duration":30}
                        """
                                .formatted("😀".repeat(100), "🌿".repeat(1000)));

        assertThat(created.statusCode()).isEqualTo(201);
    }

    private void assertInvalidCreate(String body) throws Exception {
        HttpResponse<String> response = request("POST", "/api/v1/owner/meeting-types", body);
        assertThat(response.statusCode()).isEqualTo(400);
        assertThat(json(response).path("code").asText()).isEqualTo("INVALID_REQUEST");
    }

    private HttpResponse<String> createMeetingType(String id) throws Exception {
        return request(
                "POST",
                "/api/v1/owner/meeting-types",
                "{\"id\":\"%s\",\"title\":\"Звонок\",\"duration\":30}".formatted(id));
    }

    private HttpResponse<String> request(String method, String path, String body) throws Exception {
        HttpRequest.BodyPublisher bodyPublisher =
                body == null
                        ? HttpRequest.BodyPublishers.noBody()
                        : HttpRequest.BodyPublishers.ofString(body);
        HttpRequest request =
                HttpRequest.newBuilder(URI.create(baseUrl + path))
                        .header("Content-Type", "application/json")
                        .method(method, bodyPublisher)
                        .build();
        return httpClient.send(request, HttpResponse.BodyHandlers.ofString());
    }

    private JsonNode json(HttpResponse<String> response) throws Exception {
        return objectMapper.readTree(response.body());
    }

    private void assertContainsMeetingType(HttpResponse<String> response, String id)
            throws Exception {
        assertThat(response.statusCode()).isEqualTo(200);
        boolean found = false;
        for (JsonNode meetingType : json(response)) {
            if (meetingType.path("id").asText().equals(id)) {
                found = true;
                break;
            }
        }
        assertThat(found).isTrue();
    }

    private void assertDoesNotContainMeetingType(HttpResponse<String> response, String id)
            throws Exception {
        assertThat(response.statusCode()).isEqualTo(200);
        for (JsonNode meetingType : json(response)) {
            assertThat(meetingType.path("id").asText()).isNotEqualTo(id);
        }
    }
}
