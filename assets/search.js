
/* The Quant Archive search: client-side search over papers.json.
   Two modes: metadata (titles/authors/abstracts/topics) and inside-papers
   (the extracted full text under text/<id>.txt, ranked by hit count with a
   highlighted passage). The archive is fully browsable without JavaScript;
   this only powers search.html (progressive enhancement). */
(function () {
  "use strict";

  var TEXT_CAP = 80;  // newest N papers get their text fetched per text search

  function esc(s) {
    var div = document.createElement("div");
    div.appendChild(document.createTextNode(s == null ? "" : String(s)));
    return div.innerHTML;
  }

  function setStatus(msg) {
    var el = document.getElementById("search-status");
    if (el) el.textContent = msg;
  }

  function renderList(html) {
    var out = document.getElementById("search-results");
    if (out) out.innerHTML = html;
  }

  var params = new URLSearchParams(location.search);
  var q = (params.get("q") || "").trim();
  var subject = params.get("subject") || "";
  var mode = params.get("mode") === "text" ? "text" : "meta";

  if (q) document.getElementById("q").value = q;
  if (subject) document.getElementById("subject").value = subject;
  if (mode === "text") {
    var t = document.getElementById("mode-text");
    var m = document.getElementById("mode-meta");
    if (t) { t.checked = true; }
    if (m) { m.checked = false; }
  }

  function isNew(p) {
    if (!p.posted_at) return false;
    var t = new Date(p.posted_at).getTime();
    return Date.now() - t < 7 * 24 * 3600 * 1000;
  }

  function metaSearch(papers, q, subject) {
    if (subject) {
      papers = papers.filter(function (p) { return p.cluster === subject; });
    }
    if (q) {
      var terms = q.toLowerCase().split(/\s+/);
      papers = papers.filter(function (p) {
        var hay = (
          p.title + " " + (p.authors || []).join(" ") + " " +
          p.abstract + " " + p.topic
        ).toLowerCase();
        return terms.every(function (t) { return hay.indexOf(t) >= 0; });
      });
    }
    papers.sort(function (a, b) {
      return (b.posted_at || "").localeCompare(a.posted_at || "");
    });
    setStatus(papers.length + " paper" + (papers.length === 1 ? "" : "s") +
              " matched.");
    var rows = papers.map(function (p) {
      var nw = isNew(p) ? ' <span class="new">NEW!</span>' : "";
      return (
        "<tr><td>" + esc(p.posted_date || "?") + "</td>" +
        "<td><a href=\"paper/" + esc(p.id) + ".html\">" + esc(p.title) + "</a>" + nw + "</td>" +
        "<td>" + esc(p.cluster_name) + "</td>" +
        "<td>" + esc((p.authors || []).join(", ")) + "</td></tr>"
      );
    }).join("");
    renderList(papers.length
      ? "<table class=\"list\"><tr><th>Date</th><th>Title</th><th>Subject</th><th>Authors</th></tr>" +
        rows + "</table>"
      : "<p class=\"center\">No papers matched your search.</p>");
  }

  function snippetOf(text, terms, firstIdx) {
    var start = Math.max(0, firstIdx - 70);
    var raw = text.substr(start, 240);
    var html = esc(raw);
    terms.forEach(function (t) {
      var et = esc(t);
      html = html.split(et).join("<mark>" + et + "</mark>");
    });
    return (start > 0 ? "..." : "") + html + "...";
  }

  function textSearch(papers, terms) {
    // newest first, capped: each text search fetches at most TEXT_CAP files.
    papers = papers.slice().sort(function (a, b) {
      return (b.posted_at || "").localeCompare(a.posted_at || "");
    }).slice(0, TEXT_CAP);
    var searched = papers.length;
    setStatus("Searching inside " + searched + " papers...");
    Promise.all(papers.map(function (p) {
      return fetch("text/" + p.id + ".txt")
        .then(function (r) { return r.ok ? r.text() : ""; })
        .catch(function () { return ""; })
        .then(function (t) { return { p: p, t: t }; });
    })).then(function (rows) {
      var scored = [];
      rows.forEach(function (row) {
        if (!row.t) return;
        var low = row.t.toLowerCase();
        var count = 0, firstIdx = -1;
        terms.forEach(function (t) {
          var idx = 0, c = 0;
          while ((idx = low.indexOf(t, idx)) >= 0) {
            c++;
            if (firstIdx < 0) firstIdx = idx;
            idx += t.length;
          }
          count += c;
        });
        if (count > 0) {
          scored.push({ p: row.p, count: count, text: row.t, firstIdx: firstIdx });
        }
      });
      scored.sort(function (a, b) {
        return b.count - a.count ||
          (b.p.posted_at || "").localeCompare(a.p.posted_at || "");
      });
      setStatus(scored.length + " paper" + (scored.length === 1 ? "" : "s") +
                " matched inside their full text.");
      var html = scored.map(function (s) {
        return (
          "<p><a href=\"paper/" + esc(s.p.id) + ".html\">" + esc(s.p.title) +
          "</a> - " + s.count + " passage" + (s.count === 1 ? "" : "s") +
          " (" + esc(s.p.cluster_name) + ")</p>" +
          "<p class=\"snippet small\">" + snippetOf(s.text, terms, s.firstIdx) + "</p>"
        );
      }).join("");
      renderList(html ||
        "<p class=\"center\">No paper full text matched. Papers without " +
        "extracted text are skipped; try Titles and abstracts mode.</p>");
    });
  }

  fetch("papers.json")
    .then(function (r) { return r.json(); })
    .then(function (data) {
      var papers = data.papers || [];
      if (subject) {
        papers = papers.filter(function (p) { return p.cluster === subject; });
      }
      if (mode === "text") {
        if (!q) {
          setStatus("Enter a query to search inside papers.");
          renderList("");
          return;
        }
        textSearch(papers, q.toLowerCase().split(/\s+/).filter(Boolean));
        return;
      }
      metaSearch(papers, q, subject);
    })
    .catch(function () {
      setStatus("Search is temporarily unavailable. Browse by subject instead.");
    });

  function isNew(p) {
    if (!p.posted_at) return false;
    var t = new Date(p.posted_at).getTime();
    return Date.now() - t < 7 * 24 * 3600 * 1000;
  }
})();
