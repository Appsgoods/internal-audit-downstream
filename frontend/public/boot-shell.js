// Loading shell pra-React: logo/nama terakhir dari cache branding.
(function () {
  try {
    var cached = JSON.parse(localStorage.getItem("ia.branding") || "null");
    if (!cached) return;
    var logo = document.getElementById("boot-logo");
    if (logo) {
      if (cached.logoUrl) logo.src = cached.logoUrl;
      else logo.style.display = "none";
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
