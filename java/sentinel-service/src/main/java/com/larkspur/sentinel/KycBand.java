package com.larkspur.sentinel;

import com.larkspur.sentinel.Model.Client;

import java.util.Map;

/**
 * Client KYC risk band. In production SENTINEL reads the band published by the client risk service
 * (Salesforce, via the event bus); this local copy of the same rules lets the service run standalone.
 */
public final class KycBand {
    private KycBand() {}

    private static final Map<String, Integer> COUNTRY = Map.of("US", 0, "offshore_centre", 20, "high_risk_jurisdiction", 35);
    private static final Map<String, Integer> OCCUPATION = Map.of("low", 0, "medium", 10, "high", 20);

    public static int score(Client c) {
        int s = COUNTRY.getOrDefault(c.country(), 20);
        s += c.pep() ? 25 : 0;
        s += OCCUPATION.get(c.occupationRisk());
        s += c.sourceOfWealthVerified() ? 0 : 20;
        s += "complex".equals(c.productComplexity()) ? 10 : 0;
        s += Math.min(20, c.alerts90d() * 5);
        s += c.adverseMedia() ? 25 : 0;
        s += "individual".equals(c.type()) ? 0 : 5;
        return s;
    }

    public static String of(Client c) {
        int s = score(c);
        String band = s >= 50 ? "High" : s >= 25 ? "Medium" : "Low";
        if (c.pep()) return "High";
        if (c.adverseMedia() && band.equals("Low")) return "Medium";
        return band;
    }
}
