package com.larkspur.sentinel;

import com.larkspur.sentinel.Model.*;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * SENTINEL pre-trade decision engine (Java service implementation).
 *
 * Same rules as the reference engine used by the demo site; parity is enforced by tests against
 * /fixtures/sentinel_cases.json. Deterministic: no generative model is called in this path.
 */
public final class SentinelEngine {

    public static final String POLICY_VERSION = "SNT-2027.1";
    public static final double PRICE_FRESHNESS_SEC = 30, COLLAR_WARN_PCT = 5, COLLAR_BLOCK_PCT = 15, ADV_WARN_PCT = 5, CONCENTRATION_WARN_RATIO = 0.8;
    public static final long DECISION_TTL_SEC = 120;

    private static final List<String> PM = List.of("portfolio_manager");
    private static final List<String> COMPLIANCE = List.of("compliance", "compliance_senior");

    private static String money(double n) { return "$" + String.format(Locale.US, "%,d", Math.round(n)); }
    private static String pct(double n) { return String.format(Locale.US, "%.1f%%", n); }
    private static String price(double n) { return String.format(Locale.US, "$%.2f", n); }

    static double accountValue(Account acc, List<Instrument> ins) {
        double v = acc.cash();
        for (var e : acc.positions().entrySet()) v += e.getValue() * ins.stream().filter(i -> i.symbol().equals(e.getKey())).findFirst().map(Instrument::price).orElse(0.0);
        return v;
    }

    static double sectorValue(Account acc, List<Instrument> ins, String sector, String overrideSymbol, double overrideQty) {
        var merged = new java.util.LinkedHashMap<>(acc.positions());
        merged.put(overrideSymbol, overrideQty);
        double v = 0;
        for (var e : merged.entrySet()) {
            var i = ins.stream().filter(x -> x.symbol().equals(e.getKey())).findFirst();
            if (i.isPresent() && i.get().sector().equals(sector)) v += e.getValue() * i.get().price();
        }
        return v;
    }

    private static Check check(String code, String name, Outcome r, String detail) { return new Check(code, name, r, detail, false, List.of()); }
    private static Check hard(String code, String name, String detail) { return new Check(code, name, Outcome.BLOCK, detail, true, List.of()); }
    private static Check releasable(String code, String name, Outcome r, String detail, List<String> by) { return new Check(code, name, r, detail, false, by); }

