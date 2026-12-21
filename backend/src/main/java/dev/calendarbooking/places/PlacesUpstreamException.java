package dev.calendarbooking.places;

public class PlacesUpstreamException extends RuntimeException {

    public PlacesUpstreamException() {
        super("Unable to search places right now.");
    }
}
