// Mozilla User Preferences — Firefox (user.js)
//
// ============================================================================
// HOW user.js WORKS: re-applied at EVERY startup. A pref set here cannot be
// permanently changed via about:config (it snaps back), and REMOVING a line
// does NOT revert the pref — the old value persists in prefs.js until you
// change it manually or delete the line plus the pref.
// ============================================================================

//! ---- Baycat Specific --------------------------------------
// user_pref("sidebar.updatedBookmarks.enabled", true); // Needed for Baycat side panel Bookmarks
// user_pref("sidebar.openTabsPanel.enabled", true); // Needed for Baycat side panel Open Tabs
user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true); // Needed for userChrome.css
user_pref("sidebar.position_start", false); // Move the native Firefox sidebar to the right
user_pref("baycat.sidePanel.stockPanels", "bookmarks,history,downloads"); // bookmarks,history,downloads,syncedtabs,opentabs


//! ---- Warnings --------------------------------------------------------------
user_pref("browser.aboutConfig.showWarning", false); // skip the about:config warning page
user_pref("browser.preferences.config_warning.donottrackheader.dismissed", true); // "Do not track" message dismissed


//! ---- Safe browsing ---------------------------------------------------------
user_pref("beacon.enabled", false); // blocks navigator.sendBeacon()
user_pref("permissions.manager.defaultsUrl", ""); // don't load built-in default site permissions /* Default: resource://app/defaults/permissions */
user_pref("browser.pagethumbnails.capturing_disabled", true); // stop saving page snapshot thumbnails


//! ---- Block AI features ------------------------------------------------------
user_pref("browser.ai.control.default", "blocked"); // block all AI features not named below
user_pref("browser.ai.control.linkPreviewKeyPoints", "blocked"); // no AI link summaries
user_pref("browser.ai.control.pdfjsAltText", "blocked"); // no AI alt-text generation in PDF viewer
user_pref("browser.ai.control.sidebarChatbot", "blocked"); // no AI chatbot in sidebar
user_pref("browser.ai.control.smartTabGroups", "blocked"); // no AI tab-group naming
user_pref("browser.ai.control.smartWindow", "blocked"); // no smart-window suggestions
user_pref("browser.ai.control.speechRecognition", "blocked"); // no speech recognition
user_pref("browser.ai.control.translations", "blocked"); // no AI translations


//! ---- Network and Security ----------------------------------------------------
user_pref("dom.security.https_only_mode", true); // upgrade every http:// page to https://
user_pref("dom.security.https_only_mode_ever_enabled", true); // state marker so HTTPS-Only is treated as always-on
user_pref("dom.security.https_only_mode_send_http_background_request", false); // don't probe the http version in the background
user_pref("browser.send_pings", false); // ignore hyperlinks' ping= tracking beacons
// user_pref("network.dns.disablePrefetch", true); // no speculative DNS lookups
// user_pref("network.dns.disablePrefetchFromHTTPS", true); // no DNS prefetch from secure pages either
// user_pref("network.prefetch-next", false); // ignore <link rel="prefetch">
// user_pref("network.http.speculative-parallel-limit", 0); // no speculative parallel connections
// user_pref("browser.places.speculativeConnect.enabled", false); // don't preconnect to URLs from history/bookmarks
// user_pref("browser.urlbar.speculativeConnect.enabled", false); // don't preconnect to typed/autocomplete URLs
// user_pref("browser.send_pings", false); // ignore hyperlinks' ping= tracking beacons
// user_pref("media.peerconnection.enabled", false); // disable WebRTC entirely
user_pref("network.http.max-connections", 1200); // global concurrent-connection cap (default 900)
user_pref("network.http.max-persistent-connections-per-server", 10); // per-host connection cap (default 6)
user_pref("network.auth.subresource-http-auth-allow", 1); // HTTP auth prompts only from same-origin subresources
user_pref("security.ssl.require_safe_negotiation", true); // refuse unsafe TLS renegotiation
user_pref("security.tls.enable_0rtt_data", false); // no TLS 1.3 zero-round-trip early data (replay risk)
user_pref("security.cert_pinning.enforcement_level", 2); // strict certificate-pinning enforcement (default 1)
user_pref("security.ssl.treat_unsafe_negotiation_as_broken", true); // mark weak-TLS pages as insecure in UI
user_pref("browser.xul.error_pages.expert_bad_cert", true); // show details/buttons on bad-certificate pages
user_pref("security.tls.version.max", 3); // permit TLS 1.2


