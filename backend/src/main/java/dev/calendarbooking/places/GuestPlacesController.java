package dev.calendarbooking.places;

import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/guest/places")
public class GuestPlacesController {

    private static final Pattern DECIMAL_NUMBER =
            Pattern.compile("^[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?$");

    private final GuestPlacesService guestPlacesService;

    public GuestPlacesController(GuestPlacesService guestPlacesService) {
        this.guestPlacesService = guestPlacesService;
    }

    @GetMapping
    public GuestPlacesResponse getPlaces(
            @RequestParam(required = false) String longitude,
            @RequestParam(required = false) String latitude) {
        Coordinates coordinates = parseCoordinates(longitude, latitude);
        return guestPlacesService.search(coordinates.longitude(), coordinates.latitude());
    }

    @ExceptionHandler(InvalidGuestPlacesRequestException.class)
    public ResponseEntity<PlacesApiError> invalidRequest() {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(
                        new PlacesApiError(
                                "INVALID_REQUEST", "Valid longitude and latitude are required."));
    }

    @ExceptionHandler(PlacesUnavailableException.class)
    public ResponseEntity<PlacesApiError> placesUnavailable() {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(new PlacesApiError("PLACES_UNAVAILABLE", "Place search is not configured."));
    }

    @ExceptionHandler(PlacesUpstreamException.class)
    public ResponseEntity<PlacesApiError> placesUpstreamError() {
        return ResponseEntity.status(HttpStatus.BAD_GATEWAY)
                .body(
                        new PlacesApiError(
                                "PLACES_UPSTREAM_ERROR",
                                "Place search is temporarily unavailable."));
    }

    private static Coordinates parseCoordinates(String longitude, String latitude) {
        if (longitude == null
                || latitude == null
                || !DECIMAL_NUMBER.matcher(longitude).matches()
                || !DECIMAL_NUMBER.matcher(latitude).matches()) {
            throw new InvalidGuestPlacesRequestException();
        }
        double parsedLongitude;
        double parsedLatitude;
        try {
            parsedLongitude = Double.parseDouble(longitude);
            parsedLatitude = Double.parseDouble(latitude);
        } catch (NumberFormatException exception) {
            throw new InvalidGuestPlacesRequestException();
        }
        if (!Double.isFinite(parsedLongitude)
                || !Double.isFinite(parsedLatitude)
                || parsedLongitude < -180.0
                || parsedLongitude > 180.0
                || parsedLatitude < -90.0
                || parsedLatitude > 90.0) {
            throw new InvalidGuestPlacesRequestException();
        }
        return new Coordinates(parsedLongitude, parsedLatitude);
    }

    private record Coordinates(double longitude, double latitude) {}

    public record PlacesApiError(String code, String message) {}
}
