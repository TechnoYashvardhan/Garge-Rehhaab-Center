import './style.css';
import { translations } from './translations.js';
import Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin';
import { animate, inView, stagger } from 'motion';

gsap.registerPlugin(ScrollTrigger, SplitText, DrawSVGPlugin);

// ── State ──
let currentLang = 'en';
let activeCondId = '1';
let lenis = null;
let heroSplit = null;
let quoteSplit = null;
let quoteTrigger = null;
const mm = gsap.matchMedia();
let marqueeTween = null;
let firefliesEnabled = true;
let tiltEnabled = false;
let tiltOffset = { x: 0, y: 0 };
let navbarScrollBound = false;
let activeChapterKey = 'mobileChapHero';

// Device detection for optimal desktop vs touch motion
const isDesktopFine = () => window.matchMedia('(pointer: fine) and (min-width: 1024px)').matches;
const isMobileLayout = () => window.innerWidth < 1024;
const haptic = (pattern = 10) => {
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch {
    // ignore unsupported devices
  }
};

// Safe localStorage helpers
const readPref = (key, fallback) => {
  try {
    const val = localStorage.getItem(key);
    return val !== null ? val : fallback;
  } catch {
    return fallback;
  }
};
const writePref = (key, val) => {
  try {
    localStorage.setItem(key, val);
  } catch {
    // private browsing
  }
};

const savedLang = readPref('grc_lang', 'en');
currentLang = savedLang === 'hi' ? 'hi' : 'en';

const t = (key) => translations[currentLang]?.[key] ?? translations.en[key] ?? '';

// ── IST Live Clinic Status ──
function updateClinicStatus() {
  const dot = document.getElementById('clinicStatusDot');
  const txt = document.getElementById('clinicStatusText');
  const mobileDot = document.getElementById('mobileOpenDot');

  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
      hour: 'numeric',
      minute: 'numeric',
      hour12: false,
    }).formatToParts(new Date());

    const day = parts.find((p) => p.type === 'weekday')?.value;
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    const mins = hour * 60 + minute;
    const isOpen = day !== 'Sun' && mins >= 12 * 60 && mins < 18 * 60;

    if (dot) {
      dot.classList.toggle('is-open', isOpen);
      dot.classList.toggle('bg-emerald-500', isOpen);
      dot.classList.toggle('bg-amber-400', !isOpen);
    }
    if (txt) {
      txt.textContent = isOpen ? t('statusOpen') : t('statusClosed');
    }
    if (mobileDot) {
      mobileDot.classList.toggle('hidden', !isOpen);
    }
  } catch {
    if (txt) txt.textContent = t('statusClosed');
  }
}

// ── Condition Detail Renderer (Desktop Panel + Mobile Bottom Sheet) ──
function renderTagsInto(container, tagsRaw) {
  if (!container) return;
  container.innerHTML = '';
  tagsRaw.split('·').map((s) => s.trim()).filter(Boolean).forEach((tag) => {
    const chip = document.createElement('span');
    chip.className = 'inline-flex items-center rounded-full border border-sage/20 bg-sage-mist px-3 py-1 text-[11px] font-semibold text-navy';
    chip.textContent = tag;
    container.appendChild(chip);
  });
}

function renderConditionDetail(condId, shouldAnimate = false) {
  activeCondId = String(condId);
  const baseTitle = t(`cond${activeCondId}`);
  const subTitle = translations[currentLang]?.[`cond${activeCondId}Sub`];
  const fullTitle = subTitle ? `${baseTitle} — ${subTitle}` : baseTitle;
  const detailText = t(`cond${activeCondId}Detail`);
  const tagsRaw = t(`cond${activeCondId}Tags`);

  // Desktop card
  const titleEl = document.getElementById('condDetailTitle');
  const bodyEl = document.getElementById('condDetailBody');
  const tagsEl = document.getElementById('condDetailTags');
  const card = document.getElementById('condDetailCard');
  if (titleEl) titleEl.textContent = fullTitle;
  if (bodyEl) bodyEl.textContent = detailText;
  renderTagsInto(tagsEl, tagsRaw);

  // Mobile sheet content
  const sTitle = document.getElementById('condSheetTitle');
  const sBody = document.getElementById('condSheetBody');
  const sTags = document.getElementById('condSheetTags');
  if (sTitle) sTitle.textContent = fullTitle;
  if (sBody) sBody.textContent = detailText;
  renderTagsInto(sTags, tagsRaw);

  document.querySelectorAll('.cond-chip').forEach((btn) => {
    const active = btn.getAttribute('data-cond') === activeCondId;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
    if (active && shouldAnimate) {
      animate(btn, { scale: [0.94, 1.03, 1] }, { duration: 0.35, ease: 'easeOut' });
    }
  });

  if (shouldAnimate && card && !isMobileLayout()) {
    animate(
      card,
      { opacity: [0.45, 1], y: [10, 0], scale: [0.985, 1] },
      { duration: 0.42, ease: [0.16, 1, 0.3, 1] }
    );
  }
}

