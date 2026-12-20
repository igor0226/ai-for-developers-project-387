package dev.calendarbooking.meetingplace;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/** Thin client for the Mapbox Search Box API category and reverse endpoints. */
@Component
public class MapboxSearchClient {

    private static final String LANGUAGE = "ru";
    private static final String REVERSE_TYPES = "place,locality,district,region";

    private final RestClient restClient;
    private final String accessToken;

    public MapboxSearchClient(
            @Value("${calendar.mapbox.base-url:https://api.mapbox.com}") String baseUrl,
            @Value("${calendar.mapbox.access-token:}") String accessToken) {
        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(5_000);
        requestFactory.setReadTimeout(5_000);
        this.restClient =
                RestClient.builder().baseUrl(baseUrl).requestFactory(requestFactory).build();
        this.accessToken = accessToken == null ? "" : accessToken.trim();
    }

    public FeatureCollection searchCategory(
            MeetingPlaceType type,
            double latitude,
            double longitude,
            double radiusDegrees,
            int limit) {
        requireAccessToken();
        try {
            FeatureCollection response =
                    restClient
                            .get()
                            .uri(uriBuilder ->
                                    uriBuilder
                                            .path("/search/searchbox/v1/category/{category}")
                                            .queryParam("access_token", accessToken)
                                            .queryParam("language", LANGUAGE)
                                            .queryParam("limit", limit)
                                            .queryParam("proximity", longitude + "," + latitude)
                                            .queryParam("radius", radiusDegrees)
                                            .build(type.value()))
                            .retrieve()
                            .body(FeatureCollection.class);
            return response == null ? new FeatureCollection(List.of()) : response;
        } catch (RestClientException exception) {
            throw new MeetingPlaceSearchUnavailableException(
                    "Mapbox category search failed.", exception);
        }
    }

    public FeatureCollection reverse(double latitude, double longitude) {
        requireAccessToken();
        try {
            FeatureCollection response =
                    restClient
                            .get()
                            .uri(uriBuilder ->
                                    uriBuilder
                                            .path("/search/searchbox/v1/reverse")
                                            .queryParam("access_token", accessToken)
                                            .queryParam("language", LANGUAGE)
                                            .queryParam("limit", 1)
                                            .queryParam("longitude", longitude)
                                            .queryParam("latitude", latitude)
                                            .queryParam("types", REVERSE_TYPES)
                                            .build())
                            .retrieve()
                            .body(FeatureCollection.class);
            return response == null ? new FeatureCollection(List.of()) : response;
        } catch (RestClientException exception) {
            throw new MeetingPlaceSearchUnavailableException(
                    "Mapbox reverse lookup failed.", exception);
        }
    }

    private void requireAccessToken() {
        if (accessToken.isBlank()) {
            throw new MeetingPlaceSearchUnavailableException(
                    "Mapbox access token is not configured.");
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record FeatureCollection(List<Feature> features) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Feature(Geometry geometry, Properties properties) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Geometry(List<Double> coordinates) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Properties(
            String name,
            String address,
            @JsonProperty("full_address") String fullAddress,
            @JsonProperty("place_formatted") String placeFormatted,
            @JsonProperty("mapbox_id") String mapboxId,
            @JsonProperty("feature_type") String featureType,
            Coordinates coordinates,
            Context context) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Coordinates(Double latitude, Double longitude) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Context(
            Named place, Named locality, Named district, Named region, Named country) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Named(String name) {}
}
