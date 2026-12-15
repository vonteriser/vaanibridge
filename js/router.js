/**
 * router.js
 * -----------------------------------------------------------------------------
 * State-driven page controller. Mounts one page at a time, owns page timers,
 * reveals build targets, and controls the bottom-up secondary navigation.
 */

import home from '../pages/page1-home.js';
import pipeline from '../pages/page2-pipeline.js';
import wearable from '../pages/page3-wearable.js';
import team from '../pages/page6-team.js';

const PAGES = { home, pipeline, wearable, team };

const DEFAULT_PAGE = 'home';
const STAGGER_MS = 100;
const INITIAL_BUILD_WINDOW_MS = 1400;

export function createRouter({ stage, nav, swarm }) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let currentId = null;
  let navToken = 0;
  let pageCleanup = null;
  let observer = null;
  let navDocked = false;
  let mountedAt = 0;
  let settleTimer = null;
  const timers = new Set();

  function later(fn, ms) {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
    return id;
  }

  function clearTimers() {
    timers.forEach((id) => clearTimeout(id));
    timers.clear();
    clearTimeout(settleTimer);
  }

  function scheduleSettle() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => swarm.settle(), 1200);
  }

  function build(el) {
    if (!el || el.classList.contains('is-built')) return;
    const type = el.dataset.buildType || 'panel';
    const reveal = () => el.classList.add('is-built');

    if (reducedMotion || type === 'soft') {
      reveal();
      scheduleSettle();
      return;
    }

    const isScrollConstruction = performance.now() - mountedAt > INITIAL_BUILD_WINDOW_MS;
    try {
      if (type === 'text') {
        swarm.sweepText(el, {
          squad: Number(el.dataset.squad) || 4,
          duration: Number(el.dataset.sweep) || 800,
          onReveal: reveal,
        });
      } else {
        const scrollSquad = 12 + Math.floor(Math.random() * 9);
        swarm.constructElement(el, {
          squad: Number(el.dataset.squad) || (isScrollConstruction ? scrollSquad : 4),
          trace: isScrollConstruction ? 350 : 420,
          onReveal: reveal,
        });
      }
    } catch (error) {
      console.warn('Swarm build failed, revealing directly.', error);
      reveal();
    }
    later(reveal, 2600);
    scheduleSettle();
  }

  function rebuild(elements, stagger = STAGGER_MS) {
    elements.forEach((el, index) => {
      el.classList.remove('is-built');
      later(() => build(el), 80 + index * stagger);
    });
  }

  function observeBuildTargets() {
    const targets = [...stage.querySelectorAll('[data-build-target]')];
    if (!targets.length) return;

    if (!('IntersectionObserver' in window)) {
      targets.forEach((el, index) => later(() => build(el), index * STAGGER_MS));
      return;
    }

    observer = new IntersectionObserver(
      (entries) => {
        const entering = entries
          .filter((entry) => entry.isIntersecting)
          .map((entry) => entry.target)
          .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
        entering.forEach((el, index) => {
          observer.unobserve(el);
          later(() => build(el), index * STAGGER_MS);
        });
      },
      { threshold: 0.15 }
    );
    targets.forEach((el) => observer.observe(el));
  }

  function setNavVisible(visible) {
    if (visible && !navDocked) {
      navDocked = true;
      if (reducedMotion) nav.classList.add('is-docked');
      else swarm.pullNav(nav, () => nav.classList.add('is-docked'));
    } else if (!visible && navDocked) {
      navDocked = false;
      nav.classList.remove('is-docked');
    }
  }

  function markActiveLink(id) {
    nav.querySelectorAll('[data-nav-page]').forEach((button) => {
      const active = button.dataset.navPage === id;
      button.classList.toggle('is-active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
  }

  function teardown() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (pageCleanup) {
      try {
        pageCleanup();
      } catch (error) {
        console.warn('Page cleanup failed.', error);
      }
      pageCleanup = null;
    }
    clearTimers();
    swarm.releaseAll();
  }

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function idFromLocation() {
    const match = window.location.hash.match(/^#\/([a-z]+)/);
    return match && PAGES[match[1]] ? match[1] : DEFAULT_PAGE;
  }

  function writeLocation(id) {
    try {
      window.history.pushState(null, '', `#/${id}`);
    } catch (error) {
      /* history may be unavailable in sandboxed contexts; navigation still works */
    }
  }

  async function navigate(id, { first = false, silent = false } = {}) {
    if (!PAGES[id]) id = DEFAULT_PAGE;
    if (!first && id === currentId) return;

    const token = ++navToken;
    const page = PAGES[id];

    if (!first) {
      stage.classList.add('is-leaving');
      await wait(170);
      if (token !== navToken) return;
    }

    teardown();

    stage.innerHTML = page.render();
    window.scrollTo(0, 0);
    stage.classList.remove('is-leaving');
    stage.dataset.page = id;
    currentId = id;
    document.title =
      id === 'home'
        ? 'VaaniBridge — Bridging speech and understanding in real-time conversation'
        : `${page.title} — VaaniBridge`;
    markActiveLink(id);
    if (!first && !silent) writeLocation(id);

    setNavVisible(id !== 'home');

    mountedAt = performance.now();
    const ctx = { swarm, navigate, later, build, rebuild, isReducedMotion: reducedMotion };
    pageCleanup = page.mount(stage, ctx) || null;

    requestAnimationFrame(observeBuildTargets);
  }

  function start() {
    nav.querySelectorAll('[data-nav-page]').forEach((button) => {
      button.addEventListener('click', () => navigate(button.dataset.navPage));
    });
    nav.querySelector('[data-nav-home]').addEventListener('click', () => navigate('home'));
    window.addEventListener('popstate', () => navigate(idFromLocation(), { silent: true }));
    return navigate(idFromLocation(), { first: true });
  }

  return { start, navigate };
}
