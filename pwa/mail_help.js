/* LifeLedger — plain-language mail errors (shared by desktop and the mobile PWA). Pure text, no network, never sees passwords.
 * window.LL_MAILHELP.explain(rawError, providerKey) -> { code, title, what, fix }   and   .line(rawError, providerKey) -> one readable sentence. */
(function (root) {
  "use strict";
  const APP_PW = {
    gmail: "In your Google Account go to Security, turn on 2-Step Verification, then create an App password and paste that here.",
    icloud: "Sign in at appleid.apple.com, open Sign-In and Security, then App-Specific Passwords, create one and paste it here.",
    outlook: "In your Microsoft account security settings create an app password (you may need two-step verification on) and paste it here.",
    yahoo: "In Yahoo Account Security choose Generate app password, then paste it here.",
  };
  const RULES = [
    { code: "app_password", re: /application-specific password|app(?:lication)?[- ]password|less secure app|web login required|webalert|please log in via your web browser/i,
      title: "Your provider wants an app password", what: "This provider doesn't accept your normal password from other apps.", fix: (p) => APP_PW[p] || "Create an app password in your provider's security settings and paste it instead of your normal password." },
    { code: "auth", re: /authenticationfailed|authentication failed|invalid credentials|login failed|\[auth|535[ -]|username and password not accepted|auth(?:enticate)? (?:failed|error)|bad credentials|invalid (?:user|login)/i,
      title: "The login was rejected", what: "Your provider didn't accept the email address or password.", fix: (p) => `Check the email address, then use an app password rather than your normal password. ${APP_PW[p] || ""}`.trim() },
    { code: "dns", re: /getaddrinfo|name or service not known|nodename nor servname|gaierror|no address associated|temporary failure in name resolution|11001/i,
      title: "Can't find the mail server", what: "The server name couldn't be looked up.", fix: () => "Check the server name for typos (for example imap.gmail.com) and that you're online. Picking your provider from the list fills it in for you." },
    { code: "timeout", re: /timed? ?out|timeout/i,
      title: "The mail server didn't answer in time", what: "The connection started but nothing came back.", fix: () => "Check your internet or VPN, and that the port number is right (993 for incoming, 465 or 587 for outgoing). Then try again." },
    { code: "refused", re: /connection refused|errno 111|actively refused|network is unreachable/i,
      title: "The mail server refused the connection", what: "Something answered but wouldn't let this app in on that port.", fix: () => "Use the provider preset so the port and security type are right (usually 993 with SSL for incoming, 465 SSL or 587 STARTTLS for outgoing)." },
    { code: "tls", re: /wrong version number|ssl|tls|certificate|handshake|unexpected eof|eof occurred/i,
      title: "Secure connection problem", what: "The app and the server couldn't agree on how to encrypt the connection.", fix: () => "Try the other security setting for that port (SSL for 993 and 465, STARTTLS for 587). If you use a self-signed server, that may be the cause." },
    { code: "quota", re: /over quota|mailbox is full|quota exceeded|\b552\b|storage limit/i,
      title: "A mailbox is full", what: "Your provider says there's no space left.", fix: () => "Free up space in the mailbox (empty Trash and Spam), then try again." },
    { code: "recipient", re: /recipient|user unknown|no such user|invalid address|\b550\b|\b553\b|mailbox unavailable|address rejected/i,
      title: "That address was rejected", what: "The provider says it can't deliver to one of the addresses.", fix: () => "Check the To, Cc and Bcc addresses for typos." },
    { code: "limit", re: /too many|rate limit|\b421\b|\b451\b|\b454\b|try again later|temporar/i,
      title: "Your provider asked you to slow down", what: "Too many requests in a short time, or a temporary problem on their side.", fix: () => "Wait a few minutes and try again." },
    { code: "locked", re: /not unlocked|unlock|passphrase|no (?:saved )?(?:password|credentials)|session/i,
      title: "This mail account is locked", what: "LifeLedger keeps mail passwords encrypted until you unlock them.", fix: () => "Press Unlock and enter your Mail Master Passphrase, then try again." },
  ];
  function explain(raw, provider) {
    const text = String((raw && raw.message) || raw || "").trim();
    for (const r of RULES) if (r.re.test(text)) return { code: r.code, title: r.title, what: r.what, fix: r.fix(String(provider || "").toLowerCase()), raw: text };
    return { code: "unknown", title: "Something went wrong talking to your mail provider", what: "The provider returned an error this app doesn't recognise.", fix: "Try again in a minute. If it keeps happening, press Test Connection in the account settings and check the details.", raw: text };
  }
  function line(raw, provider) { const e = explain(raw, provider); return `${e.title}. ${e.what} ${e.fix}`; }
  root.LL_MAILHELP = { explain, line };
})(typeof window !== "undefined" ? window : globalThis);
