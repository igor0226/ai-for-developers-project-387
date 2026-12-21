package dev.calendarbooking.places;

public class PlacesUnavailableException extends RuntimeException {

    public PlacesUnavailableException() {
        super("Place search is not configured.");
    }
}
