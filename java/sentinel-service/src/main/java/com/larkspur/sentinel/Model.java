package com.larkspur.sentinel;

import java.util.List;
import java.util.Map;

/** Domain types. Field names mirror the shared dataset in /data and the L4 API contract. */
public final class Model {
    private Model() {}

    public enum Outcome { ALLOW, WARN, PAUSE, REVIEW, BLOCK;
        public static Outcome worst(Outcome a, Outcome b) { return a.ordinal() >= b.ordinal() ? a : b; }
    }

    public record Instrument(String symbol, String name, String sector, double price, double priceAgeSec, String complexity, boolean restricted, double adv) {}
    public record Account(String id, String clientId, String name, double cash, Map<String, Double> positions) {}
    public record Client(String id, String name, String type, String country, boolean pep, String occupationRisk, boolean sourceOfWealthVerified,
                         String productComplexity, int alerts90d, boolean adverseMedia, String riskProfile) {}
    public record Mandate(double maxSinglePositionPct, double maxSectorPct, boolean complexAllowed) {}
    public record User(String id, String name, String role, String title) {}

    /** An order intent. Every edit creates a new immutable version. */
    public record Intent(String intentId, int version, String accountId, String symbol, String side, double quantity, double limitPrice, String submittedBy) {}

    public record Check(String code, String name, Outcome result, String detail, boolean hard, List<String> releasableBy) {}

    public record ReleaseGrant(String userId, String userName, String role, String reason, int version) {}

    public record Exposure(double positionPctBefore, double positionPctAfter, double sectorPctAfter, double notional, double accountValue) {}

    public record Receipt(String intentId, int version, Outcome outcome, List<Check> checks, List<String> reasonCodes, String policyVersion,
                          String evaluatedAt, String expiresAt, boolean riskIncreasing, Exposure exposure, String explanation, List<String> releasedBy) {}

    public record MarketState(Account account, Client client, String clientBand, Instrument instrument, List<Instrument> instruments, Mandate mandate) {}
}
