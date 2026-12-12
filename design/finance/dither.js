/*
 * dither.js — vanilla canvas renderer that reproduces the *look* of the Dither Kit charts and
 * buttons (ordered Bayer dither, pixel-stepped edges, bloom) for static file:// mockups.
 * Written from the technique; no Dither Kit code. No dependencies, no raw colours: every colour is
 * a CSS custom property name resolved at draw time (so accent overrides and themes just work).
 *
 *   const chart = DitherKit.chart(el, {
 *     type: 'area' | 'bar',
 *     series: [{ name, data, color: '--c-accent-blue', fill: 'gradient'|'dotted'|'hatched'|'solid',
 *                stack?: bool, edgeOnTop?: bool }],
 *     yMax, yTicks: [{ v, label }], xLabels: [..], title: i => string, format: v => string,
 *     legend: true, bloom: true, cell: 3
 *   });
 *   DitherKit.buttons(document);   // paints every [data-dither] element
 *
 * Interactions: entrance (series grow from the baseline), gliding scrub tooltip, legend spotlight.
 * prefers-reduced-motion: no entrance animation, no tooltip glide.
 */
(function () {
  'use strict';

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ── ordered dither threshold matrix (Bayer 8x8, values in 0..1) ── */
  function bayerMatrix(n) {
    var m = [[0]];
    for (var size = 1; size < n; size *= 2) {
      var next = [];
      for (var y = 0; y < size * 2; y++) {
        next.push([]);
        for (var x = 0; x < size * 2; x++) {
          var base = 4 * m[y % size][x % size];
          var q = (y >= size ? 2 : 0) + (x >= size ? 1 : 0);
          next[y][x] = base + [0, 2, 3, 1][q];
        }
      }
      m = next;
    }
    var total = n * n;
    return m.map(function (row) {
      return row.map(function (v) {
        return (v + 0.5) / total;
      });
    });
  }
  var B8 = bayerMatrix(8);
  function bayer(x, y) {
    return B8[y & 7][x & 7];
  }

  /* ── colour helpers ── */
  var probe;
  function resolveColor(token, host) {
    // token: a custom property name (--c-…) or any CSS colour; returns [r,g,b]
    if (!probe) {
      probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
    }
    (host || document.body).appendChild(probe);
    probe.style.color = token.indexOf('--') === 0 ? 'var(' + token + ')' : token;
    var c = getComputedStyle(probe).color;
    probe.remove();
    var m = c.match(/[\d.]+/g) || [0, 0, 0];
    return [+m[0], +m[1], +m[2]];
  }
  function mix(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  function css(c) {
    return 'rgb(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ')';
  }
  function clamp(v, a, b) {
    return v < a ? a : v > b ? b : v;
  }
  function ease(t) {
    t = clamp(t, 0, 1);
    return 1 - Math.pow(1 - t, 3);
  }

  /* ── chart ── */
  function Chart(el, opts) {
    this.el = el;
    this.o = Object.assign(
      { type: 'area', cell: 3, bloom: true, legend: true, gap: 0.34, duration: 600, padL: 38, padB: 24, padT: 10, padR: 8 },
      opts,
    );
    this.hover = -1;
    this.focus = -1; // spotlighted series
    this.prog = reduce ? 1 : 0;
    this.alpha = this.o.series.map(function () {
      return 1;
    });
    this.build();
    this.measure();
    this.bindPointer();
    this.play();
  }

  Chart.prototype.build = function () {
    var el = this.el;
    var o = this.o;
    el.classList.add('dc');
    el.textContent = '';
    if (o.legend) {
      var lg = document.createElement('div');
      lg.className = 'dc-legend';
      var self = this;
      o.series.forEach(function (s, i) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'dc-lg';
        b.setAttribute('aria-pressed', 'false');
        b.innerHTML = '<i class="dc-sw dc-sw-' + s.fill + '" style="--sw:var(' + s.color + ')"></i>' + s.name;
        b.addEventListener('click', function () {
          self.setFocus(self.focus === i ? -1 : i);
        });
        lg.appendChild(b);
      });
      el.appendChild(lg);
      this.legendEl = lg;
    }
    var stage = document.createElement('div');
    stage.className = 'dc-stage';
    this.canvas = document.createElement('canvas');
    stage.appendChild(this.canvas);
    this.guide = document.createElement('div');
    this.guide.className = 'dc-guide';
    this.tip = document.createElement('div');
    this.tip.className = 'dc-tip';
    stage.appendChild(this.guide);
    stage.appendChild(this.tip);
    el.appendChild(stage);
    this.stage = stage;
    this.axes = document.createElement('div');
    this.axes.className = 'dc-axes';
    stage.appendChild(this.axes);
  };

  Chart.prototype.measure = function () {
    var o = this.o;
    var c = o.cell;
    var W = this.stage.clientWidth;
    var H = this.stage.clientHeight;
    var dpr = Math.max(1, Math.round(window.devicePixelRatio || 1));
    this.W = W;
    this.H = H;
    this.dpr = dpr;
    this.canvas.width = W * dpr;
    this.canvas.height = H * dpr;
    this.canvas.style.width = W + 'px';
    this.canvas.style.height = H + 'px';
    this.LW = Math.floor(W / c);
    this.LH = Math.floor(H / c);
    this.px0 = Math.ceil(o.padL / c);
    this.px1 = this.LW - Math.ceil(o.padR / c);
    this.py0 = Math.ceil(o.padT / c);
    this.pyB = this.LH - Math.ceil(o.padB / c);
    this.low = document.createElement('canvas');
    this.low.width = this.LW;
    this.low.height = this.LH;
    this.colors = o.series.map(function (s) {
      return resolveColor(s.color, this.el);
    }, this);
    this.light = resolveColor('--c-on-surface', this.el);
    this.buildAxes();
    this.prepare();
  };

  // Per-column geometry in units of plot height (0..1), independent of animation.
  Chart.prototype.prepare = function () {
    var o = this.o;
    var n = o.series[0].data.length;
    var cols = this.px1 - this.px0;
    this.cols = cols;
    this.geo = [];
    var running = new Array(cols).fill(0);
    for (var si = 0; si < o.series.length; si++) {
      var s = o.series[si];
      var lo = new Array(cols);
      var hi = new Array(cols);
      var bar = new Array(cols).fill(-1);
      for (var x = 0; x < cols; x++) {
        var v;
        if (o.type === 'bar') {
          var slot = cols / n;
          var bi = Math.floor(x / slot);
          var within = (x - bi * slot) / slot;
          var pad = o.gap / 2;
          if (within >= pad && within < 1 - pad && bi < n) {
            bar[x] = bi;
            v = s.data[bi];
          } else {
            v = NaN;
          }
        } else {
          var t = (x / (cols - 1)) * (n - 1);
          var i0 = Math.min(Math.floor(t), n - 2);
          var f = t - i0;
          f = (1 - Math.cos(f * Math.PI)) / 2; // smooth, never overshoots
          v = s.data[i0] * (1 - f) + s.data[i0 + 1] * f;
        }
        if (isNaN(v)) {
          lo[x] = hi[x] = NaN;
          continue;
        }
        var base = s.stack ? running[x] : 0;
        lo[x] = base / o.yMax;
        hi[x] = (base + v) / o.yMax;
        if (s.stack) running[x] = base + v;
      }
      // keep stacked bases for the next stacked series even where this one is empty
      this.geo.push({ lo: lo, hi: hi, bar: bar });
    }
  };

  Chart.prototype.buildAxes = function () {
    var o = this.o;
    var c = o.cell;
    var ax = this.axes;
    ax.textContent = '';
    var plotH = (this.pyB - this.py0) * c;
    var yB = this.pyB * c;
    (o.yTicks || []).forEach(function (t) {
      var d = document.createElement('span');
      d.className = 'dc-y';
      d.textContent = t.label;
      d.style.top = yB - (t.v / o.yMax) * plotH + 'px';
      d.style.width = o.padL - 8 + 'px';
      ax.appendChild(d);
    });
    var n = o.xLabels.length;
    var x0 = this.px0 * c;
    var w = this.cols * c || (this.px1 - this.px0) * c;
    o.xLabels.forEach(function (l, i) {
      if (l === '' || l == null) return;
      var d = document.createElement('span');
      d.className = 'dc-x';
      d.textContent = l;
      var cx = o.type === 'bar' ? x0 + ((i + 0.5) / n) * w : x0 + (i / (n - 1)) * (w - c);
      d.style.left = cx + 'px';
      d.style.top = yB + 8 + 'px';
      ax.appendChild(d);
    });
    // baseline
    var base = document.createElement('i');
    base.className = 'dc-base';
    base.style.top = yB + 'px';
    base.style.left = x0 + 'px';
    base.style.width = (this.px1 - this.px0) * c + 'px';
    ax.appendChild(base);
  };

  /* ── drawing ── */
  Chart.prototype.draw = function () {
    var o = this.o;
    var LW = this.LW;
    var LH = this.LH;
    var lctx = this.low.getContext('2d');
    var img = lctx.createImageData(LW, LH);
    var data = img.data;
    var py0 = this.py0;
    var pyB = this.pyB;
    var plotH = pyB - py0;
    var cols = this.cols;
    var edges = [];

    function put(x, y, col, a) {
      var k = (y * LW + x) * 4;
      data[k] = col[0];
      data[k + 1] = col[1];
      data[k + 2] = col[2];
      data[k + 3] = a;
    }

    for (var oi = 0; oi < o.series.length; oi++) {
      var si = o.drawReverse ? o.series.length - 1 - oi : oi;
      var s = o.series[si];
      var g = this.geo[si];
      var col = this.colors[si];
      var p = ease((this.prog * (1 + o.series.length * 0.12) - si * 0.12) / 1);
      var a = this.alpha[si];
      var yTop = new Array(cols);
      var yBot = new Array(cols);
      for (var x = 0; x < cols; x++) {
        if (isNaN(g.hi[x])) {
          yTop[x] = yBot[x] = NaN;
          continue;
        }
        yTop[x] = Math.floor(pyB - g.hi[x] * plotH * p);
        yBot[x] = Math.ceil(pyB - g.lo[x] * plotH * p);
      }
      for (x = 0; x < cols; x++) {
        if (isNaN(yTop[x])) continue;
        var colA = a;
        if (o.type === 'bar' && this.hover >= 0 && g.bar[x] !== this.hover) colA *= 0.5;
        var A = Math.round(255 * colA);
        var top = yTop[x];
        var bot = yBot[x];
        var h = Math.max(1, bot - top);
        var gx = x + this.px0;
        for (var y = top; y < bot; y++) {
          if (y < py0 || y >= pyB) continue;
          var rel = (y - top) / h; // 0 at the top edge, 1 at the base of this layer
          var ink;
          if (y === top) {
            ink = true; // crisp edge row
          } else if (s.fill === 'solid') {
            ink = true;
          } else if (s.fill === 'hatched') {
            ink = (gx + y) % 4 < 2;
          } else if (s.fill === 'dotted') {
            ink = (gx + y) % 2 === 0 && bayer(gx, y) < 0.5 + 0.5 * rel;
          } else {
            // gradient: density fades toward the top, solid at the base
            ink = bayer(gx, y) < 1 - 0.4 * Math.pow(1 - rel, 1.8);
          }
          if (ink) {
            var shade = s.fill === 'gradient' ? mix(col, this.light, 0.1 * rel) : col;
            put(gx, y, shade, A);
          } else {
            put(gx, y, col, 0); // knock out whatever is behind
          }
        }
      }
      if (s.edgeOnTop) edges.push({ yTop: yTop, col: col, a: a });
    }
    // edge lines of comparison series stay visible above the other fills
    var self = this;
    edges.forEach(function (e) {
      for (var x = 0; x < cols; x++) {
        if (isNaN(e.yTop[x])) continue;
        var t = e.yTop[x];
        var nb = Math.min(isNaN(e.yTop[x - 1]) ? t : e.yTop[x - 1], isNaN(e.yTop[x + 1]) ? t : e.yTop[x + 1]);
        var to = Math.max(t, nb);
        for (var y = t; y <= to; y++) if (y >= py0 && y < pyB) put(x + self.px0, y, e.col, Math.round(255 * e.a));
      }
    });
    lctx.putImageData(img, 0, 0);

    var ctx = this.canvas.getContext('2d');
    var d = this.dpr;
    var c = this.o.cell;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.imageSmoothingEnabled = false;
    if (o.bloom) {
      ctx.save();
      ctx.filter = 'blur(' + 9 * d + 'px)';
      ctx.globalAlpha = 0.5;
      ctx.drawImage(this.low, 0, 0, LW * c * d, LH * c * d);
      ctx.restore();
    }
    ctx.drawImage(this.low, 0, 0, LW * c * d, LH * c * d);
  };

  /* ── animation ── */
  Chart.prototype.play = function () {
    var self = this;
    if (reduce) {
      this.prog = 1;
      this.draw();
      return;
    }
    var t0 = null;
    this.prog = 0;
    function step(ts) {
      if (t0 === null) t0 = ts;
      self.prog = clamp((ts - t0) / self.o.duration, 0, 1);
      self.draw();
      if (self.prog < 1) requestAnimationFrame(step);
      else self.done = true;
    }
    requestAnimationFrame(step);
  };

  Chart.prototype.animateAlpha = function () {
    var self = this;
    if (this.fading) return;
    this.fading = true;
    function step() {
      var moving = false;
      self.alpha = self.alpha.map(function (a, i) {
        var target = self.focus < 0 || self.focus === i ? 1 : 0.2;
        var next = reduce ? target : a + (target - a) * 0.28;
        if (Math.abs(next - target) < 0.01) next = target;
        else moving = true;
        return next;
      });
      self.draw();
      if (moving) requestAnimationFrame(step);
      else self.fading = false;
    }
    requestAnimationFrame(step);
  };

  Chart.prototype.setFocus = function (i) {
    this.focus = i;
    if (this.legendEl) {
      Array.prototype.forEach.call(this.legendEl.children, function (b, k) {
        b.setAttribute('aria-pressed', String(k === i));
        b.classList.toggle('dim', i >= 0 && k !== i);
      });
    }
    this.animateAlpha();
  };

  /* ── scrub tooltip ── */
  Chart.prototype.bindPointer = function () {
    var self = this;
    var o = this.o;
    var c = o.cell;
    function idxAt(clientX) {
      var r = self.stage.getBoundingClientRect();
      var x = (clientX - r.left) / c - self.px0;
      var n = o.series[0].data.length;
      if (o.type === 'bar') return clamp(Math.floor((x / self.cols) * n), 0, n - 1);
      return clamp(Math.round((x / (self.cols - 1)) * (n - 1)), 0, n - 1);
    }
    function show(e) {
      if (self.prog < 1) return;
      var i = idxAt(e.clientX);
      self.setHover(i);
    }
    this.stage.addEventListener('pointermove', show);
    this.stage.addEventListener('pointerdown', show);
    this.stage.addEventListener('pointerleave', function () {
      self.setHover(-1);
    });
    this.stage.addEventListener('pointercancel', function () {
      self.setHover(-1);
    });
  };

  Chart.prototype.setHover = function (i) {
    var o = this.o;
    var c = o.cell;
    if (i === this.hover) return;
    this.hover = i;
    this.stage.classList.toggle('scrub', i >= 0);
    if (o.type === 'bar') this.draw();
    if (i < 0) return;
    var n = o.series[0].data.length;
    var x0 = this.px0 * c;
    var w = this.cols * c;
    var cx = o.type === 'bar' ? x0 + ((i + 0.5) / n) * w : x0 + (i / (n - 1)) * (w - c);
    var fmt = o.format || String;
    var rows = '';
    var total = 0;
    var topV = 0;
    o.series.forEach(function (s, k) {
      if (s.data[i] == null || this.focus >= 0 && this.focus !== k) return;
      total += s.data[i];
      rows += '<div><i class="dc-sw dc-sw-' + s.fill + '" style="--sw:var(' + s.color + ')"></i><span>' + s.name + '</span><b>' + fmt(s.data[i]) + '</b></div>';
    }, this);
    topV = o.type === 'bar' && o.series.some(function (s) { return s.stack; })
      ? o.series.reduce(function (acc, s) { return acc + (s.stack ? s.data[i] : 0); }, 0)
      : Math.max.apply(null, o.series.map(function (s) { return s.data[i] || 0; }));
    this.tip.innerHTML = '<em>' + o.title(i) + '</em>' + rows;
    var tw = this.tip.offsetWidth;
    var left = clamp(cx - tw / 2, 0, this.W - tw);
    var plotH = (this.pyB - this.py0) * c;
    var yTop = this.pyB * c - (topV / o.yMax) * plotH;
    this.guide.style.transform = 'translateX(' + cx + 'px)';
    this.guide.style.top = this.py0 * c + 'px';
    this.guide.style.height = (this.pyB - this.py0) * c + 'px';
    if (!reduce && !this._glide) {
      this._glide = true;
      var st = this.stage;
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          st.classList.add('glide');
        });
      });
    }
    this.tip.style.transform = 'translate(' + left + 'px,' + Math.max(0, yTop - this.tip.offsetHeight - 14) + 'px)';
  };

  /* ── dithered buttons: paints a pixel-dither background into every [data-dither] ── */
  function paintButton(el) {
    var r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    var c = +(el.getAttribute('data-dither') || 2) || 2;
    var w = Math.ceil(r.width / c);
    var h = Math.ceil(r.height / c);
    var cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    var ctx = cv.getContext('2d');
    var base = resolveColor('--c-accent', el);
    var tint = mix(base, resolveColor('--c-on-surface', el), 0.4);
    var img = ctx.createImageData(w, h);
    for (var y = 0; y < h; y++) {
      var rel = y / (h - 1 || 1);
      var density = 0.78 * Math.pow(1 - rel, 1.15); // lighter dither toward the top, plain at the bottom
      for (var x = 0; x < w; x++) {
        var k = (y * w + x) * 4;
        var col = bayer(x, y) < density ? tint : base;
        img.data[k] = col[0];
        img.data[k + 1] = col[1];
        img.data[k + 2] = col[2];
        img.data[k + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    el.style.backgroundColor = css(base);
    el.style.backgroundImage = 'url(' + cv.toDataURL() + ')';
    el.style.backgroundSize = '100% 100%';
    el.style.imageRendering = 'pixelated';
  }

  function buttons(root) {
    var list = (root || document).querySelectorAll('[data-dither]');
    Array.prototype.forEach.call(list, function (el) {
      paintButton(el);
      if (window.ResizeObserver && !el._dk) {
        el._dk = new ResizeObserver(function () {
          paintButton(el);
        });
        el._dk.observe(el);
      }
    });
  }

  window.DitherKit = {
    chart: function (el, opts) {
      return new Chart(el, opts);
    },
    buttons: buttons,
    resolveColor: resolveColor,
  };
})();
