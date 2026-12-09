// Mozilla User Preferences
//
// =============================================================================
// How user.js works: re-applied at EVERY startup. A pref set here cannot be
// permanently changed via about:config (it snaps back), and REMOVING a line
// does NOT revert the pref — the old value persists in prefs.js until you
// change it manually or delete the line plus the pref.
//
// Name: Baycat user.js
// Version: 6
// URL: https://github.com/thefella/Baycat/
//
// Telemetry 📡
// Serious threats to telemetry are in lockPref in the baycat.cfg file.
// (Mozilla have a habit of resetting a lot of these prefs)
//
// Baycat 🐈‍⬛
// Baycat-specific config settings are in the baycat.cfg file as well.
//
// =============================================================================


//! ---- Debugging -------------------------------------------------------------
user_pref("_baycat.userpref", "01: he could grip it by the husk!");


//! ---- Baycat-Related Firefox Settings ---------------------------------------
user_pref("sidebar.position_start", false); // move native Firefox sidebar to the right - semi-related to Baycat sidePanel


//! ---- Container Tabs --------------------------------------------------------
user_pref("_baycat.userpref", "02: it's not a question of where he grips it."); // debugging
user_pref("privacy.userContext.enabled", true); // enable container tabs
user_pref("privacy.userContext.ui.enabled", true); // show container UI (menus, "Reopen in…")
user_pref("privacy.containers.switchDuringNavigation.enabled", true); // Auto-select containers based on URL


//! ---- Updates ---------------------------------------------------------------
user_pref("_baycat.userpref", "03: it's a simple question of weight ratios."); // debugging
user_pref("app.update.auto", false); // no silent browser auto-updates
user_pref("extensions.update.autoUpdateDefault", true); // add-ons still auto-update by default


//! ---- Warnings --------------------------------------------------------------
user_pref("_baycat.userpref", "04: a five ounce bird could not carry a one pound coconut."); // debugging
user_pref("browser.aboutConfig.showWarning", false); // skip the about:config warning page
user_pref("browser.preferences.config_warning.donottrackheader.dismissed", true); // "Do not track" message dismissed


//! ---- Safe Browsing ---------------------------------------------------------
user_pref("_baycat.userpref", "05: in order to maintain air-speed velocity"); // debugging
//user_pref("beacon.enabled", false); // blocks navigator.sendBeacon()
user_pref("permissions.manager.defaultsUrl", ""); // don't load built-in default site permissions /* Default: resource://app/defaults/permissions */
user_pref("browser.pagethumbnails.capturing_disabled", true); // stop saving page snapshot thumbnails
user_pref("browser.safebrowsing.downloads.remote.enabled", false); // stop reporting back to Google


//! ---- Block AI features -----------------------------------------------------
user_pref("_baycat.userpref", "06: a swallow needs to beat its wings 43 times every second, right?"); // debugging
user_pref("browser.ai.control.linkPreviewKeyPoints", "blocked"); // no AI link summaries
user_pref("browser.ai.control.pdfjsAltText", "blocked"); // no AI alt-text generation in PDF viewer
user_pref("browser.ai.control.sidebarChatbot", "blocked"); // no AI chatbot in sidebar
user_pref("browser.ai.control.smartTabGroups", "blocked"); // no AI tab-group naming
user_pref("browser.ai.control.smartWindow", "blocked"); // no smart-window suggestions
user_pref("browser.ai.control.speechRecognition", "blocked"); // no speech recognition
user_pref("browser.ai.control.translations", "blocked"); // no AI translations
user_pref("browser.ai.control.generatedWidgets", "blocked"); // no AI-generated custom widgets
user_pref("browser.widgets.generated.enabled", false); // custom widgets generator (implementation side)
user_pref("browser.tabs.groups.smart.enabled", false); // no AI smart tab groups (engine side)
user_pref("browser.tabs.groups.smart.userEnabled", false); // no smart tab groups (user-facing side)
user_pref("browser.ai.control.default", "blocked"); // block all AI features
user_pref("browser.ml.enable", false); // machine learning
user_pref("browser.ml.chat.enabled", false); // ml chat
user_pref("browser.ml.chat.menu", false); // ml chat menu
user_pref("browser.ml.chat.page.footerBadge", false); // ml footer badge
user_pref("browser.ml.chat.page.menuBadge", false); // ml menu badge
user_pref("browser.ml.chat.shortcuts", false); // ml shortcuts
user_pref("browser.ml.chat.sidebar", false); // ml chat sidebar
user_pref("browser.ml.pageAssist.enabled", false); // ml page assist
user_pref("browser.ml.linkPreview.enabled", false); // ml link previews
user_pref("extensions.ml.enabled", false); // stop extensions using ml
user_pref("browser.ml.chat.hideLocalhost", true); // hide local connections to an LLM
//user_pref("sidebar.main.tools", "opentabs,bookmarks,history,syncedtabs,passwords"); // which tools in the side bar (default: opentabs,bookmarks,aichat,history,syncedtabs,passwords)


