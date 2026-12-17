// Dijalankan di <head> SEBELUM paint pertama (CSP: script-src 'self').
(function () {
  try {
    var mode = localStorage.getItem("ia_ds_theme") || "system";
    var dark = mode === "dark" || (mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    // Selaraskan kedua meta theme-color (media light/dark) dengan tema efektif
    // agar pilihan manual pengguna tetap dihormati sebelum React dimuat.
    var color = dark ? "#090E1A" : "#EAEFF1";
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) metas[i].setAttribute("content", color);
    var density = localStorage.getItem("ia_ds_density");
    if (density) document.documentElement.dataset.density = density;
  } catch (e) { /* abaikan */ }
})();
