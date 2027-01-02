
/* The Quant Archive in-browser PDF reader.
   pdf.js is vendored under assets/ (Apache-2.0, see LICENSE.pdfjs) and the
   PDF itself streams straight from arXiv, which serves PDFs with
   Access-Control-Allow-Origin: * and byte ranges, so the papers are never
   rehosted. The [ Read in browser ] button is a real link to the PDF, so with
   JavaScript off the paper is still one click away. */
import * as pdfjsLib from "./pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc =
  new URL("./pdf.worker.min.mjs", import.meta.url).href;

var ZOOMS = [0.75, 1.0, 1.25, 1.5, 2.0];
var zoomIdx = 1;
var dpr = Math.min(window.devicePixelRatio || 1, 2);

var doc = null;
var loadTask = null;
var renderErrorShown = false;
var slots = [];
var current = 1;
var fit = 1.0;
var p1w = 612, p1h = 792;
var io = null;
var spyTimer = null;

var btn = document.getElementById("read-btn");
var reader = document.getElementById("reader");
var frame = document.getElementById("reader-frame");
var statusEl = document.getElementById("reader-status");
var counterEl = document.getElementById("rc-counter");

function status(msg) {
  statusEl.hidden = !msg;
  statusEl.textContent = msg || "";
}

function pad(n) {
  n = String(n);
  while (n.length < 2) n = " " + n;
  return n;
}

function setCounter() {
  counterEl.textContent = "Page " + pad(current) +
    " of " + (doc ? pad(doc.numPages) : "--");
}

function pageScale() { return fit * ZOOMS[zoomIdx]; }

function noop() {}

function renderFailed(n) {
  if (renderErrorShown) return;
  renderErrorShown = true;
  status("Page " + n + " could not be rendered here. " +
         "Use the [ Download PDF ] link above instead.");
}

function open(url) {
  if (doc) return;
  reader.hidden = false;
  btn.style.display = "none";
  status("Loading document...");
  loadTask = pdfjsLib.getDocument({
    url: url, rangeChunkSize: 65536, disableAutoFetch: true
  });
  loadTask.onProgress = function (d) {
    if (d.total) status("Loading... " + Math.round(100 * d.loaded / d.total) + "%");
  };
  var task = loadTask;
  task.promise.then(function (d) {
    if (loadTask !== task) return;  // closed (and maybe reopened) meanwhile
    doc = d;
    renderErrorShown = false;
    status("");
    window.addEventListener("scroll", spy);
    window.addEventListener("keydown", onKey);
    buildStack();
  }, function () {
    if (loadTask === task) loadTask = null;
    if (reader.hidden) return;  // user already closed; stay quiet
    status("The PDF could not be displayed in the browser. " +
           "Use the [ Download PDF ] link instead.");
  });
}

function buildStack() {
  doc.getPage(1).then(function (p1) {
    var vp1 = p1.getViewport({ scale: 1 });
    p1w = vp1.width;
    p1h = vp1.height;
    fit = (frame.clientWidth - 16) / p1w;
    frame.innerHTML = "";
    slots = [];
    if (io) io.disconnect();
    io = new IntersectionObserver(onApproach, { rootMargin: "400px 0px" });
    var h = Math.round(p1h * pageScale());
    for (var i = 1; i <= doc.numPages; i++) {
      var slot = document.createElement("div");
      slot.className = "reader-slot";
      slot.dataset.page = i;
      slot.dataset.rendered = "";
      slot.style.height = h + "px";
      var ph = document.createElement("div");
      ph.className = "reader-placeholder";
      ph.textContent = "Page " + i;
      slot.appendChild(ph);
      frame.appendChild(slot);
      io.observe(slot);
      slots.push(slot);
    }
    current = 1;
    setCounter();
    scrollToPage(1);
    renderSlot(slots[0]);  // first page now; IO + scroll render the rest
  }, noop);
}

function onApproach(entries) {
  entries.forEach(function (e) {
    if (e.isIntersecting) renderSlot(e.target);
  });
}

