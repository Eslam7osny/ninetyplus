(function () {
  try {
    var t = localStorage.getItem("pp_theme");
    document.documentElement.dataset.theme = t === "light" ? "light" : "dark";
    if (localStorage.getItem("pp_lang") === "ar") {
      document.documentElement.lang = "ar";
      document.documentElement.dir = "rtl";
    }
    var m = document.querySelector('meta[name="theme-color"]');
    if (m && t === "light") m.setAttribute("content", "#F4F7FB");
  } catch (e) { /* storage unavailable */ }
})();
