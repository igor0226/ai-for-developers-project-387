package dev.calendarbooking.places;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
public class PlacesApiExceptionHandler {

    @ExceptionHandler(PlacesValidationException.class)
    public ResponseEntity<PlacesApiError> handleValidation(PlacesValidationException exception) {
        return ResponseEntity.badRequest()
                .body(new PlacesApiError("INVALID_REQUEST", exception.getMessage()));
    }

    @ExceptionHandler(PlacesUpstreamException.class)
    public ResponseEntity<PlacesApiError> handleUpstream() {
        return ResponseEntity.status(HttpStatus.BAD_GATEWAY)
                .body(
                        new PlacesApiError(
                                "PLACES_UPSTREAM_ERROR", "Unable to search for places right now."));
    }

    @ExceptionHandler(PlacesUnavailableException.class)
    public ResponseEntity<PlacesApiError> handleUnavailable() {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(
                        new PlacesApiError(
                                "PLACES_UNAVAILABLE", "Place search is not available right now."));
    }

    public record PlacesApiError(String code, String message) {}
}
