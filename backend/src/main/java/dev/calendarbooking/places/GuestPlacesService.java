package dev.calendarbooking.places;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

@Service
public class GuestPlacesService {

    private static final double EARTH_RADIUS_METERS = 6_371_000.0;
    private static final double MAX_DISTANCE_METERS = 2_000.0;
    private static final int MAX_RESULTS = 10;
    private static final int UPSTREAM_LIMIT = 10;
    private static final long DEFAULT_TIMEOUT_MILLIS = 10_000L;
    private static final Pattern NUMBER_PATTERN =
            Pattern.compile("^[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?$");

    private final String accessToken;
    private final String baseUrl;
    private final long timeoutMillis;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    public GuestPlacesService(
            @Value("${mapbox.access-token:${MAPBOX_ACCESS_TOKEN:}}") String accessToken,
            @Value("${mapbox.base-url:${MAPBOX_BASE_URL:https://api.mapbox.com}}") String baseUrl,
            @Value("${mapbox.timeout-ms:${MAPBOX_TIMEOUT_MS:10000}}") long timeoutMillis,
            ObjectMapper objectMapper) {
        this.accessToken = accessToken == null ? "" : accessToken.trim();
        this.baseUrl = stripTrailingSlash(baseUrl);
        this.timeoutMillis = timeoutMillis > 0 ? timeoutMillis : DEFAULT_TIMEOUT_MILLIS;
        this.objectMapper = objectMapper;
        this.httpClient =
                HttpClient.newBuilder()
                        .connectTimeout(Duration.ofMillis(this.timeoutMillis))
                        .build();
    }

    public GuestPlacesResponse search(String longitudeValue, String latitudeValue) {
        double longitude = parseCoordinate(longitudeValue, "longitude", -180.0, 180.0);
        double latitude = parseCoordinate(latitudeValue, "latitude", -90.0, 90.0);

        if (accessToken.isEmpty()) {
            throw new PlacesUnavailableException();
        }

        Map<PlaceType, CompletableFuture<CategoryResult>> categoryFutures =
                new EnumMap<>(PlaceType.class);
        CompletableFuture<?>[] categoryArray = new CompletableFuture<?>[PlaceType.values().length];
        int categoryIndex = 0;
        for (PlaceType type : PlaceType.values()) {
            CompletableFuture<CategoryResult> future = searchCategory(type, longitude, latitude);
            categoryFutures.put(type, future);
            categoryArray[categoryIndex++] = future;
        }
        CompletableFuture<Optional<String>> areaFuture = reverseAreaName(longitude, latitude);
        long deadlineNanos = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMillis);

        try {
            CompletableFuture.allOf(categoryArray)
                    .get(remainingNanos(deadlineNanos), TimeUnit.NANOSECONDS);
        } catch (TimeoutException exception) {
            throw new PlacesUpstreamException();
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new PlacesUpstreamException();
        } catch (ExecutionException exception) {
            throw new PlacesUpstreamException();
        }

        boolean anyCategorySucceeded =
                categoryFutures.values().stream()
                        .map(CompletableFuture::join)
                        .anyMatch(CategoryResult::success);
        if (!anyCategorySucceeded) {
            throw new PlacesUpstreamException();
        }

        Map<String, Candidate> deduplicated = new LinkedHashMap<>();
        for (PlaceType type : PlaceType.values()) {
            CategoryResult result = categoryFutures.get(type).join();
            if (!result.success() || result.features() == null) {
                continue;
            }
            for (MapboxFeature feature : result.features()) {
                Candidate candidate = toCandidate(feature, type, longitude, latitude);
                if (candidate != null) {
                    deduplicated.putIfAbsent(candidate.place().id(), candidate);
                }
            }
        }

        List<GuestPlace> places =
                deduplicated.values().stream()
                        .sorted(
                                Comparator.comparingDouble(Candidate::distanceMeters)
                                        .thenComparing(candidate -> candidate.place().id()))
                        .limit(MAX_RESULTS)
                        .map(Candidate::place)
                        .toList();

