package dev.calendarbooking.availability;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class FixedUtcOffsetTest {

    @Test
    void convertsPositiveAndNegativeFixedOffsetsToSeconds() {
        assertThat(FixedUtcOffset.parse("+05:30").totalSeconds()).isEqualTo(19_800);
        assertThat(FixedUtcOffset.parse("-03:45").totalSeconds()).isEqualTo(-13_500);
        assertThat(FixedUtcOffset.parse("+00:00").totalSeconds()).isZero();
    }
}
