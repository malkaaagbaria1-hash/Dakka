package app.dakka.delivery;
import org.junit.Test;
import static org.junit.Assert.*;

public class ShiftRequestTest {
    private final String token = "gps_" + "a".repeat(43);
    @Test public void onlyFreshFixes() {
        assertTrue(ShiftRequest.freshFix(100000,99000,15));
        assertFalse(ShiftRequest.freshFix(100000,39999,10));
        assertFalse(ShiftRequest.freshFix(100000,110001,5));
    }
    @Test public void rejectUnreliableAccuracy() {
        assertFalse(ShiftRequest.freshFix(100000,99999,Float.NaN));
        assertFalse(ShiftRequest.freshFix(100000,99999,-1));
        assertFalse(ShiftRequest.freshFix(100000,99999,201));
    }
    @Test public void validShift() {
        assertTrue(ShiftRequest.valid("https://dakka.co.il",token,"shift-123"));
        assertTrue(ShiftRequest.valid("https://188-191-147-129.sslip.io",token,"shift-123"));
    }
    @Test public void rejectUntrustedDestination() {
        assertFalse(ShiftRequest.valid("http://dakka.co.il",token,"shift-123"));
        assertFalse(ShiftRequest.valid("https://dakka.co.il.example.test",token,"shift-123"));
    }
    @Test public void rejectOtherCredentials() {
        assertFalse(ShiftRequest.valid("https://dakka.co.il","session","shift-123"));
        assertFalse(ShiftRequest.valid("https://dakka.co.il",token,null));
    }
}
