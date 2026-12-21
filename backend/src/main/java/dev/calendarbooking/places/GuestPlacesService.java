package dev.calendarbooking.places;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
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

    public GuestPlacesResponse search(double longitude, double latitude) {
        MapboxPlacesClient.SearchResult searchResult =
                mapboxPlacesClient.search(longitude, latitude);

        Map<String, Candidate> uniquePlaces = new LinkedHashMap<>();
        for (PlaceType type : PlaceType.values()) {
            for (MapboxPlacesClient.MapboxPlace place :
                    searchResult.placesByType().getOrDefault(type, List.of())) {
                uniquePlaces.putIfAbsent(place.id(), new Candidate(place, type));
            }
        }

        List<CandidateDistance> withinRange = new ArrayList<>();
        for (Candidate candidate : uniquePlaces.values()) {
            MapboxPlacesClient.MapboxPlace place = candidate.place();
            double distanceMeters =
                    haversineMeters(latitude, longitude, place.latitude(), place.longitude());
            if (distanceMeters <= MAX_DISTANCE_METERS) {
                withinRange.add(
                        new CandidateDistance(candidate.place(), candidate.type(), distanceMeters));
            }
        }

        withinRange.sort(
                Comparator.comparingDouble(CandidateDistance::distanceMeters)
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

    private record Candidate(MapboxPlacesClient.MapboxPlace place, PlaceType type) {}

    private record CandidateDistance(
            MapboxPlacesClient.MapboxPlace place, PlaceType type, double distanceMeters) {}
}
