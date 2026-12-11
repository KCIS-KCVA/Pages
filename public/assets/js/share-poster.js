/* global window, document, navigator, URL, File, Image, fetch, setTimeout, clearTimeout */
(function () {
  'use strict';

  var KCVA = (window.KCVA = window.KCVA || {});
  var i18n = KCVA.i18n;
  var activeModal = null;

  var SANS =
    '"Helvetica Neue", Helvetica, Arial, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
      return {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      }[character];
    });
  }

  function loadImage(source) {
    return new Promise(function (resolve) {
      var image = new Image();
      var settled = false;
      var timer = window.setTimeout(function () {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }, 1800);

      image.crossOrigin = 'anonymous';
      image.onload = function () {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(image);
      };
      image.onerror = function () {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(null);
      };
      image.src = source;
    });
  }

  function roundedRect(ctx, x, y, width, height, radius) {
    var r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  }

  function wrapText(ctx, text, maxWidth) {
    var lines = [];
    String(text || '')
      .split('\n')
      .forEach(function (paragraph) {
        var words = paragraph.trim().split(/\s+/).filter(Boolean);
        var line = '';

        words.forEach(function (word) {
          var candidate = line ? line + ' ' + word : word;
          if (ctx.measureText(candidate).width <= maxWidth) {
            line = candidate;
            return;
          }

          if (line) lines.push(line);

          if (ctx.measureText(word).width > maxWidth) {
            var chunk = '';
            Array.from(word).forEach(function (character) {
              if (ctx.measureText(chunk + character).width > maxWidth && chunk) {
                lines.push(chunk);
                chunk = character;
              } else {
                chunk += character;
              }
            });
            line = chunk;
          } else {
            line = word;
          }
        });

        if (line) lines.push(line);
      });

    return lines.length ? lines : [''];
  }

  function drawCenteredSpacedText(ctx, text, centerX, y, spacing) {
    var characters = Array.from(String(text));
    var widths = characters.map(function (character) {
      return ctx.measureText(character).width;
    });
    var total = widths.reduce(function (sum, width) {
      return sum + width;
    }, 0);
    total += Math.max(0, characters.length - 1) * spacing;

    var x = centerX - total / 2;
    characters.forEach(function (character, index) {
      ctx.fillText(character, x + widths[index] / 2, y);
      x += widths[index] + spacing;
    });
  }

  function sportLabel(eventData) {
    if (eventData && eventData.sportLabel) return i18n.tText(eventData.sportLabel);
    return i18n.t(
      'event.sport.' + (eventData && eventData.sport === 'frisbee' ? 'frisbee' : 'volleyball'),
    );
  }

  function sessionSlug() {
    var segments = window.location.pathname.split('/').filter(Boolean);
    var eventsIndex = segments.indexOf('events');
    return eventsIndex !== -1 && segments[eventsIndex + 1]
      ? decodeURIComponent(segments[eventsIndex + 1])
      : 'event';
  }

  function rankLabel(position) {
    var number = Number(position);
    if (!Number.isFinite(number) || number <= 0) return '';
    if (i18n.getLanguage() === 'zh') return '第' + number + '名';
    var mod100 = number % 100;
    var suffix = 'th';
    if (mod100 < 11 || mod100 > 13) {
      suffix = number % 10 === 1 ? 'st' : number % 10 === 2 ? 'nd' : number % 10 === 3 ? 'rd' : 'th';
    }
    return number + suffix;
  }

  function posterFilename(division, result) {
    var base = sessionSlug().replace(/-\d{2}-\d{2}$/, '');
    var divisionId = String(division.id || 'division')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-');
    var teamId = String(result.abbr || 'team')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    var rank = String(result.position || 'result').padStart(2, '0');
    return 'kcva-' + base + '-' + divisionId + '-' + teamId + '-' + rank + '.jpg';
  }

  function fitTeamName(ctx, name) {
    var size = 64;
    var lines = [];
    while (size >= 40) {
      ctx.font = '800 ' + size + 'px ' + SANS;
      lines = wrapText(ctx, name, 900);
      if (lines.length <= 3) return { size: size, lines: lines };
      size -= 2;
    }
    ctx.font = '800 40px ' + SANS;
    return { size: 40, lines: wrapText(ctx, name, 900).slice(0, 3) };
  }

  function formatCertificateDate(value, language) {
    var date = new Date(value);
    if (!Number.isFinite(date.getTime())) return i18n.formatDateLabel(value || '');
    try {
      return new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(date);
    } catch (error) {
      return i18n.formatDateLabel(value || '');
    }
  }

  function buildTeamPosterCanvas(eventData, division, result) {
    var canvas = document.createElement('canvas');
    canvas.width = 1440;
    canvas.height = 1080;
    var ctx = canvas.getContext('2d');
    if (!ctx) return Promise.reject(new Error('Canvas 2D is unavailable.'));

    var NAVY = '#0A2A5E';
    var NAVY_DARK = '#061B3E';
    var GOLD = '#C8A24A';
    var GOLD_LIGHT = '#E4C77B';
    var CREAM = '#F8F4EA';
    var YELLOW = '#FFDF00';
    var language = i18n.getLanguage();
    var divisionTitle = i18n.tText(division.title);
    var divisionLabel = language === 'en' ? divisionTitle.toUpperCase() : divisionTitle;
    var team = i18n.tText(result.school);
    var abbr = result.abbr || '';
    var teamLabel = abbr ? abbr + ' ' + divisionLabel : team;
    var rank = rankLabel(result.position);
    var place = language === 'zh' ? rank : rank + ' ' + i18n.t('event.certificatePlace');
    var titleParts = i18n.tText(eventData.title).split('|');
    var eventName = (titleParts[0] || '').trim();
    var season = (titleParts[1] || '').trim();
    if (language === 'en' && !/tournament/i.test(eventName)) eventName += ' Tournament';
    var venue = (eventData.venue && i18n.tText(eventData.venue.name)) || '';
    var deadlines = eventData.deadlines || {};
    var date = formatCertificateDate(
      deadlines.eventDate || eventData.dateRangeLabel || '',
      language,
    );

    function polygon(points, fill) {
      ctx.beginPath();
      points.forEach(function (point, index) {
        if (index === 0) ctx.moveTo(point[0], point[1]);
        else ctx.lineTo(point[0], point[1]);
      });
      ctx.closePath();
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
    }

    return (document.fonts ? document.fonts.ready : Promise.resolve()).then(function () {
      // Ivory certificate paper with a barely-visible geometric weave.
      var paper = ctx.createRadialGradient(720, 470, 90, 720, 470, 880);
      paper.addColorStop(0, '#FDFAF3');
      paper.addColorStop(1, '#F2ECDF');
      ctx.fillStyle = paper;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.save();
      ctx.beginPath();
      ctx.rect(54, 54, 1332, 972);
      ctx.clip();
      ctx.strokeStyle = 'rgba(10, 42, 94, 0.028)';
      ctx.lineWidth = 1;
      for (var x = -1100; x <= 2400; x += 54) {
        ctx.beginPath();
        ctx.moveTo(x, 54);
        ctx.lineTo(x + 972, 1026);
        ctx.stroke();
      }
      ctx.restore();

      // Corner ribbons in the reference's navy / gold language.
      polygon([[26, 26], [278, 26], [26, 278]], NAVY);
      polygon([[26, 26], [390, 26], [26, 390]], GOLD);
      polygon([[26, 26], [238, 26], [26, 238]], NAVY);
      polygon([[1414, 1054], [1162, 1054], [1414, 802]], NAVY);
      polygon([[1414, 1054], [1050, 1054], [1414, 690]], GOLD);
      polygon([[1414, 1054], [1198, 1054], [1414, 838]], NAVY);
      polygon([[1414, 26], [1260, 26], [1414, 180]], GOLD);
      polygon([[26, 1054], [180, 1054], [26, 900]], GOLD);

      // Navy / gold / fine inner frames.
      ctx.strokeStyle = NAVY;
      ctx.lineWidth = 6;
      ctx.strokeRect(26, 26, 1388, 1028);
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2;
      ctx.strokeRect(44, 44, 1352, 992);
      ctx.strokeStyle = GOLD_LIGHT;
      ctx.lineWidth = 1;
      ctx.strokeRect(54, 54, 1332, 972);

      // Certificate title and gold rule.
      ctx.fillStyle = NAVY;
      ctx.font = '700 36px ' + SANS;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      drawCenteredSpacedText(ctx, i18n.t('event.certificateTitle'), 720, 302, 2.4);
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(490, 328);
      ctx.lineTo(700, 328);
      ctx.moveTo(740, 328);
      ctx.lineTo(950, 328);
      ctx.stroke();
      ctx.fillStyle = GOLD;
      ctx.beginPath();
      ctx.moveTo(720, 320);
      ctx.lineTo(729, 328);
      ctx.lineTo(720, 336);
      ctx.lineTo(711, 328);
      ctx.closePath();
      ctx.fill();

      // Rank ribbon.
      var placeText = place.toUpperCase();
      ctx.font = '800 30px ' + SANS;
      var ribbonTextWidth = ctx.measureText(placeText).width;
      var ribbonWidth = Math.max(290, ribbonTextWidth + 86);
      var ribbonLeft = 720 - ribbonWidth / 2;
      var ribbonTop = 364;
      var ribbonBottom = 422;
      polygon(
        [
          [ribbonLeft + 18, ribbonTop],
          [ribbonLeft + ribbonWidth - 18, ribbonTop],
          [ribbonLeft + ribbonWidth, ribbonBottom],
          [ribbonLeft, ribbonBottom],
        ],
        NAVY,
      );
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2;
      polygon(
        [
          [ribbonLeft + 18, ribbonTop],
          [ribbonLeft + ribbonWidth - 18, ribbonTop],
          [ribbonLeft + ribbonWidth, ribbonBottom],
          [ribbonLeft, ribbonBottom],
        ],
        null,
      );
      ctx.stroke();
      ctx.fillStyle = GOLD_LIGHT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 30px ' + SANS;
      ctx.fillText(placeText, 720, 394);

      // Team abbreviation + division, in large navy lettering with gold edge.
      ctx.textBaseline = 'alphabetic';
      ctx.font = '800 74px ' + SANS;
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2.5;
      ctx.strokeText(teamLabel, 720, 502);
      ctx.fillStyle = NAVY;
      ctx.fillText(teamLabel, 720, 502);

      // Full school name.
      ctx.fillStyle = NAVY_DARK;
      ctx.font = '500 24px ' + SANS;
      var fullNameLines = wrapText(ctx, team, 1000).slice(0, 2);
      fullNameLines.forEach(function (line, index) {
        ctx.fillText(line, 720, 550 + index * 28);
      });

      // Event and season.
      ctx.fillStyle = NAVY;
      ctx.font = '700 30px ' + SANS;
      ctx.fillText(eventName, 720, 630);
      if (season) {
        ctx.fillStyle = '#43567A';
        ctx.font = '600 23px ' + SANS;
        ctx.fillText(season, 720, 668);
      }

      // Date and venue.
      ctx.fillStyle = NAVY_DARK;
      ctx.font = '600 27px ' + SANS;
      ctx.fillText(date, 720, 740);
      if (venue) {
        ctx.fillStyle = '#5C6473';
        ctx.font = '400 20px ' + SANS;
        var venueLines = wrapText(ctx, venue, 900).slice(0, 2);
        venueLines.forEach(function (line, index) {
          ctx.fillText(line, 720, 778 + index * 24);
        });
      }

      // Footer with a theme-yellow domain on a navy tab.
      var footer = i18n.t('event.certificateMore');
      var domain = 'kcva.com.cn';
      var parts = footer.split(domain);
      ctx.font = '600 22px ' + SANS;
      ctx.textBaseline = 'alphabetic';
      if (parts.length > 1) {
        var before = parts[0];
        var after = parts.slice(1).join(domain);
        var beforeWidth = ctx.measureText(before).width;
        var domainWidth = ctx.measureText(domain).width;
        var afterWidth = ctx.measureText(after).width;
        var padding = 8;
        var startX = 720 - (beforeWidth + domainWidth + padding * 2 + afterWidth) / 2;
        var cursor = startX;
        ctx.textAlign = 'left';
        ctx.fillStyle = NAVY_DARK;
        ctx.fillText(before, cursor, 1008);
        cursor += beforeWidth;
        roundedRect(ctx, cursor, 984, domainWidth + padding * 2, 30, 2);
        ctx.fillStyle = NAVY;
        ctx.fill();
        ctx.fillStyle = YELLOW;
        ctx.fillText(domain, cursor + padding, 1008);
        cursor += domainWidth + padding * 2;
        ctx.fillStyle = NAVY_DARK;
        ctx.fillText(after, cursor, 1008);
      } else {
        ctx.textAlign = 'center';
        ctx.fillStyle = NAVY_DARK;
        ctx.fillText(footer, 720, 1008);
      }

      return canvas;
    });
  }

  function canvasToJpeg(canvas) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(
        function (blob) {
          if (blob) resolve(blob);
          else reject(new Error('The poster could not be encoded.'));
        },
        'image/jpeg',
        0.95,
      );
    });
  }

  function closeActiveModal() {
    if (!activeModal) return;
    activeModal.cleanup();
    activeModal = null;
  }

  function downloadBlob(blobUrl, filename) {
    var link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  function openModal(blob, filename, shareTitle, onToast) {
    closeActiveModal();

    var previousFocus = document.activeElement;
    var blobUrl = URL.createObjectURL(blob);
    var background = ['#global-header', '#main', '#global-footer']
      .map(function (selector) {
        return document.querySelector(selector);
      })
      .filter(Boolean);
    var overlay = document.createElement('div');
    overlay.className = 'poster-modal';
    overlay.innerHTML =
      '<button class="poster-backdrop" type="button" tabindex="-1" aria-label="' + escapeHtml(i18n.t('event.close')) + '"></button>' +
      '<div class="poster-dialog" role="dialog" aria-modal="true" aria-labelledby="poster-modal-title">' +
      '<div class="poster-head"><div><p class="poster-eyebrow">TEAM CERTIFICATE</p><h2 class="poster-title" id="poster-modal-title">' +
      escapeHtml(shareTitle || i18n.t('event.posterPreview')) +
      '</h2></div><button class="poster-close" type="button" aria-label="' +
      escapeHtml(i18n.t('event.close')) +
      '">' +
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>' +
      '</button></div>' +
      '<img class="poster-preview" alt="' +
      escapeHtml(i18n.t('event.posterAlt')) +
      '">' +
      '<div class="poster-actions">' +
      '<button class="btn btn-solid" type="button" data-poster-share>' +
      escapeHtml(i18n.t('event.shareNow')) +
      '</button>' +
      '<a class="btn btn-outline" download="' +
      escapeHtml(filename) +
      '" data-poster-download>' +
      escapeHtml(i18n.t('event.downloadJpg')) +
      '</a>' +
      '</div></div>';

    var preview = overlay.querySelector('.poster-preview');
    preview.src = blobUrl;
    var downloadLink = overlay.querySelector('[data-poster-download]');
    downloadLink.href = blobUrl;

    var file = new File([blob], filename, { type: 'image/jpeg' });
    var shareButton = overlay.querySelector('[data-poster-share]');

    function onKeydown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }

      if (event.key !== 'Tab') return;
      var focusable = overlay.querySelectorAll(
        'button:not([disabled]):not([tabindex="-1"]), a[href], [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable.length) return;
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    function close() {
      if (!overlay.isConnected) return;
      overlay.remove();
      document.removeEventListener('keydown', onKeydown);
      document.body.classList.remove('no-scroll');
      background.forEach(function (element) {
        element.removeAttribute('inert');
      });
      URL.revokeObjectURL(blobUrl);
      activeModal = null;
      if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
    }

    function share() {
      var canShareFiles = false;
      try {
        canShareFiles =
          typeof navigator.share === 'function' &&
          typeof navigator.canShare === 'function' &&
          navigator.canShare({ files: [file] });
      } catch (error) {
        canShareFiles = false;
      }

      if (!canShareFiles) {
        downloadBlob(blobUrl, filename);
        if (typeof onToast === 'function') onToast(i18n.t('event.shareUnavailable'));
        return;
      }

      navigator
        .share({ files: [file], title: shareTitle })
        .then(function () {
          close();
        })
        .catch(function (error) {
          if (error && error.name === 'AbortError') return;
          downloadBlob(blobUrl, filename);
          if (typeof onToast === 'function') onToast(i18n.t('event.shareUnavailable'));
        });
    }

    overlay.querySelector('.poster-backdrop').addEventListener('click', close);
    overlay.querySelector('.poster-close').addEventListener('click', close);
    shareButton.addEventListener('click', share);
    downloadLink.addEventListener('click', function () {
      if (typeof onToast === 'function') {
        window.setTimeout(function () {
          onToast(i18n.t('event.posterDownloaded'));
        }, 120);
      }
    });
    document.addEventListener('keydown', onKeydown);
    document.body.classList.add('no-scroll');
    background.forEach(function (element) {
      element.setAttribute('inert', '');
    });
    document.body.appendChild(overlay);
    overlay.querySelector('.poster-close').focus();

    activeModal = { cleanup: close };
  }

  function open(options) {
    var eventData = options && options.eventData;
    var division = options && options.division;
    var result = options && options.result;
    if (!eventData || !division || !result || !i18n) {
      return Promise.reject(new Error('Missing poster data.'));
    }

    return buildTeamPosterCanvas(eventData, division, result)
      .then(canvasToJpeg)
      .then(function (blob) {
        var filename = posterFilename(division, result);
        var divisionTitle = i18n.tText(division.title);
        var teamTitle = result.abbr
          ? result.abbr +
            ' ' +
            (i18n.getLanguage() === 'en' ? divisionTitle.toUpperCase() : divisionTitle)
          : i18n.tText(result.school);
        openModal(blob, filename, teamTitle, options.onToast);
        return true;
      });
  }

  KCVA.sharePoster = { open: open };
})();
