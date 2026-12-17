package dev.calendarbooking;

import static com.tngtech.archunit.library.dependencies.SlicesRuleDefinition.slices;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.lang.ArchRule;
import org.junit.jupiter.api.Test;

class ArchitectureTest {

    @Test
    void packagesShouldBeFreeOfCycles() {
        JavaClasses classes = new ClassFileImporter().importPackages("dev.calendarbooking");
        ArchRule rule = slices().matching("dev.calendarbooking.(*)..").should().beFreeOfCycles();

        rule.check(classes);
    }
}
