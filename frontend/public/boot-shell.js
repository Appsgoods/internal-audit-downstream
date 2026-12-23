// Loading shell pra-React: logo/nama terakhir dari cache branding.
(function () {
  try {
    var cached = JSON.parse(localStorage.getItem("ia.branding") || "null");
    if (!cached) return;
    var logo = document.getElementById("boot-logo");
    if (logo) {
      // Ikuti logo aktif: pakai logo kustom dari cache bila valid; jika tidak,
      // biarkan ikon sistem bawaan (jangan disembunyikan). Cache lama yang
      // menunjuk aset logo yang sudah dihapus diabaikan.
      var cachedLogo = typeof cached.logoUrl === "string" ? cached.logoUrl : "";
      var safeLogo = cachedLogo.indexOf("/api/branding/logo") === 0 || cachedLogo === "/assets/system-icon.svg" ? cachedLogo : "";
      if (safeLogo) logo.src = safeLogo;
    }
    if (cached.name) {
      var name = document.getElementById("boot-name");
      if (name) name.textContent = cached.name;
    }
    if (cached.subtitle) {
      var sub = document.getElementById("boot-sub");
      if (sub) sub.textContent = cached.subtitle;
    }
    // Samakan theme-color dengan tema efektif (lihat theme-init.js).
    var isDark = document.documentElement.dataset.theme === "dark";
    var color = isDark ? "#090E1A" : "#EAEFF1";
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) metas[i].setAttribute("content", color);
  } catch (e) { /* abaikan */ }
})();