// ── Reusable Native Mobile Bottom Sheet Controller (with drag-to-close) ──
function createBottomSheet(backdropId, panelId, closeBtnId) {
  const backdrop = document.getElementById(backdropId);
  const panel = document.getElementById(panelId);
  const closeBtn = document.getElementById(closeBtnId);
  if (!backdrop || !panel) return { open: () => {}, close: () => {} };

  const open = () => {
    backdrop.classList.add('is-open');
    panel.classList.add('is-open');
    document.body.classList.add('is-locked');
    haptic(12);
    closeBtn?.focus();
  };

  const close = () => {
    backdrop.classList.remove('is-open');
    panel.classList.remove('is-open');
    panel.style.transform = '';
    document.body.classList.remove('is-locked');
  };

  backdrop.addEventListener('click', close);
  closeBtn?.addEventListener('click', close);

  // Swipe-down gesture on drag handle / top of sheet
  let startY = 0;
  let dragging = false;
  panel.addEventListener('touchstart', (e) => {
    if (panel.scrollTop > 0) return;
    startY = e.touches[0].clientY;
    dragging = true;
    panel.style.transition = 'none';
  }, { passive: true });

  panel.addEventListener('touchmove', (e) => {
    if (!dragging) return;
    const dy = e.touches[0].clientY - startY;
    if (dy > 0) {
      panel.style.transform = `translateY(${dy}px)`;
    }
  }, { passive: true });

  panel.addEventListener('touchend', (e) => {
    if (!dragging) return;
    dragging = false;
    panel.style.transition = '';
    const dy = e.changedTouches[0].clientY - startY;
    if (dy > 85) {
      close();
    } else {
      panel.style.transform = '';
    }
  }, { passive: true });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panel.classList.contains('is-open')) close();
  });

  return { open, close };
}

// ── SplitText Safe Setup (Skips word-splitting on Hindi Devanagari) ──
function cleanupSplits() {
  if (quoteTrigger) {
    quoteTrigger.kill();
    quoteTrigger = null;
  }
  if (quoteSplit) {
    quoteSplit.revert();
    quoteSplit = null;
  }
  if (heroSplit) {
    heroSplit.revert();
    heroSplit = null;
  }
}

function setupQuoteScrub() {
  const quoteEl = document.getElementById('scrubQuote');
  if (!quoteEl) return;

  if (quoteTrigger) {
    quoteTrigger.kill();
    quoteTrigger = null;
  }
  if (quoteSplit) {
    quoteSplit.revert();
    quoteSplit = null;
  }

  if (currentLang === 'hi') {
    gsap.set(quoteEl, { opacity: 1 });
    return;
  }

  quoteSplit = new SplitText(quoteEl, { type: 'words' });
  gsap.set(quoteSplit.words, { opacity: 0.22 });
  quoteTrigger = gsap.to(quoteSplit.words, {
    opacity: 1,
    stagger: 0.08,
    ease: 'none',
    scrollTrigger: {
      trigger: quoteEl,
      start: 'top 84%',
      end: 'bottom 45%',
      scrub: 0.5,
    },
  });
}

// ── i18n Language Switcher ──
function updateLanguage(lang, isUserClick = false) {
  currentLang = translations[lang] ? lang : 'en';
  document.documentElement.lang = currentLang;

  cleanupSplits();

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (translations[currentLang]?.[key] !== undefined) {
      el.textContent = translations[currentLang][key];
    }
  });

  document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    const key = el.getAttribute('data-i18n-aria');
    if (translations[currentLang]?.[key] !== undefined) {
      el.setAttribute('aria-label', translations[currentLang][key]);
    }
  });

  document.title = t('pageTitle');
  const descMeta = document.querySelector('meta[name="description"]');
  if (descMeta) descMeta.setAttribute('content', t('pageDesc'));

  // Sync marquee clone text
  const track = document.getElementById('marqueeTrack');
  if (track) {
    const groups = track.querySelectorAll('.marquee-group');
    if (groups.length === 2) groups[1].innerHTML = groups[0].innerHTML;
  }

  // Sync mobile chapter pill & tilt text
  const chapLabel = document.getElementById('mobileChapterLabel');
  if (chapLabel) chapLabel.textContent = t(activeChapterKey);
  const tiltText = document.getElementById('mobileTiltText');
  if (tiltText) tiltText.textContent = t(tiltEnabled ? 'mobileTiltActive' : 'mobileTiltBtn');

  // Update segmented switch thumb with spring
  const btnEn = document.getElementById('lang-en');
  const btnHi = document.getElementById('lang-hi');
  const thumb = document.getElementById('langThumb');
  const isHi = currentLang === 'hi';

  if (btnEn && btnHi) {
    btnEn.setAttribute('aria-pressed', isHi ? 'false' : 'true');
    btnHi.setAttribute('aria-pressed', isHi ? 'true' : 'false');
    btnEn.classList.toggle('text-white', !isHi);
    btnEn.classList.toggle('opacity-75', isHi);
    btnHi.classList.toggle('text-white', isHi);
    btnHi.classList.toggle('opacity-75', !isHi);
  }

  if (thumb) {
    const targetX = isHi ? '100%' : '0%';
    if (isUserClick) {
      haptic(8);
      animate(thumb, { x: targetX }, { type: 'spring', stiffness: 420, damping: 32 });
    } else {
      thumb.style.transform = `translateX(${targetX})`;
    }
  }

  renderConditionDetail(activeCondId, false);
  updateClinicStatus();
  setupQuoteScrub();

  writePref('grc_lang', currentLang);
  ScrollTrigger.refresh();
}

