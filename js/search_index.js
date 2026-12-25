/* Lazy pre-tokenized search index — file://-compatible.
 * Exposes window.PYQ_SEARCH_INDEX.
 * Built ONLY on the user's first keyword search (zero cold-startup overhead).
 */
(function () {
  "use strict";

  var built = false;
  var blobs = [];       // pre-lowercased concatenation per row index
  var ids = [];         // row id per row index
  var postings = Object.create(null); // token -> array of row indices
  var TOKEN_RE = /[a-z0-9]+/g;

  function build(data) {
    if (built) return;
    var n = (data && data.length) || 0;
    blobs = new Array(n);
    ids = new Array(n);
    postings = Object.create(null);
    for (var i = 0; i < n; i++) {
      var q = data[i];
      ids[i] = q.id;
      var s = (
        (q.question || "") + " " +
        (q.A || "") + " " +
        (q.B || "") + " " +
        (q.C || "") + " " +
        (q.D || "") + " " +
        (q.explanation || "")
      ).toLowerCase();
      blobs[i] = s;
      var seen = Object.create(null);
      TOKEN_RE.lastIndex = 0;
      var m;
      while ((m = TOKEN_RE.exec(s)) !== null) {
        var tok = m[0];
        if (tok.length < 2 || seen[tok]) continue;
        seen[tok] = 1;
        var list = postings[tok];
        if (!list) { list = []; postings[tok] = list; }
        list.push(i);
      }
    }
    built = true;
  }

  function intersectSorted(a, b) {
    var out = [], i = 0, j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { out.push(a[i]); i++; j++; }
      else if (a[i] < b[j]) i++;
      else j++;
    }
    return out;
  }

  function searchIdSet(keyword, data) {
    if (!built) build(data);
    var kw = String(keyword || "").trim().toLowerCase();
    if (!kw) return null;
    var hitSet = Object.create(null);

    // Extract alphanumeric tokens (>=2 chars) to narrow candidate rows via inverted index
    var tokens = [];
    TOKEN_RE.lastIndex = 0;
    var m;
    while ((m = TOKEN_RE.exec(kw)) !== null) {
      if (m[0].length >= 2) tokens.push(m[0]);
    }

    var candidates = null;
    if (tokens.length) {
      // Pick rarest token first for fastest AND-intersection across stem + options + explanation
      var lists = [];
      var allExact = true;
      for (var t = 0; t < tokens.length; t++) {
        var pl = postings[tokens[t]];
        if (!pl) { allExact = false; break; }
        lists.push(pl);
      }
      if (allExact) {
        lists.sort(function (x, y) { return x.length - y.length; });
        candidates = lists[0];
        for (var k = 1; k < lists.length; k++) {
          candidates = intersectSorted(candidates, lists[k]);
          if (!candidates.length) break;
        }
        // Quoted phrase? Verify exact adjacency. Otherwise AND-token match handles "aspirin asthma"!
        var exactPhrase = /^".+"$/.test(String(keyword || "").trim());
        if (exactPhrase) {
          var phrase = kw.replace(/^"|"$/g, "");
          for (var c = 0; c < candidates.length; c++) {
            var idx = candidates[c];
            if (blobs[idx].indexOf(phrase) !== -1) hitSet[ids[idx]] = true;
          }
        } else {
          for (var c2 = 0; c2 < candidates.length; c2++) {
            hitSet[ids[candidates[c2]]] = true;
          }
        }
        return hitSet;
      }
    }

    // Partial/prefix substring fallback over pre-lowercased blobs (no string concatenation)
    for (var i = 0; i < blobs.length; i++) {
      if (blobs[i].indexOf(kw) !== -1) hitSet[ids[i]] = true;
    }
    return hitSet;
  }

  function reset() {
    built = false;
    blobs = [];
    ids = [];
    postings = Object.create(null);
  }

  window.PYQ_SEARCH_INDEX = {
    build: build,
    isBuilt: function () { return built; },
    searchIdSet: searchIdSet,
    reset: reset
  };
})();
