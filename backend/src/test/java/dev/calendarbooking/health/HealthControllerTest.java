package dev.calendarbooking.health;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class HealthControllerTest {

    @Test
    void reportsHealthyStatus() {
        HealthController.HealthResponse response = new HealthController().health();

        assertThat(response.status()).isEqualTo("ok");
    }
}