    public static Receipt evaluate(Intent intent, MarketState st, Instant now, List<ReleaseGrant> releases) {
        Account acc = st.account();
        Instrument ins = st.instrument();
        Mandate mandate = st.mandate();
        List<Check> checks = new ArrayList<>();

        double held = acc.positions().getOrDefault(ins.symbol(), 0.0);
        boolean buy = intent.side().equals("buy");
        double newQty = buy ? held + intent.quantity() : held - intent.quantity();
        double notional = intent.quantity() * intent.limitPrice();
        double value = accountValue(acc, st.instruments());
        double posBefore = (held * ins.price()) / value * 100;
        double posAfter = (Math.max(0, newQty) * ins.price()) / value * 100;
        double sectorAfter = sectorValue(acc, st.instruments(), ins.sector(), ins.symbol(), Math.max(0, newQty)) / value * 100;
        // Never assume a sell reduces risk: only if it shrinks an existing long position.
        boolean riskIncreasing = !(!buy && intent.quantity() <= held);

        // 1. Freshness
        if (ins.priceAgeSec() > PRICE_FRESHNESS_SEC) {
            checks.add(releasable("DATA_STALE", "Price freshness", riskIncreasing ? Outcome.PAUSE : Outcome.WARN,
                String.format(Locale.US, "Last price is %.0fs old (limit %.0fs).", ins.priceAgeSec(), PRICE_FRESHNESS_SEC), PM));
        } else checks.add(check("DATA_FRESH", "Price freshness", Outcome.ALLOW, String.format(Locale.US, "Price %.0fs old", ins.priceAgeSec())));

        // 2. Restricted list (hard)
        checks.add(ins.restricted() ? hard("RESTRICTED", "Restricted list", ins.symbol() + " is on the firm restricted list. No release is possible.")
            : check("NOT_RESTRICTED", "Restricted list", Outcome.ALLOW, "Not restricted"));

        // 3. Cash / holdings (hard)
        if (buy) checks.add(notional > acc.cash() ? hard("INSUFFICIENT_CASH", "Cash available", "Order needs " + money(notional) + "; account has " + money(acc.cash()) + " cash.")
            : check("CASH_OK", "Cash available", Outcome.ALLOW, money(notional) + " of " + money(acc.cash()) + " cash"));
        else checks.add(intent.quantity() > held ? hard("SHORT_SALE", "Holdings available", "Selling more than held. Short sales are not permitted in this account.")
            : check("HOLDINGS_OK", "Holdings available", Outcome.ALLOW, "Selling from existing holding"));

        // 4. Suitability
        if (riskIncreasing && ins.complexity().equals("complex") && !mandate.complexAllowed())
            checks.add(releasable("SUITABILITY_COMPLEX", "Suitability", Outcome.REVIEW, ins.name() + " is a complex product; the client's " + st.client().riskProfile() + " mandate does not allow complex products.", COMPLIANCE));
        else if (riskIncreasing && st.clientBand().equals("High"))
            checks.add(releasable("CLIENT_HIGH_RISK", "Client risk rating", Outcome.REVIEW, "Client is rated High risk in KYC. New risk-increasing trades need compliance release.", COMPLIANCE));
        else checks.add(check("SUITABLE", "Suitability", Outcome.ALLOW, st.client().riskProfile() + " mandate · client KYC " + st.clientBand()));

        // 5. Concentration
        if (riskIncreasing) {
            if (posAfter > mandate.maxSinglePositionPct())
                checks.add(new Check("CONCENTRATION_BREACH", "Single-position limit", Outcome.BLOCK, "Position would be " + pct(posAfter) + " of the account; mandate maximum is " + pct(mandate.maxSinglePositionPct()) + ".", true, List.of()));
            else if (posAfter > mandate.maxSinglePositionPct() * CONCENTRATION_WARN_RATIO)
                checks.add(check("CONCENTRATION_NEAR", "Single-position limit", Outcome.WARN, "Position would be " + pct(posAfter) + " of the account, close to the maximum."));
            else checks.add(check("CONCENTRATION_OK", "Single-position limit", Outcome.ALLOW, pct(posBefore) + " → " + pct(posAfter)));
            checks.add(sectorAfter > mandate.maxSectorPct()
                ? releasable("SECTOR_BREACH", "Sector limit", Outcome.REVIEW, ins.sector() + " would be " + pct(sectorAfter) + " of the account. Needs PM sign-off.", PM)
                : check("SECTOR_OK", "Sector limit", Outcome.ALLOW, ins.sector() + " " + pct(sectorAfter)));
        } else checks.add(check("RISK_REDUCING", "Concentration", Outcome.ALLOW, "Risk-reducing sale of an existing position"));

        // 6. Price collar
        double dev = Math.abs(intent.limitPrice() - ins.price()) / ins.price() * 100;
        if (dev > COLLAR_BLOCK_PCT) checks.add(new Check("COLLAR_BLOCK", "Price collar", Outcome.BLOCK, "Limit is " + pct(dev) + " from last price " + price(ins.price()) + ".", true, List.of()));
        else if (dev > COLLAR_WARN_PCT) checks.add(check("COLLAR_WARN", "Price collar", Outcome.WARN, "Limit is " + pct(dev) + " from last price " + price(ins.price()) + ". Check for a typo."));
        else checks.add(check("COLLAR_OK", "Price collar", Outcome.ALLOW, pct(dev) + " from last price"));

        // 7. Liquidity
        double advPct = intent.quantity() / ins.adv() * 100;
        checks.add(advPct > ADV_WARN_PCT ? check("LIQUIDITY", "Order size vs volume", Outcome.WARN, String.format(Locale.US, "%.1f%% of average daily volume.", advPct))
            : check("LIQUIDITY_OK", "Order size vs volume", Outcome.ALLOW, String.format(Locale.US, "%.2f%% of average daily volume", advPct)));

        // Releases: this exact version only, releasable checks only, authorised roles only. Checks above already re-ran.
        Set<String> releasedBy = new LinkedHashSet<>();
        for (ReleaseGrant g : releases) {
            if (g.version() != intent.version()) continue;
            for (int k = 0; k < checks.size(); k++) {
                Check c = checks.get(k);
                if ((c.result() == Outcome.REVIEW || c.result() == Outcome.PAUSE) && !c.hard() && c.releasableBy().contains(g.role())) {
                    checks.set(k, new Check(c.code(), c.name(), Outcome.ALLOW, c.detail() + " Released by " + g.userName() + ": “" + g.reason() + "”.", false, c.releasableBy()));
                    releasedBy.add(g.userId());
                }
            }
        }

        Outcome outcome = Outcome.ALLOW;
        for (Check c : checks) outcome = Outcome.worst(outcome, c.result());
        List<Check> flagged = checks.stream().filter(c -> c.result() != Outcome.ALLOW).toList();
        return new Receipt(intent.intentId(), intent.version(), outcome, List.copyOf(checks), flagged.stream().map(Check::code).toList(), POLICY_VERSION,
            now.toString(), now.plusSeconds(DECISION_TTL_SEC).toString(), riskIncreasing,
            new Exposure(posBefore, posAfter, sectorAfter, notional, value), explain(outcome, flagged), List.copyOf(releasedBy));
    }

