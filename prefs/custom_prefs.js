// Custom Mozilla User Preferences
//
// =============================================================================
// When the Baycat installer is run, these prefs are copied to the end of the
// user.js file. You can override these, or simply add ones unique to you.
// i.e. theme, DOH provider, etc.
//
// Name: Baycat custom_prefs.js
// Version: 1
// URL: https://github.com/thefella/Baycat/
//
// Overrides user.js. Locked prefs found in baycat.cfg cannot be overridden here.
//
// =============================================================================


//! ---- Debugging -------------------------------------------------------------
user_pref("_baycat.custompref", "01: lip my stocking.");


//! ---- Custom Preferences ----------------------------------------------------

// Examples:
//user_pref("baycat.findbar.top", true); // move Find Bar to the top
//user_pref("browser.helperApps.deleteTempFileOnExit", true); // delete temp copies of opened downloads on exit
//user_pref("browser.startup.page", 3); // 0 = blank, 1 = homepage, 3 = restore previous session
//user_pref("browser.toolbars.bookmarks.visibility", "never"); // never show the bookmarks toolbar
//user_pref("findbar.highlightAll", true); // in-page find highlights all matches