        String areaName = resolveAreaName(areaFuture, deadlineNanos);
        return new GuestPlacesResponse(areaName, places);
    }

    private CompletableFuture<CategoryResult> searchCategory(
            PlaceType type, double longitude, double latitude) {
        try {
            Map<String, String> query = new LinkedHashMap<>();
            query.put("access_token", accessToken);
            query.put("proximity", longitude + "," + latitude);
            query.put("limit", Integer.toString(UPSTREAM_LIMIT));
            URI uri = buildUri("/search/searchbox/v1/category/" + type.mapboxCategory(), query);
            HttpRequest request =
                    HttpRequest.newBuilder(uri)
                            .timeout(Duration.ofMillis(timeoutMillis))
                            .GET()
                            .build();
            return httpClient
                    .sendAsync(request, HttpResponse.BodyHandlers.ofString())
                    .handle((response, error) -> {
                        if (error != null
                                || response.statusCode() < 200
                                || response.statusCode() >= 300) {
                            return CategoryResult.failure();
                        }
                        try {
                            SearchResponse parsed =
                                    objectMapper.readValue(response.body(), SearchResponse.class);
                            return CategoryResult.success(
                                    parsed == null ? null : parsed.features());
                        } catch (Exception exception) {
                            return CategoryResult.failure();
                        }
                    });
        } catch (RuntimeException exception) {
            return CompletableFuture.completedFuture(CategoryResult.failure());
        }
    }

    private CompletableFuture<Optional<String>> reverseAreaName(double longitude, double latitude) {
        try {
            Map<String, String> query = new LinkedHashMap<>();
            query.put("access_token", accessToken);
            query.put("longitude", Double.toString(longitude));
            query.put("latitude", Double.toString(latitude));
            query.put("language", "ru");
            URI uri = buildUri("/search/searchbox/v1/reverse", query);
            HttpRequest request =
                    HttpRequest.newBuilder(uri)
                            .timeout(Duration.ofMillis(timeoutMillis))
                            .GET()
                            .build();
            return httpClient
                    .sendAsync(request, HttpResponse.BodyHandlers.ofString())
                    .handle((response, error) -> {
                        if (error != null
                                || response.statusCode() < 200
                                || response.statusCode() >= 300) {
                            return Optional.empty();
                        }
                        try {
                            SearchResponse parsed =
                                    objectMapper.readValue(response.body(), SearchResponse.class);
                            return Optional.ofNullable(extractAreaName(parsed));
                        } catch (Exception exception) {
                            return Optional.empty();
                        }
                    });
        } catch (RuntimeException exception) {
            return CompletableFuture.completedFuture(Optional.empty());
        }
    }

    private static String resolveAreaName(
            CompletableFuture<Optional<String>> areaFuture, long deadlineNanos) {
        try {
            return areaFuture.get(remainingNanos(deadlineNanos), TimeUnit.NANOSECONDS).orElse(null);
        } catch (TimeoutException exception) {
            return null;
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            return null;
        } catch (ExecutionException exception) {
            return null;
        }
    }

    private static long remainingNanos(long deadlineNanos) {
        long remaining = deadlineNanos - System.nanoTime();
        return Math.max(1L, remaining);
    }

    private static String extractAreaName(SearchResponse response) {
        if (response == null || response.features() == null) {
            return null;
        }
        String regionName = null;
        for (MapboxFeature feature : response.features()) {
            if (feature == null || feature.properties() == null) {
                continue;
            }
            MapboxContext context = feature.properties().context();
            if (context == null) {
                continue;
            }
            String placeName = nameOf(context.place());
            if (placeName != null) {
                return placeName;
            }
            if (regionName == null) {
                regionName = nameOf(context.region());
            }
        }
        return regionName;
    }

    private static String nameOf(MapboxNamed named) {
        if (named == null || named.name() == null || named.name().isBlank()) {
            return null;
        }
        return named.name().trim();
    }

    private static Candidate toCandidate(
            MapboxFeature feature, PlaceType type, double guestLongitude, double guestLatitude) {
        if (feature == null || feature.properties() == null) {
            return null;
        }
        MapboxProperties properties = feature.properties();
        String id = trimToNull(properties.mapboxId());
        String name = trimToNull(properties.name());
        if (id == null || name == null) {
            return null;
        }

        Double placeLongitude = null;
        Double placeLatitude = null;
        if (feature.geometry() != null
                && feature.geometry().coordinates() != null
                && feature.geometry().coordinates().size() >= 2) {
            placeLongitude = feature.geometry().coordinates().get(0);
            placeLatitude = feature.geometry().coordinates().get(1);
        } else if (properties.coordinates() != null) {
            placeLongitude = properties.coordinates().longitude();
            placeLatitude = properties.coordinates().latitude();
        }
        if (placeLongitude == null
                || placeLatitude == null
                || !Double.isFinite(placeLongitude)
                || !Double.isFinite(placeLatitude)
                || placeLongitude < -180.0
                || placeLongitude > 180.0
                || placeLatitude < -90.0
                || placeLatitude > 90.0) {
            return null;
        }

        double distanceMeters =
                haversineMeters(guestLatitude, guestLongitude, placeLatitude, placeLongitude);
        if (!Double.isFinite(distanceMeters) || distanceMeters > MAX_DISTANCE_METERS) {
            return null;
        }

        String address = firstNonBlank(properties.fullAddress(), properties.placeFormatted());
        GuestPlace place =
                new GuestPlace(
                        id,
                        name,
                        address,
                        placeLongitude,
                        placeLatitude,
                        type,
                        (int) Math.round(distanceMeters));
        return new Candidate(place, distanceMeters);
    }

    private static String firstNonBlank(String first, String second) {
        String firstTrimmed = trimToNull(first);
        return firstTrimmed != null ? firstTrimmed : trimToNull(second);
    }

    private static String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private static double haversineMeters(
            double latitudeOne, double longitudeOne, double latitudeTwo, double longitudeTwo) {
        double latitudeDelta = Math.toRadians(latitudeTwo - latitudeOne);
        double longitudeDelta = Math.toRadians(longitudeTwo - longitudeOne);
        double sinLatitude = Math.sin(latitudeDelta / 2.0);
        double sinLongitude = Math.sin(longitudeDelta / 2.0);
        double a =
                sinLatitude * sinLatitude
                        + Math.cos(Math.toRadians(latitudeOne))
                                * Math.cos(Math.toRadians(latitudeTwo))
                                * sinLongitude
                                * sinLongitude;
        double clamped = Math.min(1.0, Math.max(0.0, a));
        double c = 2.0 * Math.atan2(Math.sqrt(clamped), Math.sqrt(1.0 - clamped));
        return EARTH_RADIUS_METERS * c;
    }

    private static double parseCoordinate(
            String rawValue, String name, double minimum, double maximum) {
        if (rawValue == null || !NUMBER_PATTERN.matcher(rawValue).matches()) {
            throw new PlacesValidationException("A valid " + name + " is required.");
        }
        double value;
        try {
            value = Double.parseDouble(rawValue);
        } catch (NumberFormatException exception) {
            throw new PlacesValidationException("A valid " + name + " is required.");
        }
        if (!Double.isFinite(value) || value < minimum || value > maximum) {
            throw new PlacesValidationException("A valid " + name + " is required.");
        }
        return value;
    }

    private URI buildUri(String path, Map<String, String> query) {
        StringBuilder builder = new StringBuilder(baseUrl).append(path);
        char separator = '?';
        for (Map.Entry<String, String> entry : query.entrySet()) {
            builder.append(separator)
                    .append(URLEncoder.encode(entry.getKey(), StandardCharsets.UTF_8))
                    .append('=')
                    .append(URLEncoder.encode(entry.getValue(), StandardCharsets.UTF_8));
            separator = '&';
        }
        return URI.create(builder.toString());
    }

    private static String stripTrailingSlash(String baseUrl) {
        String normalized = baseUrl == null ? "" : baseUrl.trim();
        while (normalized.endsWith("/")) {
            normalized = normalized.substring(0, normalized.length() - 1);
        }
        return normalized.isEmpty() ? "https://api.mapbox.com" : normalized;
    }

    private record CategoryResult(boolean success, List<MapboxFeature> features) {
        static CategoryResult success(List<MapboxFeature> features) {
            return new CategoryResult(true, features);
        }

        static CategoryResult failure() {
            return new CategoryResult(false, List.of());
        }
    }

    private record Candidate(GuestPlace place, double distanceMeters) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record SearchResponse(List<MapboxFeature> features) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record MapboxFeature(MapboxGeometry geometry, MapboxProperties properties) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record MapboxGeometry(List<Double> coordinates) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record MapboxProperties(
            @JsonProperty("mapbox_id") String mapboxId,
            String name,
            @JsonProperty("full_address") String fullAddress,
            @JsonProperty("place_formatted") String placeFormatted,
            MapboxCoordinates coordinates,
            MapboxContext context) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record MapboxCoordinates(Double longitude, Double latitude) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record MapboxContext(MapboxNamed place, MapboxNamed region) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record MapboxNamed(String name) {}
}
