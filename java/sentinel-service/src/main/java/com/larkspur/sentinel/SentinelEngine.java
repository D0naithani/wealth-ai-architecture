package com.larkspur.sentinel;

import com.larkspur.sentinel.Model.*;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * SENTINEL pre-trade market abuse and conduct controls (Java service implementation).
 *
 * Same rules as the reference engine used by the demo site; parity is enforced by tests against
 * /fixtures/sentinel_cases.json. Deterministic: no generative model is called in this path.
 * Market-abuse flags make the order eligible for a STOR assessment (UK MAR Art. 16(2)); the
 * decision to file stays with compliance.
 */
public final class SentinelEngine {

    public static final String POLICY_VERSION = "SNT-2027.2";
    public static final double PRICE_FRESHNESS_SEC = 30, COLLAR_WARN_PCT = 5, COLLAR_BLOCK_PCT = 15, ADV_WARN_PCT = 5, CONCENTRATION_WARN_RATIO = 0.8;
    public static final long DECISION_TTL_SEC = 120;
    public static final int LAYERING_MIN_RESTING = 2, CANCEL_COUNT_FLAG = 10, MARKING_CLOSE_WINDOW_MIN = 10, PRE_ANNOUNCEMENT_DAYS = 5, PAD_HOLDING_DAYS = 30;
    public static final double LAYERING_AWAY_PCT = 0.1, CANCEL_RATIO_FLAG = 0.8, MARKING_CLOSE_ADV_PCT = 1.0, MARKING_CLOSE_DEV_PCT = 1.0, PRE_ANNOUNCEMENT_MULTIPLE = 3;

    private static final List<String> PM = List.of("portfolio_manager");
    private static final List<String> COMPLIANCE = List.of("compliance", "compliance_senior");

    private static String money(double n) { return "$" + String.format(Locale.US, "%,d", Math.round(n)); }
    private static String pct(double n) { return String.format(Locale.US, "%.1f%%", n); }
    private static String price(double n) { return String.format(Locale.US, "$%.2f", n); }
    private static String plural(long n, String w) { return n + " " + w + (n == 1 ? "" : "s"); }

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

    private static Check ok(String code, String name, Group g, String detail) { return new Check(code, name, g, Outcome.ALLOW, detail, null, false, List.of()); }
    private static Check warn(String code, String name, Group g, String detail) { return new Check(code, name, g, Outcome.WARN, detail, null, false, List.of()); }
    private static Check hard(String code, String name, Group g, String regRef, String detail) { return new Check(code, name, g, Outcome.BLOCK, detail, regRef, true, List.of()); }
    private static Check review(String code, String name, Group g, String regRef, String detail, List<String> by) { return new Check(code, name, g, Outcome.REVIEW, detail, regRef, false, by); }

