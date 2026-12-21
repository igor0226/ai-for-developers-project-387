package dev.calendarbooking.places;

/** Raised when a booking place snapshot does not satisfy the public contract. */
public class InvalidPlaceSnapshotException extends RuntimeException {

    public InvalidPlaceSnapshotException(String message) {
        super(message);
    }
}
