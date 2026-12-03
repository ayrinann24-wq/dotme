/*
 * Minimal zoom/pan viewer.
 * Markup: <div class="poster-viewer" data-src="a.jpg"> or
 *         data-src-landscape="wide.jpg" data-src-portrait="tall.jpg"
 * Mouse: wheel to zoom, drag to pan, double-click to zoom in (shift: out).
 * Touch: pinch to zoom, drag to pan, double-tap to zoom in.
 * Keys: + / - zoom, 0 fit, arrows pan.
 */
(function () {
	'use strict';

	function initViewer(el) {
		var img = new Image();
		img.alt = el.getAttribute('data-alt') || '';
		var loading = document.createElement('div');
		loading.className = 'loading';
		loading.textContent = 'Loading…';
		el.appendChild(loading);

		var controls = document.createElement('div');
		controls.className = 'poster-controls';
		controls.innerHTML =
			'<button type="button" data-act="out" aria-label="Zoom out">−</button>' +
			'<button type="button" data-act="in" aria-label="Zoom in">+</button>' +
			'<button type="button" class="fit" data-act="fit" aria-label="Fit to screen">FIT</button>';
		el.appendChild(controls);

		// Auto-hide controls after a short idle period; any interaction brings them back.
		var idleTimer;
		function wake() {
			controls.classList.remove('idle');
			clearTimeout(idleTimer);
			idleTimer = setTimeout(function () { controls.classList.add('idle'); }, 2500);
		}
		['pointerdown', 'pointermove', 'wheel', 'touchstart'].forEach(function (t) {
			el.addEventListener(t, wake, { passive: true });
		});
		document.addEventListener('keydown', wake);
		wake();

		var scale = 1, x = 0, y = 0, fitScale = 1, minScale = 0.1, maxScale = 4;
		var natW = 0, natH = 0, ready = false, userMoved = false;

		function viewSize() {
			return { w: el.clientWidth, h: el.clientHeight };
		}

		function clamp() {
			var v = viewSize();
			var w = natW * scale, h = natH * scale;
			// If smaller than viewport, center; otherwise keep edges inside.
			if (w <= v.w) x = (v.w - w) / 2;
			else x = Math.min(0, Math.max(v.w - w, x));
			if (h <= v.h) y = (v.h - h) / 2;
			else y = Math.min(0, Math.max(v.h - h, y));
		}

		function apply() {
			clamp();
			img.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
		}

		function fit() {
			var v = viewSize();
			if (!natW || !v.w || !v.h) return;
			fitScale = Math.min(v.w / natW, v.h / natH);
			minScale = fitScale;
			// Allow zooming to 2x native pixels, but always at least 4x the fit.
			maxScale = Math.max(2, fitScale * 4);
			scale = fitScale;
			x = (v.w - natW * scale) / 2;
			y = (v.h - natH * scale) / 2;
			userMoved = false;
			apply();
		}

		function zoomAt(newScale, cx, cy) {
			newScale = Math.min(maxScale, Math.max(minScale, newScale));
			var k = newScale / scale;
			x = cx - (cx - x) * k;
			y = cy - (cy - y) * k;
			scale = newScale;
			userMoved = true;
			apply();
		}

		function center() {
			var v = viewSize();
			return { x: v.w / 2, y: v.h / 2 };
		}

		function localPoint(clientX, clientY) {
			var r = el.getBoundingClientRect();
			return { x: clientX - r.left, y: clientY - r.top };
		}

		// Choose the image source
		function pickSrc() {
			var single = el.getAttribute('data-src');
			if (single) return single;
			var portrait = window.innerHeight > window.innerWidth;
			return portrait ? el.getAttribute('data-src-portrait') : el.getAttribute('data-src-landscape');
		}

		var currentSrc = null;
		function load() {
			var src = pickSrc();
			if (src === currentSrc) return;
			currentSrc = src;
			ready = false;
			img.classList.remove('ready');
			loading.style.display = '';
			img.onload = function () {
				natW = img.naturalWidth;
				natH = img.naturalHeight;
				img.style.width = natW + 'px';
				img.style.height = natH + 'px';
				ready = true;
				loading.style.display = 'none';
				fit();
				img.classList.add('ready');
			};
			img.src = src;
		}

		el.insertBefore(img, controls);
		load();

		// Wheel / trackpad zoom
		el.addEventListener('wheel', function (e) {
			if (!ready) return;
			e.preventDefault();
			var p = localPoint(e.clientX, e.clientY);
			var delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
			zoomAt(scale * Math.exp(-delta * 0.0015), p.x, p.y);
		}, { passive: false });

		// Pointer drag + pinch
		var pointers = {};
		var lastPan = null, pinch = null, lastTap = 0;

		function pointerList() {
			return Object.keys(pointers).map(function (k) { return pointers[k]; });
		}

		el.addEventListener('pointerdown', function (e) {
			if (!ready || e.target.closest('.poster-controls')) return;
			el.setPointerCapture(e.pointerId);
			pointers[e.pointerId] = localPoint(e.clientX, e.clientY);
			var list = pointerList();
			if (list.length === 1) {
				lastPan = list[0];
				el.classList.add('dragging');
			} else if (list.length === 2) {
				lastPan = null;
				pinch = {
					dist: Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y),
					scale: scale
				};
			}
		});

		el.addEventListener('pointermove', function (e) {
			if (!(e.pointerId in pointers)) return;
			pointers[e.pointerId] = localPoint(e.clientX, e.clientY);
			var list = pointerList();
			if (list.length === 2 && pinch) {
				var d = Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y);
				var mx = (list[0].x + list[1].x) / 2, my = (list[0].y + list[1].y) / 2;
				zoomAt(pinch.scale * d / pinch.dist, mx, my);
			} else if (list.length === 1 && lastPan) {
				x += list[0].x - lastPan.x;
				y += list[0].y - lastPan.y;
				lastPan = list[0];
				userMoved = true;
				apply();
			}
		});

		function endPointer(e) {
			if (!(e.pointerId in pointers)) return;
			delete pointers[e.pointerId];
			var list = pointerList();
			if (list.length < 2) pinch = null;
			if (list.length === 1) lastPan = list[0];
			if (list.length === 0) {
				lastPan = null;
				el.classList.remove('dragging');
			}
		}
		el.addEventListener('pointerup', endPointer);
		el.addEventListener('pointercancel', endPointer);

		// Double-click / double-tap zoom
		el.addEventListener('dblclick', function (e) {
			if (!ready || e.target.closest('.poster-controls')) return;
			var p = localPoint(e.clientX, e.clientY);
			zoomAt(e.shiftKey ? scale / 2 : scale * 2, p.x, p.y);
		});
		el.addEventListener('touchend', function (e) {
			if (e.touches.length || e.changedTouches.length !== 1) return;
			var now = Date.now();
			if (now - lastTap < 300) {
				var t = e.changedTouches[0];
				var p = localPoint(t.clientX, t.clientY);
				zoomAt(scale >= maxScale * 0.99 ? fitScale : scale * 2, p.x, p.y);
				lastTap = 0;
				e.preventDefault();
			} else {
				lastTap = now;
			}
		});

		// Buttons
		controls.addEventListener('click', function (e) {
			var b = e.target.closest('button');
			if (!b || !ready) return;
			var c = center();
			var act = b.getAttribute('data-act');
			if (act === 'in') zoomAt(scale * 1.5, c.x, c.y);
			else if (act === 'out') zoomAt(scale / 1.5, c.x, c.y);
			else fit();
		});

		// Keyboard
		document.addEventListener('keydown', function (e) {
			if (!ready) return;
			var c = center(), step = 60;
			switch (e.key) {
				case '+': case '=': zoomAt(scale * 1.25, c.x, c.y); break;
				case '-': case '_': zoomAt(scale / 1.25, c.x, c.y); break;
				case '0': fit(); break;
				case 'ArrowLeft': x += step; apply(); break;
				case 'ArrowRight': x -= step; apply(); break;
				case 'ArrowUp': y += step; apply(); break;
				case 'ArrowDown': y -= step; apply(); break;
				default: return;
			}
			e.preventDefault();
		});

		// Resize / rotate: swap image if orientation changed, refit if untouched
		var resizeTimer;
		window.addEventListener('resize', function () {
			clearTimeout(resizeTimer);
			resizeTimer = setTimeout(function () {
				var before = currentSrc;
				load();
				if (currentSrc !== before || !ready) return;
				if (!userMoved) { fit(); return; }
				var v = viewSize();
				fitScale = Math.min(v.w / natW, v.h / natH);
				minScale = fitScale;
				maxScale = Math.max(2, fitScale * 4);
				if (scale < minScale) scale = minScale;
				apply();
			}, 150);
		});
	}

	document.querySelectorAll('.poster-viewer').forEach(initViewer);
})();