// ── Lenis Smooth Scroll (Desktop fine pointer ONLY — native 120Hz touch on mobile!) ──
function lenisTick(time) {
  if (lenis) lenis.raf(time * 1000);
}

function initLenisIfDesktop() {
  if (!isDesktopFine() || lenis) return;
  lenis = new Lenis({
    duration: 1.15,
    easing: (x) => Math.min(1, 1.001 - Math.pow(2, -10 * x)),
    smoothWheel: true,
  });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add(lenisTick);
  gsap.ticker.lagSmoothing(0);
}

// ── Preloader & Hero Entrance ──
function playHeroEntrance() {
  const heroTitle = document.getElementById('heroTitle');
  const staggers = document.querySelectorAll('.hero-stagger');
  const guidingPath = document.getElementById('heroGuidingPath');

  const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });

  if (heroTitle && currentLang === 'en') {
    heroSplit = new SplitText(heroTitle, { type: 'words' });
    tl.from(heroSplit.words, {
      yPercent: 45,
      opacity: 0,
      duration: 0.85,
      stagger: 0.04,
      clearProps: 'transform',
    }, 0.05);
  } else if (heroTitle) {
    tl.from(heroTitle, { y: 24, opacity: 0, duration: 0.8, clearProps: 'transform' }, 0.05);
  }

  tl.from(staggers, {
    y: 20,
    opacity: 0,
    duration: 0.75,
    stagger: 0.08,
    clearProps: 'transform',
  }, 0.14);

  if (guidingPath) {
    gsap.fromTo(guidingPath, { drawSVG: '0%' }, { drawSVG: '100%', duration: 2.1, ease: 'power2.out', delay: 0.25 });
  }
}

function runPreloader() {
  const preloader = document.getElementById('preloader');
  if (!preloader) {
    playHeroEntrance();
    return;
  }

  const tl = gsap.timeline({
    onComplete: () => {
      preloader.classList.add('is-done');
      preloader.style.display = 'none';
    },
  });

  tl.fromTo('#preCircle', { drawSVG: '0%' }, { drawSVG: '100%', duration: 0.68, ease: 'power2.inOut' })
    .fromTo('#preArc', { drawSVG: '0%' }, { drawSVG: '100%', duration: 0.45, ease: 'power2.out' }, 0.22)
    .fromTo('#preSprout', { drawSVG: '0%' }, { drawSVG: '100%', duration: 0.6, ease: 'power2.out' }, 0.3)
    .to(preloader, {
      yPercent: -100,
      duration: 0.7,
      ease: 'expo.inOut',
      onStart: () => playHeroEntrance(),
    }, '+=0.12');
}