//! ---- Geolocation -----------------------------------------------------------
user_pref("_baycat.userpref", "07: it could be carried by an african swallow!"); // debugging
//user_pref("geo.enabled", false); // disable browser geolocation
//user_pref("permissions.default.geo", 3); // block new requests asking to access your location
user_pref("geo.provider.network.url", "https://api.beacondb.net/v1/geolocate"); // use BeaconDB instead of Google if geolocation is on
user_pref("geo.provider.ms-windows-location", false); // [WINDOWS]
user_pref("geo.provider.use_corelocation", false); // [MAC]
user_pref("geo.provider.use_geoclue", false); // [FF102+] [LINUX]


//! ---- Network and Security --------------------------------------------------
user_pref("_baycat.userpref", "08: an african swallow maybe, but not a european swallow."); // debugging
user_pref("dom.security.https_only_mode", true); // upgrade every http:// page to https://
user_pref("dom.security.https_only_mode_ever_enabled", true); // state marker so HTTPS-Only is treated as always-on
user_pref("dom.security.https_only_mode_send_http_background_request", false); // don't probe the http version in the background
user_pref("network.trr.mode", 3); // always use dns over https
user_pref("network.trr.uri", "https://firefox.dns.nextdns.io/"); // Firefox's built-in NextDNS preset
user_pref("network.dns.disablePrefetch", true); // no speculative DNS lookups
user_pref("network.dns.disablePrefetchFromHTTPS", true); // no DNS prefetch from secure pages either
user_pref("network.prefetch-next", false); // ignore <link rel="prefetch">
user_pref("network.http.speculative-parallel-limit", 0); // no speculative parallel connections
user_pref("network.http.max-connections", 1200); // global concurrent-connection cap (default 900)
user_pref("network.http.max-persistent-connections-per-server", 10); // per-host connection cap (default 6)
user_pref("network.http.max-urgent-start-excessive-connections-per-host", 5); // headroom for urgent-start requests (default 3)
user_pref("network.http.request.max-start-delay", 5); // caps how long the connection manager waits (default 10)
user_pref("network.auth.subresource-http-auth-allow", 1); // HTTP auth prompts only from same-origin subresources
user_pref("network.ssl_tokens_cache_capacity", 10240); // caches TLS session resumption tokens (default 8192)
user_pref("network.IDN_show_punycode", true); // Use Punycode in International Domain Names to stop spoofing
user_pref("network.file.disable_unc_paths", true); // potential proxy-bypass
user_pref("network.gio.supported-protocols", ""); // potential proxy-bypass
user_pref("network.proxy.socks_remote_dns", true); // DNS through proxy, not locally
user_pref("security.ssl.require_safe_negotiation", true); // refuse unsafe TLS renegotiation
user_pref("security.tls.enable_0rtt_data", false); // no TLS 1.3 zero-round-trip early data (replay risk)
//user_pref("security.cert_pinning.enforcement_level", 2); // strict certificate-pinning enforcement (default 1)
user_pref("security.ssl.treat_unsafe_negotiation_as_broken", true); // mark weak-TLS pages as insecure in UI
user_pref("browser.xul.error_pages.expert_bad_cert", true); // show details/buttons on bad-certificate pages
user_pref("browser.places.speculativeConnect.enabled", false); // don't preconnect to URLs from history/bookmarks
user_pref("browser.urlbar.speculativeConnect.enabled", false); // don't preconnect to typed/autocomplete URLs
user_pref("media.peerconnection.enabled", false); // disable WebRTC entirely
user_pref("pdfjs.enableScripting", false); // no JavaScript inside PDFs
// user_pref("security.tls.version.max", 4); // permit TLS 1.3


