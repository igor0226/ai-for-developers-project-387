package dev.calendarbooking.meetingtype;

public class MeetingTypeNotFoundException extends RuntimeException {

    public MeetingTypeNotFoundException(String id) {
        super("Meeting type '" + id + "' was not found.");
    }
}