// ── Scroll Choreography ──
function setupScrollChoreography() {
  mm.revert();

  // Top scroll progress bar
  gsap.to('#scrollProgress', {
    scaleX: 1,
    ease: 'none',
    scrollTrigger: {
      trigger: document.body,
      start: 'top top',
      end: 'bottom bottom',
      scrub: 0.15,
    },
  });

  // Adaptive navbar polarity + Mobile Chapter Progress Ring
  const navbar = document.getElementById('navbar');
  const ring = document.getElementById('mobileProgressRing');
  const chapLabel = document.getElementById('mobileChapterLabel');
  const chapSections = [
    { id: 'hero', key: 'mobileChapHero' },
    { id: 'mission', key: 'mobileChapMission' },
    { id: 'about', key: 'mobileChapAbout' },
    { id: 'services', key: 'mobileChapServices' },
    { id: 'darkroom', key: 'mobileChapDarkRoom' },
    { id: 'conditions', key: 'mobileChapConditions' },
    { id: 'event', key: 'mobileChapEvent' },
    { id: 'founder', key: 'mobileChapFounder' },
    { id: 'reviews', key: 'mobileChapReviews' },
    { id: 'contact', key: 'mobileChapContact' },
  ];
  const RING_CIRC = 69.12;

  const syncScrollUI = () => {
    const y = window.scrollY;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const progress = Math.min(1, Math.max(0, y / maxScroll));

    if (ring) {
      ring.style.strokeDashoffset = String(RING_CIRC * (1 - progress));
    }

    // Active chapter label for mobile pill
    let currentKey = 'mobileChapHero';
    for (const s of chapSections) {
      const el = document.getElementById(s.id);
      if (el && el.getBoundingClientRect().top <= window.innerHeight * 0.4) {
        currentKey = s.key;
      }
    }
    if (currentKey !== activeChapterKey) {
      activeChapterKey = currentKey;
      if (chapLabel) chapLabel.textContent = t(activeChapterKey);
    }

    // Navbar theme polarity
    if (!navbar) return;
    let activeTheme = 'dark';
    document.querySelectorAll('[data-nav-theme]').forEach((sec) => {
      const rect = sec.getBoundingClientRect();
      if (rect.top <= 72 && rect.bottom >= 72) {
        activeTheme = sec.getAttribute('data-nav-theme') || 'light';
      }
    });

    if (y <= 40) {
      navbar.classList.remove('is-scrolled', 'is-dark-section');
    } else if (activeTheme === 'dark') {
      navbar.classList.add('is-dark-section');
      navbar.classList.remove('is-scrolled');
    } else {
      navbar.classList.add('is-scrolled');
      navbar.classList.remove('is-dark-section');
    }
  };

  if (!navbarScrollBound) {
    window.addEventListener('scroll', syncScrollUI, { passive: true });
    navbarScrollBound = true;
  }
  syncScrollUI();

  // Smooth reveals with generous margin so fast mobile thumb scrolls never stall
  document.querySelectorAll('.reveal-up').forEach((el) => {
    if (el.dataset.revealed === '1') return;
    el.style.opacity = '0';
    el.style.transform = 'translateY(24px)';
    inView(
      el,
      () => {
        if (el.dataset.revealed === '1') return;
        el.dataset.revealed = '1';
        animate(el, { opacity: [0, 1], y: [24, 0] }, { duration: 0.65, ease: [0.16, 1, 0.3, 1] });
      },
      { margin: '0px 0px -3% 0px' }
    );
  });

  // Animated Counters
  document.querySelectorAll('.counter:not(.is-counted)').forEach((counter) => {
    const target = Number(counter.getAttribute('data-target') || 0);
    inView(counter, () => {
      if (counter.classList.contains('is-counted')) return;
      counter.classList.add('is-counted');
      const obj = { val: 0 };
      gsap.to(obj, {
        val: target,
        duration: 1.6,
        ease: 'power3.out',
        onUpdate: () => {
          counter.textContent = String(Math.round(obj.val));
        },
      });
    });
  });

  // Mission botanical vine DrawSVG
  const vine = document.getElementById('missionVine');
  if (vine) {
    gsap.fromTo(
      vine,
      { drawSVG: '0%' },
      {
        drawSVG: '100%',
        ease: 'none',
        scrollTrigger: {
          trigger: vine,
          start: 'top 92%',
          end: 'top 55%',
          scrub: 0.5,
        },
      }
    );
  }

  // Subtle parallax on arched editorial portraits
  document.querySelectorAll('.parallax-img').forEach((img) => {
    gsap.to(img, {
      yPercent: -5,
      scale: 1.05,
      ease: 'none',
      scrollTrigger: {
        trigger: img.parentElement,
        start: 'top bottom',
        end: 'bottom top',
        scrub: 0.5,
      },
    });
  });

  // Desktop-only Pinned Horizontal Storybook & Polaroid straightening
  mm.add('(min-width: 1024px)', () => {
    document.querySelectorAll('[data-polaroid]').forEach((card) => {
      const startRot = Number(card.getAttribute('data-polaroid') || 0);
      gsap.fromTo(
        card,
        { rotation: startRot * 2.1, y: startRot > 0 ? 34 : -18 },
        {
          rotation: 0,
          y: 0,
          ease: 'none',
          scrollTrigger: {
            trigger: '#event',
            start: 'top 80%',
            end: 'center center',
            scrub: 0.8,
          },
        }
      );
    });

    const wrap = document.getElementById('servicesPinWrap');
    const track = document.getElementById('servicesTrack');
    const prog = document.getElementById('therapyProgress');
    const stepEl = document.getElementById('therapyStepNow');
    if (!wrap || !track) return;

    const getScrollAmount = () => Math.max(0, track.scrollWidth - window.innerWidth + 80);

    gsap.to(track, {
      x: () => -getScrollAmount(),
      ease: 'none',
      scrollTrigger: {
        trigger: wrap,
        start: 'top top',
        end: () => `+=${getScrollAmount()}`,
        pin: true,
        scrub: 0.8,
        invalidateOnRefresh: true,
        onUpdate: (self) => {
          if (prog) gsap.set(prog, { scaleX: Math.max(0.14, self.progress) });
          if (stepEl) {
            const step = Math.min(7, Math.max(1, Math.round(self.progress * 6) + 1));
            stepEl.textContent = String(step).padStart(2, '0');
          }
        },
      },
    });
  });

  // Marquee seamless loop
  const marqueeTrack = document.getElementById('marqueeTrack');
  if (marqueeTrack) {
    if (!marqueeTrack.dataset.cloned) {
      const firstGroup = marqueeTrack.querySelector('.marquee-group');
      if (firstGroup) {
        const clone = firstGroup.cloneNode(true);
        clone.setAttribute('aria-hidden', 'true');
        marqueeTrack.appendChild(clone);
        marqueeTrack.dataset.cloned = '1';
      }
    }
    if (marqueeTween) marqueeTween.kill();
    marqueeTween = gsap.to(marqueeTrack, {
      xPercent: -50,
      duration: 30,
      ease: 'none',
      repeat: -1,
    });

    if (!marqueeTrack.dataset.hoverBound) {
      marqueeTrack.addEventListener('mouseenter', () => marqueeTween?.timeScale(0.25));
      marqueeTrack.addEventListener('mouseleave', () => marqueeTween?.timeScale(1));
      marqueeTrack.dataset.hoverBound = '1';
    }
  }
}