    private static String explain(Outcome outcome, List<Check> flagged) {
        Check top = flagged.stream().max(Comparator.comparingInt(c -> c.result().ordinal())).orElse(null);
        return switch (outcome) {
            case ALLOW -> "All checks passed. The order can be submitted; the broker still applies its own checks.";
            case WARN -> "Proceed only after acknowledging: " + top.detail();
            case PAUSE -> "Held: " + top.detail();
            case REVIEW -> "Needs an authorised release before submission: " + top.detail();
            case BLOCK -> "Cannot be submitted: " + top.detail();
        };
    }

    /** Returns null if the release is allowed, otherwise the reason it is refused. */
    public static String validateRelease(Receipt r, Intent intent, User user, String reason) {
        if (r.outcome() == Outcome.BLOCK || r.checks().stream().anyMatch(c -> c.hard() && c.result() == Outcome.BLOCK)) return "Hard limits cannot be released. Edit or cancel the order.";
        if (r.outcome() != Outcome.REVIEW && r.outcome() != Outcome.PAUSE) return "Nothing to release.";
        if (user.id().equals(intent.submittedBy())) return "You cannot release your own order.";
        boolean canRelease = r.checks().stream().anyMatch(c -> (c.result() == Outcome.REVIEW || c.result() == Outcome.PAUSE) && c.releasableBy().contains(user.role()));
        if (!canRelease) return user.title() + " cannot release these checks.";
        if (reason == null || reason.trim().length() < 10) return "Give a reason of at least 10 characters; it is written to the audit trail.";
        return null;
    }

    /** Whether this exact intent version may be submitted now. Returns null if yes, else why not. */
    public static String canSubmit(Receipt r, Intent intent, boolean acknowledged, Instant now) {
        if (!r.intentId().equals(intent.intentId()) || r.version() != intent.version()) return "The order changed after the check. Re-evaluate.";
        if (now.isAfter(Instant.parse(r.expiresAt()))) return "The decision expired. Re-evaluate against current state.";
        return switch (r.outcome()) {
            case ALLOW -> null;
            case WARN -> acknowledged ? null : "Acknowledge the warning for this exact order first.";
            case BLOCK -> "Blocked by a hard limit. Edit or cancel the order.";
            default -> "Needs an authorised release, then a fresh check.";
        };
    }
}