function renderSlot(slot) {
  if (!doc) return;
  var n = Number(slot.dataset.page);
  var want = pageScale();
  if (slot.dataset.rendered === String(want)) return;
  doc.getPage(n).then(function (page) {
    if (!doc || slot.dataset.rendered === String(want)) return;
    var vpCss = page.getViewport({ scale: want });
    var vpPix = page.getViewport({ scale: want * dpr });
    var canvas = document.createElement("canvas");
    canvas.width = Math.floor(vpPix.width);
    canvas.height = Math.floor(vpPix.height);
    canvas.style.width = Math.floor(vpCss.width) + "px";
    canvas.style.height = Math.round(vpCss.height) + "px";
    canvas.setAttribute("aria-hidden", "true");
    return page.render({
      canvasContext: canvas.getContext("2d"), viewport: vpPix
    }).promise.then(function () {
      if (!doc) return;
      slot.innerHTML = "";
      slot.appendChild(canvas);
      slot.style.height = "";
      slot.dataset.rendered = String(want);
    });
  }, function () { renderFailed(n); }).catch(function () { renderFailed(n); });
}

function rezoom(delta) {
  if (!doc) return;
  var next = zoomIdx + delta;
  if (next < 0 || next >= ZOOMS.length) return;
  zoomIdx = next;
  var h = Math.round(p1h * pageScale());
  slots.forEach(function (s) {
    s.dataset.rendered = "";
    s.style.height = h + "px";
    if (s.querySelector("canvas")) {
      s.innerHTML = "";
      var ph = document.createElement("div");
      ph.className = "reader-placeholder";
      ph.textContent = "Page " + s.dataset.page;
      s.appendChild(ph);
    }
  });
  slots.forEach(function (s) {
    var r = s.getBoundingClientRect();
    if (r.bottom > -800 && r.top < window.innerHeight + 800) renderSlot(s);
  });
}

function scrollToPage(n) {
  if (!doc || n < 1 || n > slots.length) return;
  current = n;
  slots[n - 1].scrollIntoView({ block: "start" });
  setCounter();
}

function spy() {
  if (!doc) return;
  if (spyTimer) return;
  spyTimer = window.setTimeout(function () {
    spyTimer = null;
    var line = window.innerHeight * 0.35;
    for (var i = slots.length - 1; i >= 0; i--) {
      if (slots[i].getBoundingClientRect().top <= line) {
        if (current !== i + 1) { current = i + 1; setCounter(); }
        break;
      }
    }
    // Scroll also drives rendering: some environments throttle
    // IntersectionObserver, but scroll events still fire.
    var vh = window.innerHeight;
    for (var j = 0; j < slots.length; j++) {
      var r = slots[j].getBoundingClientRect();
      if (r.bottom > -vh && r.top < vh * 2) renderSlot(slots[j]);
    }
  }, 150);
}

function closeReader() {
  if (io) { io.disconnect(); io = null; }
  // pdf.js v6: destroy() lives on the loading task, not the document proxy.
  // Null our refs first and swallow any destroy error so the UI teardown
  // below always runs.
  var task = loadTask;
  loadTask = null;
  doc = null;
  if (task) {
    try {
      var p = task.destroy();
      if (p && p.catch) p.catch(noop);
    } catch (e) { /* already destroyed or worker gone: fine */ }
  }
  slots = [];
  frame.innerHTML = "";
  reader.hidden = true;
  btn.style.display = "";
  window.removeEventListener("scroll", spy);
  window.removeEventListener("keydown", onKey);
}

function onKey(e) { if (e.key === "Escape") closeReader(); }

if (btn && reader) {
  btn.addEventListener("click", function (e) {
    e.preventDefault();
    open(btn.getAttribute("href"));
  });
  document.getElementById("rc-first").addEventListener("click", function () { scrollToPage(1); });
  document.getElementById("rc-prev").addEventListener("click", function () { scrollToPage(current - 1); });
  document.getElementById("rc-next").addEventListener("click", function () { scrollToPage(current + 1); });
  document.getElementById("rc-last").addEventListener("click", function () { scrollToPage(slots.length); });
  document.getElementById("rc-zout").addEventListener("click", function () { rezoom(-1); });
  document.getElementById("rc-zin").addEventListener("click", function () { rezoom(1); });
  document.getElementById("rc-close").addEventListener("click", closeReader);
  window.addEventListener("keydown", onKey);
  setCounter();
}
