/* LifeLedger — plain-language text for Smart Detectors (pure data, shared by desktop and the mobile PWA).
 * window.LL_DETECT: KINDS (id, icon, name, what), clusterVerdict(cluster), dupModes, sourceLabel(src), intro */
(function (root) {
  "use strict";
  const KINDS = {
    recurring: { icon: "🔄", name: "Repeating charges", what: "Looks for charges that keep coming back (monthly, weekly…) that you haven't added to Bills & Subscriptions yet." },
    duplicates: { icon: "👯", name: "Possible double charges", what: "Looks for charges with the same amount, account and shop within a few days and works out whether they are one purchase recorded twice or real repeat purchases (like several subscription charges in a day). Your bank's own charge ids settle most cases." },
    anomalies: { icon: "🚨", name: "Fees & surprises", what: "Looks for bank fees, price increases on regular charges, and charges much bigger than usual for a shop." },
    categories: { icon: "🏷️", name: "Sort my spending", what: "Suggests a category for transactions that don't have one, based on your own past choices and rules." },
    cashflow: { icon: "💰", name: "Money in & cushion", what: "Spots your regular income and warns if the money you have might not cover what's coming up." },
    life: { icon: "🩺", name: "Reminders from your data", what: "Nudges from the rest of your data, like a medication running low, a credit card getting close to its limit, or a goal almost reached." },
  };
  const intro = "Smart Detectors look through your own data, on this device, for things worth a glance. They only change something on their own if you turn on an automation, and every automatic change can be undone.";
  const SRC = { plaid: "your bank sync", teller: "your bank sync", csv: "a CSV import", ofx: "a bank file import", qfx: "a bank file import", manual: "manual entry", shortcut: "an iPhone Shortcut", apple_pay: "an iPhone Shortcut" };
  const sourceLabel = (s) => SRC[String(s || "manual").toLowerCase()] || String(s || "manual");
  // Plain-language verdict for a cluster from dup_rules (status = "same" | "separate" | "unsure"). Returns {tone:"likely"|"fine"|"maybe", title, text}.
  function clusterVerdict(c) {
    const reason = String((c && c.reason) || "");
    if (c && c.status === "same") return { tone: "likely", title: "Probably one purchase recorded twice", text: reason };
    if (c && c.status === "separate") return { tone: "fine", title: "Looks like separate purchases", text: reason };
    return { tone: "maybe", title: "Can't tell from the data", text: reason };
  }
  const dupModes = {
    off: "Off. Duplicates are only listed for you to look at.",
    review: "Duplicates are sorted into certain, separate and unsure. Nothing changes until you click it.",
    auto: "After each bank sync, certain duplicates (a typed-in or imported copy of a charge your bank also sent) are merged for you. The bank's row is kept, anything unclear stays in the list, and every run can be undone.",
  };
  root.LL_DETECT = { KINDS, intro, clusterVerdict, dupModes, sourceLabel };
})(typeof window !== "undefined" ? window : globalThis);