//! ---- Privacy -------------------------------------------------------------------
user_pref("privacy.annotate_channels.strict_list.enabled", true); // use the strict list when annotating channels
user_pref("privacy.bounceTrackingProtection.hasMigratedUserActivationData", true); // one-time migration marker (bounce protection)
user_pref("privacy.bounceTrackingProtection.mode", 1); // enables bounce-tracking protection
user_pref("privacy.clearOnShutdown_v2.formdata", true); // clear form data when Firefox closes
user_pref("privacy.donottrackheader.enabled", true); // send the DNT header (largely ignored by sites)
user_pref("privacy.fingerprintingProtection", true); // fingerprinting protection (RFP-lite)
user_pref("privacy.globalprivacycontrol.enabled", true); // send GPC "do not sell/share" signal
user_pref("privacy.query_stripping.enabled", true); // strip tracking parameters from URLs
user_pref("privacy.query_stripping.enabled.pbmode", true); // query stripping in private windows too
user_pref("extensions.htmlaboutaddons.recommendations.enabled", false); // no recommended/sponsored add-ons in AMO views
user_pref("browser.dataFeatureRecommendations.enabled", false); // no feature recommendation popups
user_pref("browser.discovery.enabled", false); // no tile/analytics from recommendation components
user_pref("app.shield.optoutstudies.enabled", false); // no Mozilla studies
user_pref("app.normandy.enabled", false); // no SHIELD/recipe delivery
user_pref("app.normandy.api_url", ""); // SHIELD server endpoint emptied
user_pref("browser.tabs.crashReporting.sendReport", false); // don't send tab-crash reports
user_pref("browser.privatebrowsing.forceMediaMemoryCache", true); // keep media cache in RAM in private mode
// user_pref("media.memory_cache_max_size", 32768); // larger in-memory media cache (default 8192)
user_pref("toolkit.coverage.opt-out", true); // opt out of usage-coverage telemetry


//! ---- Telemetry & Data Reporting -------------------------------------------------------------------
user_pref("toolkit.telemetry.coverage.opt-out", true); // opt out of telemetry coverage pings
user_pref("toolkit.telemetry.dap.helper.url", ""); // DAP helper endpoint emptied /* Default: https://dap.services.mozilla.com */
user_pref("toolkit.telemetry.dap.leader.url", ""); // DAP leader endpoint emptied /* Default: https://dap-09-3.api.divviup.org */
user_pref("toolkit.telemetry.unified", false); // master switch for the unified telemetry pipeline
user_pref("toolkit.telemetry.archive.enabled", false); // no archived telemetry events
user_pref("toolkit.telemetry.bhrPing.enabled", false); // no background-hang-report ping
user_pref("toolkit.telemetry.newProfilePing.enabled", false); // no new-profile ping
user_pref("toolkit.telemetry.firstShutdownPing.enabled", false); // no first-shutdown ping
user_pref("toolkit.telemetry.shutdownPingSender.enabled", false); // no shutdown ping
user_pref("toolkit.telemetry.updatePing.enabled", false); // no update ping
user_pref("datareporting.healthreport.uploadEnabled", false); // no health-report upload
user_pref("datareporting.policy.dataSubmissionEnabled", false); // master switch for all data submission


//! ---- Container Tabs ----------------------------------------------------------------
user_pref("privacy.userContext.enabled", true); // enable container tabs
user_pref("privacy.userContext.ui.enabled", true); // show container UI (menus, "Reopen in…")


//! ---- Tracking Protection ------------------------------------------------------------
user_pref("browser.contentblocking.category", "strict"); // ETP set to Strict mode
user_pref("privacy.trackingprotection.allow_list.convenience.enabled", false); // don't auto-add the convenience allowlist
user_pref("privacy.trackingprotection.allow_list.hasMigratedCategoryPrefs", true); // one-time migration marker
user_pref("privacy.trackingprotection.allow_list.hasUserInteractedWithETPSettings", true); // stops ETP resetting your choices
user_pref("privacy.trackingprotection.consentmanager.skip.pbmode.enabled", false); // consent-manager blocking NOT skipped in private windows
user_pref("privacy.trackingprotection.emailtracking.enabled", true); // block email trackers
user_pref("privacy.trackingprotection.enabled", true); // block content trackers (all windows)
user_pref("privacy.trackingprotection.socialtracking.enabled", true); // block social-media trackers


//! ---- New Tab Page ---------------------------------------------------------------------
user_pref("browser.newtabpage.activity-stream.showSponsored", false); // no sponsored tiles
user_pref("browser.newtabpage.activity-stream.showSponsoredCheckboxes", false); // no sponsored-topics checkboxes
user_pref("browser.newtabpage.activity-stream.feeds.section.topstories", false); // no "recommended stories" feed
user_pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons", false); // no add-on recommendations (CFR)
user_pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features", false); // no feature recommendations (CFR)
user_pref("browser.newtabpage.activity-stream.section.highlights.includeDownloads", false); // don't show downloads in highlights
user_pref("browser.newtabpage.activity-stream.section.highlights.includeVisited", false); // don't show visited pages in highlights
user_pref("browser.newtabpage.activity-stream.feeds.telemetry", false); // no telemetry from new-tab feeds
user_pref("browser.newtabpage.activity-stream.telemetry", false); // no telemetry from the new-tab page
user_pref("browser.newtabpage.storageVersion", 1); // new-tab storage schema version marker