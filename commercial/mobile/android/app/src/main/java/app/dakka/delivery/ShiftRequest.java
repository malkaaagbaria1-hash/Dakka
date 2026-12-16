package app.dakka.delivery;

final class ShiftRequest {
    static boolean valid(String origin, String token, String shift) {
        return ("https://dakka.co.il".equals(origin) || "https://188-191-147-129.sslip.io".equals(origin))
            && token != null && token.matches("gps_[A-Za-z0-9_-]{43}")
            && shift != null && shift.matches("[A-Za-z0-9_-]{1,128}");
    }
}