//! ---- Privacy ---------------------------------------------------------------
user_pref("_baycat.userpref", "09: that's my point."); // debugging
user_pref("privacy.resistFingerprinting.pbmode", true); // RFP in private windows only; FPP elsewhere
user_pref("privacy.annotate_channels.strict_list.enabled", true); // use the strict list when annotating channels
user_pref("privacy.bounceTrackingProtection.hasMigratedUserActivationData", true); // one-time migration marker (bounce protection)
user_pref("privacy.bounceTrackingProtection.mode", 1); // enables bounce-tracking protection
user_pref("privacy.clearOnShutdown_v2.formdata", true); // clear form data when Firefox closes
//user_pref("privacy.donottrackheader.enabled", true); // send the DNT header (largely ignored by sites)
user_pref("privacy.fingerprintingProtection", true); // fingerprinting protection (RFP-lite)
user_pref("privacy.globalprivacycontrol.enabled", true); // send GPC "do not sell/share" signal
user_pref("privacy.query_stripping.enabled", true); // strip tracking parameters from URLs
user_pref("privacy.query_stripping.enabled.pbmode", true); // query stripping in private windows too
user_pref("privacy.antitracking.isolateContentScriptResources", true); // disable injected referrer and storage access
user_pref("browser.dataFeatureRecommendations.enabled", false); // no feature recommendation popups
user_pref("browser.discovery.enabled", false); // no tile/analytics from recommendation components
user_pref("browser.download.start_downloads_in_tmp_dir", true); // download to temp dir, then move
user_pref("browser.download.manager.addToRecentDocs", false); // don't add downloads to recent docs
user_pref("browser.tabs.crashReporting.sendReport", false); // don't send tab-crash reports
user_pref("browser.privatebrowsing.forceMediaMemoryCache", true); // keep media cache in RAM in private mode
user_pref("browser.send_pings", false); // ignore hyperlinks' ping= tracking beacons
user_pref("browser.sessionstore.max_tabs_undo", 12); // closed-tab undo stack kept in sessionstore backups (default 25)
user_pref("app.shield.optoutstudies.enabled", false); // no Mozilla studies
user_pref("app.normandy.enabled", false); // no SHIELD/recipe delivery
user_pref("app.normandy.api_url", ""); // SHIELD server endpoint emptied
user_pref("dom.private-attribution.submission.enabled", false); // advertising attribution
user_pref("security.csp.reporting.enabled", false); // can leak information and help fingerprinting
user_pref("nimbus.rollouts.enabled", false); // turn off remote improvement
user_pref("privacy.window.maxInnerWidth", 1600); // window rounding - width
user_pref("privacy.window.maxInnerHeight", 900); // window rounding - height


//! ---- Captive Portal Reporting ----------------------------------------------
//user_pref("network.captive-portal-service.enabled", false); // captive portal detection
//user_pref("captivedetect.canonicalURL", ""); // empty url for portal detection probe
//user_pref("network.connectivity-service.enabled", false); // captive portal masquerading as connectivity


//! ---- In-App Advertising ----------------------------------------------------
user_pref("_baycat.userpref", "10: But then of course, african swallows are non-migratory."); // debugging
user_pref("browser.vpn_promo.enabled", false); // vpn promo
user_pref("browser.privatebrowsing.vpnpromourl", ""); // vpn promo url
user_pref("browser.preferences.moreFromMozilla", false); // hide More From Mozilla in settings


//! ---- Tracking Protection ---------------------------------------------------
user_pref("_baycat.userpref", "11: so, they couldn't bring a coconut back anyway."); // debugging
user_pref("browser.contentblocking.category", "strict"); // enhanced tracking protection - strict
user_pref("privacy.trackingprotection.allow_list.convenience.enabled", false); // don't auto-add the convenience allowlist
user_pref("privacy.trackingprotection.allow_list.hasMigratedCategoryPrefs", true); // one-time migration marker
user_pref("privacy.trackingprotection.allow_list.hasUserInteractedWithETPSettings", true); // stops ETP resetting your choices
user_pref("privacy.trackingprotection.consentmanager.skip.pbmode.enabled", false); // consent-manager blocking NOT skipped in private windows
user_pref("privacy.trackingprotection.emailtracking.enabled", true); // block email trackers
user_pref("privacy.trackingprotection.enabled", true); // block content trackers (all windows)
user_pref("privacy.trackingprotection.socialtracking.enabled", true); // block social-media trackers


//! ---- Autofill --------------------------------------------------------------
user_pref("_baycat.userpref", "12: wait a minute!"); // debugging
user_pref("signon.autofillForms", false); // no form autofill from Firefox's password manager
user_pref("signon.rememberSignons", false); // never offer to save logins
user_pref("signon.management.page.breach-alerts.enabled", false); // no passwords stored, so no breach needed
user_pref("signon.formlessCapture.enabled", false); // stops password capture without real login forms
user_pref("extensions.formautofill.addresses.enabled", false); // no address autofill
user_pref("extensions.formautofill.creditCards.enabled", false); // no credit-card autofill
user_pref("browser.formfill.enable", false); // disable all form autofill


