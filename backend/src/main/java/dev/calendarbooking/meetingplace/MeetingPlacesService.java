package dev.calendarbooking.meetingplace;

import dev.calendarbooking.meetingplace.MapboxSearchClient.Feature;
import dev.calendarbooking.meetingplace.MapboxSearchClient.FeatureCollection;
import dev.calendarbooking.meetingplace.MapboxSearchClient.Properties;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;

@Service
public class MeetingPlacesService {

    static final double SEARCH_RADIUS_METERS = 2_000.0;
    static final int MAX_RESULTS = 10;
    private static final double METERS_PER_DEGREE = 111_320.0;
    private static final double EARTH_RADIUS_METERS = 6_371_000.0;
    private static final List<MeetingPlaceType> PLACE_TYPES =
            List.of(
                    MeetingPlaceType.CAFE,
                    MeetingPlaceType.PARK,
                    MeetingPlaceType.RESTAURANT,
                    MeetingPlaceType.BEACH);

    private final MapboxSearchClient mapboxSearchClient;

    public MeetingPlacesService(MapboxSearchClient mapboxSearchClient) {
        this.mapboxSearchClient = mapboxSearchClient;
    }

    public MeetingPlacesResponse search(double latitude, double longitude) {
        validateCoordinates(latitude, longitude);
        double radiusDegrees = SEARCH_RADIUS_METERS / METERS_PER_DEGREE;
        Map<String, Candidate> candidates = new LinkedHashMap<>();
        MeetingPlaceSearchUnavailableException firstFailure = null;
        int successfulRequests = 0;
        String fallbackArea = null;

        for (MeetingPlaceType type : PLACE_TYPES) {
            FeatureCollection collection;
            try {
                collection =
                        mapboxSearchClient.searchCategory(
                                type, latitude, longitude, radiusDegrees, MAX_RESULTS);
                successfulRequests++;
            } catch (MeetingPlaceSearchUnavailableException exception) {
                if (firstFailure == null) {
                    firstFailure = exception;
                }
                continue;
            }

            for (Feature feature :
                    collection.features() == null ? List.<Feature>of() : collection.features()) {
                MeetingPlace place = toMeetingPlace(feature, type);
                if (place == null) {
                    continue;
                }
                if (fallbackArea == null) {
                    fallbackArea = extractArea(feature);
                }
                double distance =
                        distanceMeters(latitude, longitude, place.latitude(), place.longitude());
                if (distance > SEARCH_RADIUS_METERS) {
                    continue;
                }
                candidates.putIfAbsent(place.id(), new Candidate(place, distance));
            }
        }

        if (successfulRequests == 0 && firstFailure != null) {
            throw firstFailure;
        }

        List<MeetingPlace> places =
                candidates.values().stream()
                        .sorted(
                                Comparator.comparingDouble(Candidate::distance)
                                        .thenComparing(candidate -> candidate.place().name()))
                        .limit(MAX_RESULTS)
                        .map(Candidate::place)
                        .toList();
        String area = resolveArea(latitude, longitude, fallbackArea);
        return new MeetingPlacesResponse(area, places);
    }

    private String resolveArea(double latitude, double longitude, String fallbackArea) {
        try {
            FeatureCollection reverse = mapboxSearchClient.reverse(latitude, longitude);
            if (reverse.features() != null) {
                for (Feature feature : reverse.features()) {
                    String area = extractArea(feature);
                    if (area != null) {
                        return area;
                    }
                }
            }
        } catch (MeetingPlaceSearchUnavailableException ignored) {
            // Place results remain useful even when the area lookup fails.
        }
        return fallbackArea;
    }

    private static MeetingPlace toMeetingPlace(Feature feature, MeetingPlaceType type) {
        if (feature == null || feature.properties() == null) {
            return null;
        }
        Properties properties = feature.properties();
        if (isBlank(properties.name()) || isBlank(properties.mapboxId())) {
            return null;
        }
        Double latitude = null;
        Double longitude = null;
        if (properties.coordinates() != null) {
            latitude = properties.coordinates().latitude();
            longitude = properties.coordinates().longitude();
        }
        if (latitude == null || longitude == null) {
            List<Double> coordinates =
                    feature.geometry() == null ? null : feature.geometry().coordinates();
            if (coordinates != null && coordinates.size() >= 2) {
                longitude = coordinates.get(0);
                latitude = coordinates.get(1);
            }
        }
        if (latitude == null || longitude == null) {
            return null;
        }
        String address =
                firstNonBlank(
                        properties.fullAddress(),
                        properties.address(),
                        properties.placeFormatted());
        return new MeetingPlace(
                properties.mapboxId(),
                properties.name(),
                address,
                latitude,
                longitude,
                type,
                MeetingPlace.SOURCE_MAPBOX);
    }

    private static String extractArea(Feature feature) {
        if (feature == null || feature.properties() == null) {
            return null;
        }
        Properties properties = feature.properties();
        String featureType = properties.featureType();
        if ("place".equals(featureType) || "locality".equals(featureType)) {
            String namedArea = firstNonBlank(properties.name());
            if (namedArea != null) {
                return namedArea;
            }
        }
        MapboxSearchClient.Context context = properties.context();
        if (context != null) {
            String area =
                    firstNonBlank(
                            nameOf(context.place()),
                            nameOf(context.locality()),
                            nameOf(context.district()),
                            nameOf(context.region()));
            if (area != null) {
                return area;
            }
        }
        return firstNonBlank(properties.name());
    }

    private static String nameOf(MapboxSearchClient.Named named) {
        return named == null ? null : named.name();
    }

    private static String firstNonBlank(String... values) {
        for (String value : values) {
            if (!isBlank(value)) {
                return value;
            }
        }
        return null;
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }

    private static void validateCoordinates(double latitude, double longitude) {
        if (!Double.isFinite(latitude)
                || !Double.isFinite(longitude)
                || latitude < -90.0
                || latitude > 90.0
                || longitude < -180.0
                || longitude > 180.0) {
            throw new InvalidMeetingPlaceCoordinatesException();
        }
    }

    private static double distanceMeters(
            double latitude, double longitude, double otherLatitude, double otherLongitude) {
        double latitudeDelta = Math.toRadians(otherLatitude - latitude);
        double longitudeDelta = Math.toRadians(otherLongitude - longitude);
        double startLatitude = Math.toRadians(latitude);
        double endLatitude = Math.toRadians(otherLatitude);
        double haversine =
                Math.sin(latitudeDelta / 2) * Math.sin(latitudeDelta / 2)
                        + Math.cos(startLatitude)
                                * Math.cos(endLatitude)
                                * Math.sin(longitudeDelta / 2)
                                * Math.sin(longitudeDelta / 2);
        return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1.0, Math.sqrt(haversine)));
    }

    private record Candidate(MeetingPlace place, double distance) {}
}
