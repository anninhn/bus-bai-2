/**
 * main.js — Bài 2 entry point.
 *
 * Wires: scroll-hint fade, topbar chapter dots, and lazy-loads each
 * chapter module when its section scrolls into view (MapLibre/WebGL
 * contexts are too heavy to init eagerly — see WebGL-context memory
 * feedback from Bài 1).
 *
 * NO i18n — toàn bộ text tiếng Việt inline trong HTML/JS.
 */
import './styles/article.css';

// ── Scroll hint fade on first scroll ────────────────────────
const scrollHint = document.getElementById('scroll-hint');
const hideScrollHint = () => {
    if (window.scrollY > 100) {
        scrollHint?.classList.add('is-hidden');
        window.removeEventListener('scroll', hideScrollHint);
    }
};
window.addEventListener('scroll', hideScrollHint, { passive: true });

// ── Topbar chapter dots ─────────────────────────────────────
// Build one dot per chapter (1,2,3); click → scroll to its section.
const dotsContainer = document.getElementById('chapter-dots');
const CHAPTERS = [1, 2, 3];
const chapterSections = {};
CHAPTERS.forEach(n => {
    const sec = document.querySelector(`section[data-chapter="${n}"]`);
    if (sec) chapterSections[n] = sec;
});

CHAPTERS.forEach(n => {
    if (!chapterSections[n] || !dotsContainer) return;
    const btn = document.createElement('button');
    btn.className = 'chapter-dot';
    btn.dataset.chapter = n;
    btn.setAttribute('aria-label', `Chương ${n}`);
    btn.addEventListener('click', () => {
        chapterSections[n].scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    dotsContainer.appendChild(btn);
});

// Active dot tracking — mark the chapter currently in view.
const dots = dotsContainer ? Array.from(dotsContainer.querySelectorAll('.chapter-dot')) : [];
const dotObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
        if (entry.isIntersecting) {
            const n = entry.target.dataset.chapter;
            dots.forEach(d => d.classList.toggle('is-active', d.dataset.chapter === n));
        }
    });
}, { rootMargin: '-45% 0px -50% 0px', threshold: 0 });
Object.values(chapterSections).forEach(sec => dotObserver.observe(sec));

// ── Lazy-load chapter modules on viewport entry ─────────────
// Each chapter inits exactly once, only when scrolled to.
const loaded = new Set();
function loadOnce(chapter, loader) {
    if (loaded.has(chapter)) return;
    loaded.add(chapter);
    loader().catch(e => console.error(`[ch${chapter}] init failed`, e));
}

const lazyTargets = [
    { selector: '#ch1', loader: () => import('./chapters/ch1-dual-map.js').then(m => m.initCh1()) },
    { selector: '#ch2', loader: () => import('./chapters/ch2-ttr-line.js').then(m => m.initCh2()) },
    { selector: '#ch3', loader: () => import('./chapters/ch3-station-dot.js').then(m => m.initCh3()) },
];

const lazyObserver = new IntersectionObserver((entries, obs) => {
    entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const target = lazyTargets.find(t => entry.target.matches(t.selector));
        if (target) {
            loadOnce(target.selector, target.loader);
            obs.unobserve(entry.target);
        }
    });
}, { rootMargin: '200px 0px', threshold: 0 });

lazyTargets.forEach(t => {
    const el = document.querySelector(t.selector);
    if (el) lazyObserver.observe(el);
});
