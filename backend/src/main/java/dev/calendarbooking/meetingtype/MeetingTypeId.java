package dev.calendarbooking.meetingtype;

import java.util.regex.Pattern;

/** Shared validation for URL-safe meeting type identifiers. */
public final class MeetingTypeId {

    private static final Pattern URL_SAFE_ID = Pattern.compile("^[A-Za-z0-9_-]{1,64}$");

    private MeetingTypeId() {}

    public static boolean isValid(String value) {
        return value != null && URL_SAFE_ID.matcher(value).matches();
    }
}