// ── Mobile-Only Swipe Carousel Sync (Therapies + Reviews) ──
function setupMobileCarousels() {
  // Therapies carousel dots + Prev/Next buttons
  const area = document.getElementById('servicesScrollArea');
  const cards = area ? [...area.querySelectorAll('.therapy-card')] : [];
  const dots = [...document.querySelectorAll('#mobileTherapyDots .story-dot')];
  const countEl = document.getElementById('mobileTherapyCount');
  const prevBtn = document.getElementById('mobileTherapyPrev');
  const nextBtn = document.getElementById('mobileTherapyNext');
  let activeTherapyIdx = 0;

  if (area && cards.length > 0) {
    const syncDots = () => {
      if (!isMobileLayout()) return;
      const areaCenter = area.scrollLeft + area.clientWidth / 2;
      let closest = 0;
      let minDist = Infinity;
      cards.forEach((c, idx) => {
        const center = c.offsetLeft + c.offsetWidth / 2;
        const dist = Math.abs(center - areaCenter);
        if (dist < minDist) {
          minDist = dist;
          closest = idx;
        }
      });
      if (closest !== activeTherapyIdx) {
        activeTherapyIdx = closest;
        haptic(6);
      }
      dots.forEach((d, i) => d.classList.toggle('is-active', i === closest));
      if (countEl) countEl.textContent = `${String(closest + 1).padStart(2, '0')} / 07`;
    };

    area.addEventListener('scroll', syncDots, { passive: true });

    const scrollToCard = (idx) => {
      const clamped = Math.max(0, Math.min(cards.length - 1, idx));
      const c = cards[clamped];
      if (!c) return;
      const targetLeft = c.offsetLeft - (area.clientWidth - c.offsetWidth) / 2;
      area.scrollTo({ left: targetLeft, behavior: 'smooth' });
      haptic(10);
    };

    prevBtn?.addEventListener('click', () => scrollToCard(activeTherapyIdx - 1));
    nextBtn?.addEventListener('click', () => scrollToCard(activeTherapyIdx + 1));
  }

  // Review filmstrip dots
  const strip = document.getElementById('reviewsFilmstrip');
  const rItems = strip ? [...strip.querySelectorAll('.lightbox-trigger')] : [];
  const rDots = [...document.querySelectorAll('#mobileReviewDots .story-dot')];
  if (strip && rItems.length > 0 && rDots.length > 0) {
    strip.addEventListener('scroll', () => {
      if (!isMobileLayout()) return;
      const ratio = strip.scrollLeft / Math.max(1, strip.scrollWidth - strip.clientWidth);
      const idx = Math.min(rDots.length - 1, Math.round(ratio * (rDots.length - 1)));
      rDots.forEach((d, i) => d.classList.toggle('is-active', i === idx));
    }, { passive: true });
  }
}