//! ---- New Tab Page ----------------------------------------------------------
user_pref("_baycat.userpref", "13: supposing two swallows carried it together?"); // debugging
user_pref("browser.newtabpage.activity-stream.showSponsored", false); // no sponsored tiles
user_pref("browser.newtabpage.activity-stream.showSponsoredTopSites", false); // hide sponsored sites
user_pref("browser.newtabpage.activity-stream.showSponsoredCheckboxes", false); // no sponsored-topics checkboxes
user_pref("browser.newtabpage.activity-stream.feeds.section.topstories", false); // no "recommended stories" feed
user_pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons", false); // no add-on recommendations (CFR)
user_pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features", false); // no feature recommendations (CFR)
user_pref("browser.newtabpage.activity-stream.section.highlights.includeDownloads", false); // don't show downloads in highlights
user_pref("browser.newtabpage.activity-stream.section.highlights.includeVisited", false); // don't show visited pages in highlights
user_pref("browser.newtabpage.activity-stream.feeds.telemetry", false); // no telemetry from new-tab feeds
user_pref("browser.newtabpage.activity-stream.telemetry", false); // no telemetry from the new-tab page
user_pref("browser.newtabpage.activity-stream.default.sites", ""); // remove default; you can still add your own
user_pref("browser.newtabpage.activity-stream.widgets.enabled", false); // remove widgets
user_pref("browser.newtabpage.activity-stream.improvesearch.topSiteSearchShortcuts", false); // no auto-added search-engine tiles in Top Sites
user_pref("browser.newtabpage.activity-stream.improvesearch.topSiteSearchShortcuts.searchEngines", ""); // no auto-added search-engine tiles in Top Sites


//! ---- URL Bar ---------------------------------------------------------------
user_pref("_baycat.userpref", "14: no, they'd have to have it on a line."); // debugging
user_pref("browser.urlbar.trimURLs", false); // always show https:// in the address bar
user_pref("browser.urlbar.quicksuggest.enabled", false); // url bar suggestions
user_pref("browser.urlbar.showSearchSuggestionsFirst", false); // history/bookmarks above search suggestions
user_pref("browser.urlbar.suggest.openpage", false); // don't suggest open tabs in urlbar
user_pref("browser.urlbar.suggest.quicksuggest.all", false); // no quick suggestions
user_pref("browser.urlbar.suggest.quicksuggest.sponsored", false); // no sponsored suggestions
user_pref("browser.urlbar.suggest.quicksuggest.nonsponsored", false); // no non-sponsored suggestions
user_pref("browser.urlbar.suggest.engines", false); // no "add search engine" offers in urlbar
user_pref("browser.urlbar.groupLabels.enabled", false); // no Firefox suggest
user_pref("browser.urlbar.trending.featureGate", false); // no trending suggestions
user_pref("browser.urlbar.addons.featureGate", false); // no add-on suggestions
user_pref("browser.urlbar.amp.featureGate", false); // no adMarketplace suggestions
user_pref("browser.urlbar.importantDates.featureGate", false); // no "important dates" suggestions
user_pref("browser.urlbar.market.featureGate", false); // no stock-market suggestions
user_pref("browser.urlbar.mdn.featureGate", false); // no MDN docs suggestions
user_pref("browser.urlbar.weather.featureGate", false); // no weather suggestions
user_pref("browser.urlbar.wikipedia.featureGate", false); // no Wikipedia suggestions
user_pref("browser.urlbar.yelp.featureGate", false); // no Yelp suggestions
user_pref("browser.urlbar.yelpRealtime.featureGate", false); // no realtime Yelp suggestions


//! ---- Extensions ------------------------------------------------------------
user_pref("_baycat.userpref", "15: well, simple!"); // debugging
user_pref("extensions.getAddons.showPane", false); // disable recommendation pane in about:addons
user_pref("extensions.htmlaboutaddons.recommendations.enabled", false); // no recommended/sponsored add-ons in AMO views
user_pref("extensions.postDownloadThirdPartyPrompt", false); // show download prompt even for recommended extensions
user_pref("extensions.enabledScopes", 5); // restricts where extensions can load from


//! ---- Media -----------------------------------------------------------------
user_pref("_baycat.userpref", "16: they'd just use a strand of creeper!"); // debugging
//user_pref("media.autoplay.default", 5); // stop media autoplaying


//! ---- Performance -----------------------------------------------------------
user_pref("_baycat.userpref", "17: What, held under the dorsal guiding feathers?"); // debugging
user_pref("content.notify.interval", 100000); // reflow batching interval (.10s) (default 120000 / .12s)
user_pref("gfx.content.skia-font-cache-size", 20); // font rasterisation cache (default 5)
//user_pref("image.mem.decode_bytes_at_a_time", 32768); // larger image decode chunks (default 16384);
user_pref("browser.cache.disk.enable", false); // use RAM not disk
user_pref("media.memory_cache_max_size", 65536); // larger in-memory media cache (default 8192)


//! ---- Misc ------------------------------------------------------------------
user_pref("browser.uitour.enabled", false); // stop ui tour
user_pref("dom.disable_window_move_resize", true); // stop js changing windows


//! ---- Debugging -------------------------------------------------------------
user_pref("_baycat.userpref", "SUCCESS: well, why not?"); // all added
