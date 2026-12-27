/* LifeLedger — plain-language text for Smart Detectors (pure data, shared by desktop and the mobile PWA).
 * window.LL_DETECT: KINDS (id, icon, name, what), dupVerdict(a, b, daysApart), sourceLabel(src), intro */
(function (root) {
  "use strict";
  const KINDS = {
    recurring: { icon: "🔄", name: "Repeating charges", what: "Looks for charges that keep coming back (monthly, weekly…) that you haven't added to Bills & Subscriptions yet." },
    duplicates: { icon: "👯", name: "Possible double charges", what: "Looks for two charges with the same amount, account and shop within 2 days. It may be one purchase recorded twice." },
    anomalies: { icon: "🚨", name: "Fees & surprises", what: "Looks for bank fees, price increases on regular charges, and charges much bigger than usual for a shop." },
    categories: { icon: "🏷️", name: "Sort my spending", what: "Suggests a category for transactions that don't have one, based on your own past choices and rules." },
    cashflow: { icon: "💰", name: "Money in & cushion", what: "Spots your regular income and warns if the money you have might not cover what's coming up." },
    life: { icon: "🩺", name: "Reminders from your data", what: "Nudges from the rest of your data, like a medication running low, a credit card getting close to its limit, or a goal almost reached." },
  };
  const intro = "Smart Detectors look through your own data, on this device, for things worth a glance. They never change anything on their own: you decide on every suggestion.";
  const SRC = { plaid: "your bank sync", teller: "your bank sync", csv: "a CSV import", ofx: "a bank file import", qfx: "a bank file import", manual: "manual entry", shortcut: "an iPhone Shortcut", apple_pay: "an iPhone Shortcut" };
  const sourceLabel = (s) => SRC[String(s || "manual").toLowerCase()] || String(s || "manual");
  // Returns {tone:"likely"|"maybe", title, text}. a/b are transaction-like objects (date, merchant/description, source).
  function dupVerdict(a, b, daysApart) {
    const sa = String((a && a.source) || "manual").toLowerCase(), sb = String((b && b.source) || "manual").toLowerCase();
    const da = SRC[sa] || sa, db = SRC[sb] || sb;
    if (SRC[sa] !== SRC[sb]) return { tone: "likely", title: "Probably the same purchase, recorded twice", text: `One came from ${da} and the other from ${db}. That usually means the same purchase was imported twice.` };
    if (!daysApart) return { tone: "maybe", title: "Could be two real purchases", text: "Same shop, same amount, same day. That can happen (two coffees!). Check a receipt before removing anything." };
    return { tone: "likely", title: "Probably one charge showing on two days", text: `The same charge appears ${daysApart} day${daysApart === 1 ? "" : "s"} apart. That often happens when a pending charge settles.` };
  }
  root.LL_DETECT = { KINDS, intro, dupVerdict, sourceLabel };
})(typeof window !== "undefined" ? window : globalThis);
