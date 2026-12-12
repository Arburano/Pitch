/*
 * dither.js — vanilla canvas renderer that draws smooth gradient charts and buttons for static
 * file:// mockups (the owner rejected dithered fills: too noisy on a phone). Area/line/bar charts
 * render at full device resolution with a white->blue gradient. The file name and the DitherKit
 * global are kept so existing pages keep working. No dependencies, no raw colours: every colour is
 * a CSS custom property name resolved at draw time.
 *
 *   const chart = DitherKit.chart(el, {
 *     type: 'area' | 'bar',
 *     series: [{ name, data, color: '--c-accent-blue', fill: 'gradient'|'line'|'solid', stack?: bool }],
 *     yMax, yTicks: [{ v, label }], xLabels: [..], title: i => string, format: v => string,
 *     legend: true, glow: true
 *   });
 *   DitherKit.buttons(document);   // marks every [data-dither] element (gradient comes from CSS)
 *
 * Interactions: entrance (series grow from the baseline), gliding scrub tooltip, legend spotlight.
 * prefers-reduced-motion: no entrance animation, no tooltip glide.
 */
(function () {
  'use strict';

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
      { type: 'area', glow: true, legend: true, gap: 0.34, duration: 600, padL: 38, padB: 24, padT: 10, padR: 8 },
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
    var W = this.stage.clientWidth;
    var H = this.stage.clientHeight;
    var dpr = Math.max(1, window.devicePixelRatio || 1);
    this.W = W;
    this.H = H;
    this.dpr = dpr;
    this.canvas.width = Math.round(W * dpr);
    this.canvas.height = Math.round(H * dpr);
    this.canvas.style.width = W + 'px';
    this.canvas.style.height = H + 'px';
    this.px0 = o.padL;
    this.px1 = W - o.padR;
    this.py0 = o.padT;
    this.pyB = H - o.padB;
    this.colors = o.series.map(function (s) {
      return resolveColor(s.color, this.el);
    }, this);
    this.light = resolveColor('--c-on-surface', this.el);
    this.buildAxes();
    this.prepare();
  };

  // Monotone cubic (Fritsch-Carlson) so curves are smooth and never overshoot the data.
  function monotone(ys) {
    var n = ys.length;
    var d = [];
    var m = new Array(n);
    for (var i = 0; i < n - 1; i++) d.push(ys[i + 1] - ys[i]);
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for (i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (i = 0; i < n - 1; i++) {
      if (d[i] === 0) {
        m[i] = m[i + 1] = 0;
        continue;
      }
      var a = m[i] / d[i];
      var b = m[i + 1] / d[i];
      var h = a * a + b * b;
      if (h > 9) {
        var t = 3 / Math.sqrt(h);
        m[i] = t * a * d[i];
        m[i + 1] = t * b * d[i];
      }
    }
    return function (x) {
      var k = Math.min(Math.floor(x), n - 2);
      var f = x - k;
      var f2 = f * f;
      var f3 = f2 * f;
      return (2 * f3 - 3 * f2 + 1) * ys[k] + (f3 - 2 * f2 + f) * m[k] + (-2 * f3 + 3 * f2) * ys[k + 1] + (f3 - f2) * m[k + 1];
    };
  }

  // Per-series geometry in units of plot height (0..1), independent of animation.
  Chart.prototype.prepare = function () {
    var o = this.o;
    var n = o.series[0].data.length;
    var cols = Math.max(2, Math.round(this.px1 - this.px0));
    this.cols = cols;
    this.geo = [];
    var running = new Array(n).fill(0);
    for (var si = 0; si < o.series.length; si++) {
      var s = o.series[si];
      var base = s.data.map(function (v, i) {
        return s.stack ? running[i] : 0;
      });
      var hi = s.data.map(function (v, i) {
        return (base[i] + v) / o.yMax;
      });
      var lo = base.map(function (v) {
        return v / o.yMax;
      });
      if (s.stack) s.data.forEach(function (v, i) { running[i] += v; });
      var pts = null;
      if (o.type !== 'bar') {
        var f = monotone(s.data.map(function (v) { return v / o.yMax; }));
        pts = [];
        for (var x = 0; x < cols; x++) pts.push(Math.max(0, f((x / (cols - 1)) * (n - 1))));
      }
      this.geo.push({ lo: lo, hi: hi, pts: pts });
    }
  };

  Chart.prototype.buildAxes = function () {
    var o = this.o;
    var c = 1;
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
  function rr(ctx, x, y, w, h, top) {
    var r = Math.min(top, w / 2, h);
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
  }
  function rgba(c, a) {
    return 'rgba(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ',' + a + ')';
  }

  Chart.prototype.draw = function () {
    var o = this.o;
    var ctx = this.canvas.getContext('2d');
    var d = this.dpr;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, this.W, this.H);
    ctx.imageSmoothingEnabled = true;
    var pyB = this.pyB;
    var plotH = pyB - this.py0;
    var n = o.series[0].data.length;
    var slot = (this.px1 - this.px0) / n;
    var lines = [];

    for (var si = 0; si < o.series.length; si++) {
      var s = o.series[si];
      var g = this.geo[si];
      var col = this.colors[si];
      var p = ease((this.prog * (1 + o.series.length * 0.12) - si * 0.12) / 1);
      var a = this.alpha[si];
      if (s.fill === 'line') {
        lines.push(si);
        continue;
      }
      if (o.type === 'bar') {
        var bw = slot * (1 - o.gap);
        var stackedAbove = o.series.some(function (t, k) { return k > si && t.stack; });
        for (var i = 0; i < n; i++) {
          var yT = pyB - g.hi[i] * plotH * p;
          var yB = pyB - g.lo[i] * plotH * p;
          if (yB - yT < 0.5) continue;
          var x = this.px0 + i * slot + (slot - bw) / 2;
          ctx.globalAlpha = a * (this.hover >= 0 && this.hover !== i ? 0.5 : 1);
          var fillStyle;
          if (s.fill === 'solid') {
            fillStyle = rgba(col, 1);
          } else {
            var gr = ctx.createLinearGradient(0, yT, 0, yB);
            // mostly blue: only a thin light cap at the top of the bar
            // no light cap under a stacked segment (it would read as a white band)
            gr.addColorStop(0, rgba(stackedAbove ? col : this.light, stackedAbove ? 1 : 0.9));
            gr.addColorStop(0.22, rgba(col, 1));
            gr.addColorStop(1, rgba(col, 1));
            fillStyle = gr;
          }
          rr(ctx, x, yT, bw, yB - yT, stackedAbove && g.hi[i] < 1 ? 0 : 7);
          ctx.fillStyle = fillStyle;
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        continue;
      }
      // area: vertical gradient fill + crisp 2px line, white -> blue horizontally
      var cols = this.cols;
      var top = pyB;
      ctx.beginPath();
      ctx.moveTo(this.px0, pyB);
      for (var xx = 0; xx < cols; xx++) {
        var y = pyB - g.pts[xx] * plotH * p;
        if (y < top) top = y;
        ctx.lineTo(this.px0 + xx, y);
      }
      ctx.lineTo(this.px0 + cols - 1, pyB);
      ctx.closePath();
      var fg = ctx.createLinearGradient(0, Math.min(top, pyB - 1), 0, pyB);
      fg.addColorStop(0, rgba(col, 0.85 * a));
      fg.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = fg;
      ctx.fill();
      ctx.beginPath();
      for (xx = 0; xx < cols; xx++) {
        var yl = pyB - g.pts[xx] * plotH * p;
        if (xx === 0) ctx.moveTo(this.px0, yl);
        else ctx.lineTo(this.px0 + xx, yl);
      }
      var lg = ctx.createLinearGradient(this.px0, 0, this.px1, 0);
      lg.addColorStop(0, rgba(this.light, a));
      lg.addColorStop(0.2, rgba(col, a));
      lg.addColorStop(1, rgba(col, a));
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = lg;
      if (o.glow !== false) {
        ctx.shadowColor = rgba(col, 0.45 * a);
        ctx.shadowBlur = 6;
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.shadowColor = 'transparent';
    }
    // comparison series: thin dashed line, no fill, always on top
    for (var li = 0; li < lines.length; li++) {
      var k = lines[li];
      var gl = this.geo[k];
      var pl = ease((this.prog * (1 + o.series.length * 0.12) - k * 0.12) / 1);
      ctx.beginPath();
      for (var x2 = 0; x2 < this.cols; x2++) {
        var y2 = pyB - gl.pts[x2] * plotH * pl;
        if (x2 === 0) ctx.moveTo(this.px0, y2);
        else ctx.lineTo(this.px0 + x2, y2);
      }
      ctx.lineWidth = 1.5;
      ctx.lineJoin = 'round';
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = rgba(this.colors[k], this.alpha[k]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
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
    var c = 1;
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
    var c = 1;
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

  /* ── gradient buttons: the white -> accent gradient lives in CSS; this only marks the element ── */
  function buttons(root) {
    var list = (root || document).querySelectorAll('[data-dither]');
    Array.prototype.forEach.call(list, function (el) {
      el.classList.add('grad');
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
