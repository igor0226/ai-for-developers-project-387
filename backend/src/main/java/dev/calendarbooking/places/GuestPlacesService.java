package dev.calendarbooking.places;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.springframework.stereotype.Service;

@Service
public class GuestPlacesService {

    private static final double MAX_DISTANCE_METERS = 2000.0;
    private static final int MAX_PLACES = 10;
    private static final double EARTH_RADIUS_METERS = 6371000.0;

    private final MapboxPlacesClient mapboxPlacesClient;

    public GuestPlacesService(MapboxPlacesClient mapboxPlacesClient) {
        this.mapboxPlacesClient = mapboxPlacesClient;
    }

    public GuestPlacesResponse search(PlacesCoordinate origin) {
        MapboxPlacesClient.SearchResult searchResult = mapboxPlacesClient.search(origin);

        Set<String> seenPlaceIds = new HashSet<>();
        List<Candidate> withinRange = new ArrayList<>();
        for (PlaceType type : PlaceType.values()) {
            for (MapboxPlacesClient.MapboxPlace place :
                    searchResult.placesByType().getOrDefault(type, List.of())) {
                if (!seenPlaceIds.add(place.id())) {
                    continue;
                }
                double distanceMeters =
                        haversineMeters(
                                origin.latitude(),
                                origin.longitude(),
                                place.latitude(),
                                place.longitude());
                if (distanceMeters <= MAX_DISTANCE_METERS) {
                    withinRange.add(new Candidate(place, type, distanceMeters));
                }
            }
        }

        withinRange.sort(
                Comparator.comparingDouble(Candidate::distanceMeters)
                        .thenComparing(candidate -> candidate.place().id()));
        List<GuestPlace> places =
                withinRange.stream()
                        .limit(MAX_PLACES)
                        .map(candidate ->
                                new GuestPlace(
                                        candidate.place().id(),
                                        candidate.place().name(),
                                        candidate.place().address(),
                                        candidate.place().longitude(),
                                        candidate.place().latitude(),
                                        candidate.type(),
                                        (int) Math.round(candidate.distanceMeters())))
                        .toList();
        return new GuestPlacesResponse(searchResult.areaName(), places);
    }

    private static double haversineMeters(
            double firstLatitude,
            double firstLongitude,
            double secondLatitude,
            double secondLongitude) {
        double latitudeDelta = Math.toRadians(secondLatitude - firstLatitude);
        double longitudeDelta = Math.toRadians(secondLongitude - firstLongitude);
        double firstLatitudeRadians = Math.toRadians(firstLatitude);
        double secondLatitudeRadians = Math.toRadians(secondLatitude);
        double a =
                Math.pow(Math.sin(latitudeDelta / 2.0), 2.0)
                        + Math.cos(firstLatitudeRadians)
                                * Math.cos(secondLatitudeRadians)
                                * Math.pow(Math.sin(longitudeDelta / 2.0), 2.0);
        double c = 2.0 * Math.atan2(Math.sqrt(a), Math.sqrt(1.0 - a));
        return EARTH_RADIUS_METERS * c;
    }

    private record Candidate(
            MapboxPlacesClient.MapboxPlace place, PlaceType type, double distanceMeters) {}
}
