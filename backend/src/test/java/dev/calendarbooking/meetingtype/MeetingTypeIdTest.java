package dev.calendarbooking.meetingtype;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class MeetingTypeIdTest {

    @Test
    void acceptsUrlSafeIdsWithinTheSharedLengthLimit() {
        assertThat(MeetingTypeId.isValid("intro_call-2")).isTrue();
        assertThat(MeetingTypeId.isValid("a".repeat(64))).isTrue();
    }

    @Test
    void rejectsMissingUnsafeAndOverlongIds() {
        assertThat(MeetingTypeId.isValid(null)).isFalse();
        assertThat(MeetingTypeId.isValid("")).isFalse();
        assertThat(MeetingTypeId.isValid("bad/id")).isFalse();
        assertThat(MeetingTypeId.isValid("a".repeat(65))).isFalse();
    }
}