    public static Receipt evaluate(Intent intent, MarketState st, Instant now, List<ReleaseGrant> releases) {
        Account acc = st.account();
        Instrument ins = st.instrument();
        Mandate mandate = st.mandate();
        List<Check> checks = new ArrayList<>();
        boolean pad = acc.isPad();

        double held = acc.positions().getOrDefault(ins.symbol(), 0.0);
        boolean buy = intent.side().equals("buy");
        String opposite = buy ? "sell" : "buy";
        double newQty = buy ? held + intent.quantity() : held - intent.quantity();
        double notional = intent.quantity() * intent.limitPrice();
        double value = accountValue(acc, st.instruments());
        double posBefore = (held * ins.price()) / value * 100;
        double posAfter = (Math.max(0, newQty) * ins.price()) / value * 100;
        double sectorAfter = sectorValue(acc, st.instruments(), ins.sector(), ins.symbol(), Math.max(0, newQty)) / value * 100;
        // Never assume a sell reduces risk: only if it shrinks an existing long position.
        boolean riskIncreasing = !(!buy && intent.quantity() <= held);
        double dev = Math.abs(intent.limitPrice() - ins.price()) / ins.price() * 100;
        double advPct = intent.quantity() / ins.adv() * 100;

        // ---------------- Market abuse (UK MAR) ----------------
        Group MA = Group.MARKET_ABUSE;
        checks.add(ins.restricted() ? hard("RESTRICTED", "Restricted list", MA, "Firm restricted list", ins.symbol() + " is on the firm restricted list. No release is possible.")
            : ok("NOT_RESTRICTED", "Restricted list", MA, "Not restricted"));

        boolean insider = ins.insiderUserIds().contains(intent.submittedBy()) || (pad && acc.ownerUserId() != null && ins.insiderUserIds().contains(acc.ownerUserId()));
        if (insider) checks.add(hard("INSIDER_LIST", "Insider list", MA, "UK MAR Art. 14 (insider dealing)",
            "The person placing this order is on the insider list for " + ins.name() + ": " + (ins.watchReason() != null ? ins.watchReason() : "inside information held") + "."));
        else if (ins.watchList()) checks.add(review("WATCH_LIST", "Watch list", MA, "UK MAR Art. 14 (control room review)",
            ins.symbol() + " is on the confidential watch list. The control room must clear the order.", COMPLIANCE));
        else checks.add(ok("NOT_INSIDER", "Insider & watch lists", MA, "No insider or watch-list match"));

        double multiple = notional / Math.max(1, acc.typicalOrderNotional());
        if (ins.eventInDays() != null && ins.eventInDays() <= PRE_ANNOUNCEMENT_DAYS && multiple >= PRE_ANNOUNCEMENT_MULTIPLE)
            checks.add(review("PRE_ANNOUNCEMENT", "Trading ahead of announcement", MA, "UK MAR Art. 14 (insider dealing indicator)",
                String.format(Locale.US, "%s due in %s; order is %.1f× this account's typical size.", ins.eventName(), plural(ins.eventInDays(), "day"), multiple), COMPLIANCE));
        else checks.add(ok("NO_EVENT_RISK", "Trading ahead of announcement", MA, ins.eventInDays() != null ? ins.eventName() + " in " + ins.eventInDays() + " days; size normal" : "No scheduled price-sensitive event"));

        List<WorkingOrder> crossing = st.workingOrders().stream().filter(w -> w.symbol().equals(ins.symbol()) && w.side().equals(opposite)
            && st.relatedAccountIds().contains(w.accountId()) && (buy ? intent.limitPrice() >= w.limitPrice() : intent.limitPrice() <= w.limitPrice())).toList();
        checks.add(!crossing.isEmpty()
            ? hard("WASH_TRADE", "Wash trade", MA, "UK MAR Art. 12 · Annex I (no change in beneficial ownership)",
                "Would cross resting " + crossing.stream().map(w -> w.side() + " " + (long) w.quantity() + " @ " + price(w.limitPrice()) + " in " + w.accountId()).collect(Collectors.joining(", "))
                + ", an account with the same beneficial owner.")
            : ok("NO_WASH", "Wash trade", MA, "No crossing orders across " + plural(st.relatedAccountIds().size(), "related account")));

        List<WorkingOrder> resting = st.workingOrders().stream().filter(w -> w.placedBy().equals(intent.submittedBy()) && w.symbol().equals(ins.symbol())
            && w.side().equals(opposite) && Math.abs(w.limitPrice() - ins.price()) / ins.price() * 100 >= LAYERING_AWAY_PCT).toList();
        TraderActivity act = st.submitterActivity();
        double cancelRatio = act != null && act.ordersPlaced1h() > 0 ? (double) act.ordersCancelled1h() / act.ordersPlaced1h() : 0;
        boolean heavyCancels = act != null && cancelRatio >= CANCEL_RATIO_FLAG && act.ordersCancelled1h() >= CANCEL_COUNT_FLAG;
        if (resting.size() >= LAYERING_MIN_RESTING || (resting.size() >= 1 && heavyCancels))
            checks.add(review("LAYERING", "Layering / spoofing", MA, "UK MAR Art. 12 · Annex I (layering and spoofing)",
                plural(resting.size(), "resting " + opposite + " order") + " in " + ins.symbol() + " from the same trader, away from the touch, while placing a " + intent.side()
                + (act != null ? "; " + act.ordersCancelled1h() + " of " + act.ordersPlaced1h() + " orders cancelled in the last hour" : "") + ".", COMPLIANCE));
        else checks.add(ok("NO_LAYERING", "Layering / spoofing", MA, "No opposite resting orders"));

        checks.add(st.minutesToClose() <= MARKING_CLOSE_WINDOW_MIN && (advPct >= MARKING_CLOSE_ADV_PCT || dev >= MARKING_CLOSE_DEV_PCT)
            ? review("MARKING_CLOSE", "Marking the close", MA, "UK MAR Art. 12 · FCA MAR 1 (marking the close)",
                String.format(Locale.US, "%d min to the close; order is %.2f%% of average daily volume and %s from last price.", st.minutesToClose(), advPct, pct(dev)), COMPLIANCE)
            : ok("CLOSE_OK", "Marking the close", MA, st.minutesToClose() + " min to the close"));

        WorkingOrder block = st.workingOrders().stream().filter(w -> w.type().equals("client_block") && w.symbol().equals(ins.symbol()) && w.side().equals(intent.side())).findFirst().orElse(null);
        checks.add(pad && block != null
            ? hard("FRONT_RUNNING", "Front-running", MA, "UK MAR Art. 12 · COBS 11.7",
                "A client block order (" + block.side() + " " + String.format(Locale.US, "%,d", (long) block.quantity()) + " " + block.symbol() + ") is working. Personal orders on the same side are prohibited until it completes.")
            : ok("NO_FRONT_RUNNING", "Front-running", MA, block != null ? "Client account; block order noted" : "No conflicting client block orders"));

        // ---------------- Personal account dealing ----------------
        if (pad) {
            Group PD = Group.PERSONAL_DEALING;
            boolean cleared = st.preClearances().stream().anyMatch(p -> p.userId().equals(acc.ownerUserId()) && p.symbol().equals(ins.symbol()) && p.side().equals(intent.side()));
            checks.add(cleared ? new Check("PAD_CLEARED", "Pre-clearance", PD, Outcome.ALLOW, "Pre-clearance on file", "COBS 11.7", false, List.of())
                : review("PAD_PRECLEARANCE", "Pre-clearance", PD, "COBS 11.7 (personal account dealing)", "No pre-clearance for this personal trade. Compliance can pre-clear it.", COMPLIANCE));
            Integer boughtDaysAgo = acc.lastBuyDaysAgo().get(ins.symbol());
            checks.add(!buy && boughtDaysAgo != null && boughtDaysAgo < PAD_HOLDING_DAYS
                ? hard("PAD_HOLDING_PERIOD", "Holding period", PD, "Firm PAD policy (COBS 11.7)", "Bought " + boughtDaysAgo + " days ago; the minimum holding period is " + PAD_HOLDING_DAYS + " days.")
                : ok("HOLDING_OK", "Holding period", PD, "Holding period satisfied"));
        }

        // ---------------- Operational ----------------
        Group OP = Group.OPERATIONAL;
        if (ins.priceAgeSec() > PRICE_FRESHNESS_SEC)
            checks.add(new Check("DATA_STALE", "Price freshness", OP, riskIncreasing ? Outcome.PAUSE : Outcome.WARN,
                String.format(Locale.US, "Last price is %.0fs old (limit %.0fs).", ins.priceAgeSec(), PRICE_FRESHNESS_SEC), null, false, PM));
        else checks.add(ok("DATA_FRESH", "Price freshness", OP, String.format(Locale.US, "Price %.0fs old", ins.priceAgeSec())));

        if (buy) checks.add(notional > acc.cash() ? hard("INSUFFICIENT_CASH", "Cash available", OP, null, "Order needs " + money(notional) + "; account has " + money(acc.cash()) + " cash.")
            : ok("CASH_OK", "Cash available", OP, money(notional) + " of " + money(acc.cash()) + " cash"));
        else checks.add(intent.quantity() > held ? hard("SHORT_SALE", "Holdings available", OP, null, "Selling more than held. Short sales are not permitted.")
            : ok("HOLDINGS_OK", "Holdings available", OP, "Selling from existing holding"));

        if (dev > COLLAR_BLOCK_PCT) checks.add(hard("COLLAR_BLOCK", "Price collar", OP, null, "Limit is " + pct(dev) + " from last price " + price(ins.price()) + "."));
        else if (dev > COLLAR_WARN_PCT) checks.add(warn("COLLAR_WARN", "Price collar", OP, "Limit is " + pct(dev) + " from last price " + price(ins.price()) + ". Check for a typo."));
        else checks.add(ok("COLLAR_OK", "Price collar", OP, pct(dev) + " from last price"));

        checks.add(advPct > ADV_WARN_PCT ? warn("LIQUIDITY", "Order size vs volume", OP, String.format(Locale.US, "%.1f%% of average daily volume.", advPct))
            : ok("LIQUIDITY_OK", "Order size vs volume", OP, String.format(Locale.US, "%.2f%% of average daily volume", advPct)));

        // ---------------- Client mandate ----------------
        if (!pad) {
            Group MD = Group.MANDATE;
            if (riskIncreasing && ins.complexity().equals("complex") && !mandate.complexAllowed())
                checks.add(review("SUITABILITY_COMPLEX", "Suitability", MD, null, ins.name() + " is a complex product; the client's " + st.client().riskProfile() + " mandate does not allow complex products.", COMPLIANCE));
            else if (riskIncreasing && st.clientBand().equals("High"))
                checks.add(review("CLIENT_HIGH_RISK", "Client risk rating", MD, null, "Client is rated High risk in KYC. New risk-increasing trades need compliance release.", COMPLIANCE));
            else checks.add(ok("SUITABLE", "Suitability", MD, st.client().riskProfile() + " mandate · client KYC " + st.clientBand()));

            if (riskIncreasing) {
                if (posAfter > mandate.maxSinglePositionPct())
                    checks.add(hard("CONCENTRATION_BREACH", "Single-position limit", MD, null, "Position would be " + pct(posAfter) + " of the account; mandate maximum is " + pct(mandate.maxSinglePositionPct()) + "."));
                else if (posAfter > mandate.maxSinglePositionPct() * CONCENTRATION_WARN_RATIO)
                    checks.add(warn("CONCENTRATION_NEAR", "Single-position limit", MD, "Position would be " + pct(posAfter) + " of the account, close to the maximum."));
                else checks.add(ok("CONCENTRATION_OK", "Single-position limit", MD, pct(posBefore) + " → " + pct(posAfter)));
                checks.add(sectorAfter > mandate.maxSectorPct()
                    ? review("SECTOR_BREACH", "Sector limit", MD, null, ins.sector() + " would be " + pct(sectorAfter) + " of the account. Needs PM sign-off.", PM)
                    : ok("SECTOR_OK", "Sector limit", MD, ins.sector() + " " + pct(sectorAfter)));
            } else checks.add(ok("RISK_REDUCING", "Concentration", MD, "Risk-reducing sale of an existing position"));
        }

        // Releases: this exact version only, releasable checks only, authorised roles only. Checks above already re-ran.
        Set<String> releasedBy = new LinkedHashSet<>();
        for (ReleaseGrant g : releases) {
            if (g.version() != intent.version()) continue;
            for (int k = 0; k < checks.size(); k++) {
                Check c = checks.get(k);
                if ((c.result() == Outcome.REVIEW || c.result() == Outcome.PAUSE) && !c.hard() && c.releasableBy().contains(g.role())) {
                    checks.set(k, c.withRelease(" Released by " + g.userName() + ": “" + g.reason() + "”."));
                    releasedBy.add(g.userId());
                }
            }
        }

        Outcome outcome = Outcome.ALLOW;
        for (Check c : checks) outcome = Outcome.worst(outcome, c.result());
        List<Check> flagged = checks.stream().filter(c -> c.result() != Outcome.ALLOW).toList();
        List<String> abuseFlags = flagged.stream().filter(c -> c.group() == Group.MARKET_ABUSE && !c.code().equals("RESTRICTED")).map(Check::code).toList();
        return new Receipt(intent.intentId(), intent.version(), outcome, List.copyOf(checks), flagged.stream().map(Check::code).toList(), abuseFlags, !abuseFlags.isEmpty(),
            POLICY_VERSION, now.toString(), now.plusSeconds(DECISION_TTL_SEC).toString(), riskIncreasing,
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