// ── Therapy Card Interactive Glow & Desktop 3D Tilt ──
function setupTherapyCards() {
  document.querySelectorAll('.therapy-card').forEach((card) => {
    card.addEventListener('pointermove', (e) => {
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - rect.left}px`);
      card.style.setProperty('--my', `${e.clientY - rect.top}px`);

      if (!isDesktopFine()) return;
      const rx = ((e.clientY - rect.top) / rect.height - 0.5) * -5;
      const ry = ((e.clientX - rect.left) / rect.width - 0.5) * 6;
      gsap.to(card, { rotateX: rx, rotateY: ry, transformPerspective: 900, duration: 0.4, ease: 'power2.out' });
    });

    card.addEventListener('pointerleave', () => {
      if (!isDesktopFine()) return;
      gsap.to(card, { rotateX: 0, rotateY: 0, duration: 0.6, ease: 'elastic.out(1, 0.5)' });
    });
  });
}

// ── Hero Cursor Orbs, Custom Halo Cursor & Magnetic Buttons (Desktop) ──
function setupCursorInteractions() {
  const orbs = [...document.querySelectorAll('[data-parallax-orb]')].map((el) => ({
    factor: Number(el.getAttribute('data-parallax-orb') || 0.03),
    qx: gsap.quickTo(el, 'x', { duration: 1.3, ease: 'power3.out' }),
    qy: gsap.quickTo(el, 'y', { duration: 1.3, ease: 'power3.out' }),
  }));

  // Expose subtle orb nudge for Mobile Gyroscope Tilt Glow!
  window.__nudgeOrbs = (dx, dy) => {
    orbs.forEach(({ factor, qx, qy }) => {
      qx(dx * factor * 5);
      qy(dy * factor * 5);
    });
  };

  if (!isDesktopFine()) return;

  const halo = document.getElementById('haloCursor');
  const dot = document.getElementById('haloCursorDot');
  const label = document.getElementById('haloCursorLabel');
  if (halo && dot) {
    const hX = gsap.quickTo(halo, 'x', { duration: 0.28, ease: 'power3.out' });
    const hY = gsap.quickTo(halo, 'y', { duration: 0.28, ease: 'power3.out' });
    const dX = gsap.quickTo(dot, 'x', { duration: 0.08, ease: 'power3.out' });
    const dY = gsap.quickTo(dot, 'y', { duration: 0.08, ease: 'power3.out' });

    window.addEventListener('pointermove', (e) => {
      halo.classList.add('is-visible');
      dot.classList.add('is-visible');
      hX(e.clientX);
      hY(e.clientY);
      dX(e.clientX);
      dY(e.clientY);

      const dx = e.clientX - window.innerWidth / 2;
      const dy = e.clientY - window.innerHeight / 2;
      orbs.forEach(({ factor, qx, qy }) => {
        qx(dx * factor);
        qy(dy * factor);
      });
    }, { passive: true });

    document.addEventListener('pointerleave', () => {
      halo.classList.remove('is-visible');
      dot.classList.remove('is-visible');
    });

    document.querySelectorAll('a, button, [role="button"]').forEach((el) => {
      el.addEventListener('pointerenter', () => {
        const custom = el.getAttribute('data-cursor');
        if (custom && label) {
          label.textContent = custom;
          halo.classList.add('is-label');
        } else {
          halo.classList.add('is-hover');
        }
      });
      el.addEventListener('pointerleave', () => {
        halo.classList.remove('is-hover', 'is-label');
        if (label) label.textContent = '';
      });
    });
  }

  // Magnetic Buttons
  document.querySelectorAll('[data-magnetic]').forEach((el) => {
    el.addEventListener('pointermove', (e) => {
      const rect = el.getBoundingClientRect();
      const x = (e.clientX - (rect.left + rect.width / 2)) * 0.22;
      const y = (e.clientY - (rect.top + rect.height / 2)) * 0.22;
      gsap.to(el, { x, y, duration: 0.35, ease: 'power3.out' });
    });
    el.addEventListener('pointerleave', () => {
      gsap.to(el, { x: 0, y: 0, duration: 0.65, ease: 'elastic.out(1, 0.4)' });
    });
  });
}

// ── Mobile-Only Phone Gyroscope Tilt Glow ──
function setupMobileTiltGlow() {
  const btn = document.getElementById('mobileTiltBtn');
  const txt = document.getElementById('mobileTiltText');
  if (!btn) return;

  const handleOrientation = (e) => {
    if (!tiltEnabled) return;
    const gx = Math.max(-30, Math.min(30, e.gamma || 0)); // left/right
    const by = Math.max(-30, Math.min(30, (e.beta || 45) - 45)); // forward/back
    tiltOffset.x = gx / 30;
    tiltOffset.y = by / 30;
    if (window.__nudgeOrbs) {
      window.__nudgeOrbs(gx * 8, by * 8);
    }
  };

  btn.addEventListener('click', async () => {
    haptic(14);
    if (tiltEnabled) {
      tiltEnabled = false;
      tiltOffset = { x: 0, y: 0 };
      window.removeEventListener('deviceorientation', handleOrientation);
      btn.setAttribute('aria-pressed', 'false');
      if (txt) txt.textContent = t('mobileTiltBtn');
      return;
    }

    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== 'granted') return;
      }
      window.addEventListener('deviceorientation', handleOrientation, { passive: true });
      tiltEnabled = true;
      btn.setAttribute('aria-pressed', 'true');
      if (txt) txt.textContent = t('mobileTiltActive');
    } catch {
      // Fallback gentle shimmer pulse if device lacks gyroscope
      btn.classList.add('opacity-75');
    }
  });
}

// ── Interactive Dark Room Sensory Sanctuary Canvas ──
function setupDarkRoomCanvas() {
  const canvas = document.getElementById('sensoryCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const palette = [
    '79, 163, 148',   // soft sage
    '246, 203, 110',  // warm marigold
    '155, 148, 224',  // calm lavender
    '110, 179, 214',  // twilight sky
  ];

  let ripples = [];
  let fireflies = [];
  let width = 0;
  let height = 0;
  let rafId = null;
  let isVisible = false;
  let lastSpawn = 0;

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = rect.width;
    height = rect.height;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (fireflies.length === 0 && width > 0 && height > 0) {
      fireflies = Array.from({ length: 24 }, (_, i) => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.3,
        vy: (Math.random() - 0.5) * 0.3,
        r: 1.5 + Math.random() * 2.5,
        color: palette[i % palette.length],
        phase: Math.random() * Math.PI * 2,
      }));
    }
  };

  const spawnRipple = (x, y, burst = false) => {
    const now = performance.now();
    if (!burst && now - lastSpawn < 50) return;
    lastSpawn = now;
    const color = palette[Math.floor(Math.random() * palette.length)];
    ripples.push({
      x,
      y,
      r: burst ? 10 : 6,
      maxR: burst ? Math.max(190, Math.min(width, 320)) : 120,
      alpha: burst ? 0.55 : 0.36,
      color,
    });
    if (ripples.length > 32) ripples.shift();
  };

  const render = (time) => {
    if (!isVisible) {
      rafId = null;
      return;
    }

    ctx.fillStyle = 'rgba(6, 14, 24, 0.22)';
    ctx.fillRect(0, 0, width, height);

    if (firefliesEnabled) {
      fireflies.forEach((f) => {
        f.x += f.vx + tiltOffset.x * 0.65;
        f.y += f.vy + tiltOffset.y * 0.65;
        if (f.x < 0) f.x = width;
        if (f.x > width) f.x = 0;
        if (f.y < 0) f.y = height;
        if (f.y > height) f.y = 0;
        const glow = 0.35 + 0.35 * Math.sin(time * 0.0014 + f.phase);
        const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 9);
        grad.addColorStop(0, `rgba(${f.color}, ${glow})`);
        grad.addColorStop(1, `rgba(${f.color}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r * 9, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      rp.r += 1.05;
      rp.alpha *= 0.974;

      const grad = ctx.createRadialGradient(rp.x, rp.y, 0, rp.x, rp.y, rp.r);
      grad.addColorStop(0, `rgba(${rp.color}, ${rp.alpha * 0.36})`);
      grad.addColorStop(0.75, `rgba(${rp.color}, ${rp.alpha * 0.14})`);
      grad.addColorStop(1, `rgba(${rp.color}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(${rp.color}, ${rp.alpha * 0.55})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.r * 0.86, 0, Math.PI * 2);
      ctx.stroke();

      if (rp.alpha < 0.01 || rp.r > rp.maxR) {
        ripples.splice(i, 1);
      }
    }

    rafId = requestAnimationFrame(render);
  };

  const startLoop = () => {
    if (!rafId && isVisible) rafId = requestAnimationFrame(render);
  };

  const getPos = (e) => {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return; // avoid interfering with phone scrolling
    const { x, y } = getPos(e);
    spawnRipple(x, y, false);
    startLoop();
  });

  canvas.addEventListener('pointerdown', (e) => {
    const { x, y } = getPos(e);
    spawnRipple(x, y, true);
    haptic(10);
    startLoop();
  });

  // Mobile-only Calm Ripple Bloom button
  document.getElementById('mobileBloomBtn')?.addEventListener('click', () => {
    haptic([12, 35, 18]);
    for (let i = 0; i < 3; i++) {
      setTimeout(() => {
        spawnRipple(width * (0.28 + Math.random() * 0.44), height * (0.28 + Math.random() * 0.44), true);
        startLoop();
      }, i * 180);
    }
  });

  document.getElementById('fireflyToggle')?.addEventListener('click', (e) => {
    firefliesEnabled = !firefliesEnabled;
    e.currentTarget.setAttribute('aria-pressed', firefliesEnabled ? 'true' : 'false');
    e.currentTarget.classList.toggle('opacity-60', !firefliesEnabled);
    haptic(8);
  });

  document.getElementById('sensoryClear')?.addEventListener('click', () => {
    ripples = [];
    ctx.fillStyle = '#060E18';
    ctx.fillRect(0, 0, width, height);
    haptic(8);
  });

  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  const io = new IntersectionObserver(
    (entries) => {
      isVisible = entries[0].isIntersecting;
      if (isVisible) startLoop();
    },
    { threshold: 0.05 }
  );
  io.observe(canvas);

  // Tappable Breathing Pacer (with soft haptic pulse on mobile!)
  const breathInner = document.getElementById('breathInner');
  const breathOuter = document.getElementById('breathOuter');
  const breathLabel = document.getElementById('breathLabel');
  const breathBtn = document.getElementById('breathTapBtn');

  if (breathInner && breathOuter && breathLabel) {
    const phases = [
      { key: 'darkRoomBreathIn', scale: 1.24, outer: 1.15, ms: 4000 },
      { key: 'darkRoomBreathHold', scale: 1.24, outer: 1.15, ms: 2000 },
      { key: 'darkRoomBreathOut', scale: 0.88, outer: 0.96, ms: 4000 },
    ];
    let idx = 0;

    const tickBreath = () => {
      const p = phases[idx];
      breathLabel.textContent = t(p.key);
      animate(breathInner, { scale: p.scale }, { duration: p.ms / 1000, ease: 'easeInOut' });
      animate(breathOuter, { scale: p.outer, rotate: idx * 30 }, { duration: p.ms / 1000, ease: 'easeInOut' });
      idx = (idx + 1) % phases.length;
      setTimeout(tickBreath, p.ms);
    };
    tickBreath();

    breathBtn?.addEventListener('click', () => {
      haptic([24, 50, 24]);
      spawnRipple(width * 0.5, height * 0.5, true);
      animate(breathInner, { scale: [1, 1.32, 1.05] }, { duration: 0.7, ease: [0.16, 1, 0.3, 1] });
      startLoop();
    });
  }
}

// ── Accessible Spring Lightbox Dialog (Single & Grouped) ──
function setupLightbox() {
  const modal = document.getElementById('lightbox');
  const img = document.getElementById('lightboxImg');
  const caption = document.getElementById('lightboxCaption');
  const counter = document.getElementById('lightboxCounter');
  const btnClose = document.getElementById('lightboxClose');
  const btnPrev = document.getElementById('lightboxPrev');
  const btnNext = document.getElementById('lightboxNext');
  if (!modal || !img) return;

  let groupItems = [];
  let groupIndex = 0;
  let lastFocused = null;

  const getItemCaption = (el) => {
    const key = el.getAttribute('data-lightbox-caption-key');
    if (key) return t(key);
    return el.getAttribute('data-lightbox-caption') || el.querySelector('img')?.alt || '';
  };

  const renderSlide = (index, animateSwap = false) => {
    const el = groupItems[index];
    if (!el) return;
    groupIndex = index;
    const src = el.getAttribute('data-lightbox-src') || el.querySelector('img')?.src || '';
    const cap = getItemCaption(el);
    img.src = src;
    img.alt = cap;
    if (caption) caption.textContent = cap;

    const multi = groupItems.length > 1;
    btnPrev?.classList.toggle('hidden', !multi);
    btnNext?.classList.toggle('hidden', !multi);
    if (counter) {
      counter.classList.toggle('hidden', !multi);
      counter.textContent = `${index + 1} / ${groupItems.length}`;
    }

    if (animateSwap) {
      animate(img, { opacity: [0.4, 1], scale: [0.96, 1] }, { duration: 0.35, ease: [0.16, 1, 0.3, 1] });
    }
  };

  const openFrom = (trigger) => {
    lastFocused = document.activeElement;
    const groupName = trigger.getAttribute('data-lightbox-group');
    if (groupName) {
      groupItems = [...document.querySelectorAll(`.lightbox-trigger[data-lightbox-group="${groupName}"]`)];
      groupIndex = Math.max(0, groupItems.indexOf(trigger));
    } else {
      groupItems = [trigger];
      groupIndex = 0;
    }

    renderSlide(groupIndex, false);
    modal.classList.add('is-open');
    document.body.classList.add('is-locked');
    if (lenis) lenis.stop();
    animate(img, { opacity: [0, 1], scale: [0.92, 1] }, { type: 'spring', stiffness: 320, damping: 28 });
    btnClose?.focus();
  };

  const close = () => {
    modal.classList.remove('is-open');
    document.body.classList.remove('is-locked');
    if (lenis) lenis.start();
    if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
  };

  const step = (delta) => {
    if (groupItems.length <= 1) return;
    haptic(8);
    const next = (groupIndex + delta + groupItems.length) % groupItems.length;
    renderSlide(next, true);
  };

  document.querySelectorAll('.lightbox-trigger').forEach((el) => {
    el.addEventListener('click', () => openFrom(el));
    if (el.tagName !== 'BUTTON') {
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openFrom(el);
        }
      });
    }
  });

  btnClose?.addEventListener('click', close);
  btnPrev?.addEventListener('click', () => step(-1));
  btnNext?.addEventListener('click', () => step(1));
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });

  document.addEventListener('keydown', (e) => {
    if (!modal.classList.contains('is-open')) return;
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
  });
}

// ── Mobile Menu, Quick Jump Sheet & Smooth Anchor Scrolling ──
function setupNavigation(chapterSheet) {
  const hamburger = document.getElementById('hamburger');
  const mobileMenu = document.getElementById('mobileMenu');
  const mobileLinks = [...document.querySelectorAll('.mobile-nav-link')];

  const closeMenu = () => {
    if (!mobileMenu || !hamburger) return;
    mobileMenu.classList.add('opacity-0', 'pointer-events-none');
    hamburger.classList.remove('is-open');
    hamburger.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('is-locked');
    if (lenis) lenis.start();
  };

  const toggleMenu = () => {
    if (!mobileMenu || !hamburger) return;
    const willOpen = mobileMenu.classList.contains('pointer-events-none');
    mobileMenu.classList.toggle('opacity-0', !willOpen);
    mobileMenu.classList.toggle('pointer-events-none', !willOpen);
    hamburger.classList.toggle('is-open', willOpen);
    hamburger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    document.body.classList.toggle('is-locked', willOpen);
    haptic(10);
    if (lenis) willOpen ? lenis.stop() : lenis.start();
    if (willOpen && mobileLinks.length > 0) {
      animate(
        mobileLinks,
        { opacity: [0, 1], x: [-18, 0] },
        { delay: stagger(0.045), duration: 0.4, ease: [0.16, 1, 0.3, 1] }
      );
    }
  };

  hamburger?.addEventListener('click', toggleMenu);
  mobileLinks.forEach((link) => link.addEventListener('click', closeMenu));

  document.querySelectorAll('.chapter-jump-link').forEach((link) => {
    link.addEventListener('click', () => {
      chapterSheet.close();
      haptic(8);
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && mobileMenu && !mobileMenu.classList.contains('pointer-events-none')) {
      closeMenu();
    }
  });

  // Smooth anchor scrolling (Lenis on desktop, native smooth on mobile)
  document.querySelectorAll('a[href^="#"]').forEach((anchor) => {
    anchor.addEventListener('click', (e) => {
      const id = anchor.getAttribute('href');
      if (!id || id === '#') return;
      const target = document.querySelector(id);
      if (!target) return;
      e.preventDefault();
      if (lenis) {
        lenis.scrollTo(target, { offset: -20 });
      } else {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });
}

// ── Boot ──
document.addEventListener('DOMContentLoaded', () => {
  initLenisIfDesktop();

  const condSheet = createBottomSheet('condSheetBackdrop', 'condSheetPanel', 'condSheetClose');
  const chapterSheet = createBottomSheet('chapterSheetBackdrop', 'chapterSheetPanel', 'chapterSheetClose');

  updateLanguage(currentLang, false);
  setupNavigation(chapterSheet);
  setupMobileCarousels();
  setupTherapyCards();
  setupCursorInteractions();
  setupMobileTiltGlow();
  setupDarkRoomCanvas();
  setupLightbox();
  setupScrollChoreography();

  // Language buttons
  document.getElementById('lang-en')?.addEventListener('click', () => updateLanguage('en', true));
  document.getElementById('lang-hi')?.addEventListener('click', () => updateLanguage('hi', true));

  // Mobile chapter floating pill
  document.getElementById('mobileChapterPill')?.addEventListener('click', chapterSheet.open);

  // Condition chips: desktop updates side panel, mobile opens native Bottom Sheet Drawer!
  document.querySelectorAll('.cond-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      renderConditionDetail(btn.getAttribute('data-cond'), true);
      if (isMobileLayout()) condSheet.open();
    });
  });

  // Ensure hero video plays smoothly on mobile browsers
  const heroVideo = document.getElementById('heroVideo');
  if (heroVideo) {
    heroVideo.muted = true;
    heroVideo.play().catch(() => {});
  }

  setInterval(updateClinicStatus, 60000);
  window.addEventListener('load', () => ScrollTrigger.refresh());

  runPreloader();
});
