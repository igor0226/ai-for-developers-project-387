package dev.calendarbooking.places;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Component
class MapboxPlacesClient {

    private static final String CATEGORY_PATH = "/search/searchbox/v1/category/";
    private static final String REVERSE_PATH = "/search/searchbox/v1/reverse";
    private static final int CATEGORY_LIMIT = 10;
    private static final int REVERSE_LIMIT = 10;

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;
    private final String baseUrl;
    private final Duration timeout;
    private final String accessToken;

    MapboxPlacesClient(
            ObjectMapper objectMapper,
            @Value("${calendar.booking.mapbox.base-url:https://api.mapbox.com}") String baseUrl,
            @Value("${calendar.booking.mapbox.timeout:10s}") Duration timeout,
            @Value("${calendar.booking.mapbox.access-token:}") String accessToken) {
        this.objectMapper = objectMapper;
        this.baseUrl = normalizeBaseUrl(baseUrl);
        this.timeout = timeout;
        this.accessToken = accessToken;
        this.httpClient =
                HttpClient.newBuilder()
                        .connectTimeout(timeout)
                        .version(HttpClient.Version.HTTP_1_1)
                        .build();
    }

    SearchResult search(double longitude, double latitude) {
        if (accessToken == null || accessToken.isBlank()) {
            throw new PlacesUnavailableException();
        }

        Map<PlaceType, CompletableFuture<List<MapboxPlace>>> categoryFutures =
                new EnumMap<>(PlaceType.class);
        for (PlaceType type : PlaceType.values()) {
            categoryFutures.put(type, fetchCategory(type, longitude, latitude));
        }
        CompletableFuture<String> areaNameFuture = fetchAreaName(longitude, latitude);

        Map<PlaceType, List<MapboxPlace>> placesByType = new EnumMap<>(PlaceType.class);
        for (Map.Entry<PlaceType, CompletableFuture<List<MapboxPlace>>> entry :
                categoryFutures.entrySet()) {
            try {
                placesByType.put(entry.getKey(), entry.getValue().join());
            } catch (RuntimeException ignored) {
                // A failed category must not hide results from the other categories.
            }
        }

        String areaName = null;
        try {
            areaName = areaNameFuture.join();
        } catch (RuntimeException ignored) {
            // Reverse-geocoding failure leaves the area name absent.
        }

        if (placesByType.isEmpty()) {
            throw new PlacesUpstreamException();
        }
        return new SearchResult(placesByType, areaName);
    }

    private CompletableFuture<List<MapboxPlace>> fetchCategory(
            PlaceType type, double longitude, double latitude) {
        Map<String, String> query = new LinkedHashMap<>();
        query.put("access_token", accessToken);
        query.put("proximity", longitude + "," + latitude);
        query.put("language", "ru");
        query.put("limit", Integer.toString(CATEGORY_LIMIT));
        URI uri = buildUri(CATEGORY_PATH + type.mapboxCategory(), query);
        HttpRequest request = HttpRequest.newBuilder(uri).timeout(timeout).GET().build();
        return httpClient
                .sendAsync(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8))
                .thenApply(response -> {
                    if (response.statusCode() < 200 || response.statusCode() >= 300) {
                        throw new PlacesUpstreamException();
                    }
                    return parsePlaces(response.body());
                });
    }

    private CompletableFuture<String> fetchAreaName(double longitude, double latitude) {
        Map<String, String> query = new LinkedHashMap<>();
        query.put("access_token", accessToken);
        query.put("longitude", Double.toString(longitude));
        query.put("latitude", Double.toString(latitude));
        query.put("language", "ru");
        query.put("types", "place,region");
        query.put("limit", Integer.toString(REVERSE_LIMIT));
        URI uri = buildUri(REVERSE_PATH, query);
        HttpRequest request = HttpRequest.newBuilder(uri).timeout(timeout).GET().build();
        return httpClient
                .sendAsync(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8))
                .thenApply(response -> {
                    if (response.statusCode() < 200 || response.statusCode() >= 300) {
                        throw new PlacesUpstreamException();
                    }
                    return parseAreaName(response.body());
                })
                .exceptionally(exception -> null);
    }

    private List<MapboxPlace> parsePlaces(String body) {
        JsonNode root = objectMapper.readTree(body);
        JsonNode features = root.path("features");
        if (!features.isArray()) {
            return List.of();
        }
        List<MapboxPlace> places = new ArrayList<>();
        for (JsonNode feature : features) {
            JsonNode properties = feature.path("properties");
            String id = textValue(properties, "mapbox_id");
            String name = textValue(properties, "name");
            Double longitude = coordinate(feature, properties, "longitude", 0);
            Double latitude = coordinate(feature, properties, "latitude", 1);
            if (id == null || name == null || longitude == null || latitude == null) {
                continue;
            }
            String address =
                    firstNonBlank(
                            textValue(properties, "full_address"),
                            textValue(properties, "place_formatted"));
            places.add(new MapboxPlace(id, name, address, longitude, latitude));
        }
        return List.copyOf(places);
    }

    private String parseAreaName(String body) {
        JsonNode root = objectMapper.readTree(body);
        JsonNode features = root.path("features");
        if (!features.isArray()) {
            return null;
        }
        String regionName = null;
        for (JsonNode feature : features) {
            JsonNode properties = feature.path("properties");
            String featureType = textValue(properties, "feature_type");
            String name = textValue(properties, "name");
            if (name == null) {
                continue;
            }
            if ("place".equals(featureType)) {
                return name;
            }
            if ("region".equals(featureType) && regionName == null) {
                regionName = name;
            }
        }
        return regionName;
    }

    private static Double coordinate(
            JsonNode feature, JsonNode properties, String field, int geometryIndex) {
        JsonNode coordinates = properties.path("coordinates");
        JsonNode value = coordinates.path(field);
        if (value.isNumber()) {
            return value.asDouble();
        }
        JsonNode geometryCoordinates = feature.path("geometry").path("coordinates");
        if (geometryCoordinates.isArray() && geometryCoordinates.size() > geometryIndex) {
            JsonNode geometryValue = geometryCoordinates.get(geometryIndex);
            if (geometryValue.isNumber()) {
                return geometryValue.asDouble();
            }
        }
        return null;
    }

    private static String textValue(JsonNode node, String field) {
        JsonNode value = node.path(field);
        if (!value.isString()) {
            return null;
        }
        String text = value.asString();
        return text.isBlank() ? null : text;
    }

    private static String firstNonBlank(String first, String second) {
        if (first != null) {
            return first;
        }
        return second;
    }

    private static String normalizeBaseUrl(String baseUrl) {
        String normalized =
                baseUrl == null || baseUrl.isBlank() ? "https://api.mapbox.com" : baseUrl;
        while (normalized.endsWith("/")) {
            normalized = normalized.substring(0, normalized.length() - 1);
        }
        return normalized;
    }

    private URI buildUri(String path, Map<String, String> query) {
        StringBuilder builder = new StringBuilder(baseUrl).append(path);
        char separator = '?';
        for (Map.Entry<String, String> entry : query.entrySet()) {
            builder.append(separator)
                    .append(encode(entry.getKey()))
                    .append('=')
                    .append(encode(entry.getValue()));
            separator = '&';
        }
        return URI.create(builder.toString());
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    record MapboxPlace(String id, String name, String address, double longitude, double latitude) {}

    record SearchResult(Map<PlaceType, List<MapboxPlace>> placesByType, String areaName) {}
}
