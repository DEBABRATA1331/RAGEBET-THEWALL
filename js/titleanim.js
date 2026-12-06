// Full-screen Title Unlock animation (2s, frame zooms around avatar, name stamps on, tap to skip)
// and one-time Season Recap modal.
import { icon } from './icons.js';
import { makeSeasonRecapCard, shareCanvas } from './sharecard.js';
import { GAME } from './config.js';

export function playTitleUnlockAnimation({ title, user }) {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'title-unlock';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', `Title unlocked: ${title.name}`);

    const avHTML = user?.photo
      ? `<img class="tu-av" src="${user.photo}" referrerpolicy="no-referrer" alt="">`
      : `<span class="tu-av tu-init">${(user?.name || 'P')[0].toUpperCase()}</span>`;

    el.innerHTML = `
      <div class="tu-inner">
        <div class="tu-eyebrow">TITLE UNLOCKED</div>
        <div class="tu-frame-wrap frame-${title.frame || 'grey'}">
          <div class="tu-ring"></div>
          ${avHTML}
        </div>
        <div class="tu-stamp">
          <span class="tu-ico">${icon(title.icon || 'award', 22)}</span>
          <span class="tu-name">${title.name}</span>
        </div>
        <p class="tu-desc">${title.description || ''}</p>
        <small class="tu-tap">Tap anywhere to continue</small>
      </div>`;

    document.body.appendChild(el);
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      el.classList.add('out');
      setTimeout(() => { el.remove(); resolve(); }, 280);
    };
    const timer = setTimeout(close, 2100);
    el.addEventListener('click', close);
  });
}

export function showSeasonRecapModal({ recap, user, theme = 'dark', onShareToast, onAcknowledge }) {
  if (!recap) return null;
  const m = document.createElement('div');
  m.className = 'modal result';
  const titlesList = (recap.titlesEarned || []).length ? recap.titlesEarned.join(', ') : 'None yet';
  m.innerHTML = `<div class="sheet">
    <h2>Season ${recap.seasonNumber}: ${recap.seasonName}</h2>
    <p class="muted">Season Recap</p>
    <div class="recap-grid">
      <div><b>${recap.peakRating}</b><small>Peak rating</small></div>
      <div><b>${recap.finalRank ? '#' + recap.finalRank : '-'}</b><small>Final rank</small></div>
      <div><b>${recap.bestIQ || '-'}</b><small>Best IQ</small></div>
      <div><b>${recap.ratingAfterReset}</b><small>New season start</small></div>
    </div>
    <p class="small muted">Titles kept: <b>${titlesList}</b></p>
    <div class="card-preview"></div>
    <div class="row">
      <button type="button" class="btn" data-x="share">${icon('share', 16)} Share recap</button>
      <button type="button" class="btn ghost" data-x="close">Continue</button>
    </div>
    <div class="brand-links compact">
      <a class="brand-link" href="${GAME.shareUrl}" target="_blank" rel="noopener noreferrer">${icon('globe', 14)} <span>${GAME.displayUrl || 'www.ragebeat.space'}</span></a>
      <a class="brand-link ig" href="${GAME.instagramUrl}" target="_blank" rel="noopener noreferrer">${icon('instagram', 14)} <span>${GAME.instagramHandle || '@ragebeat.space'}</span></a>
    </div>
  </div>`;

  const cv = makeSeasonRecapCard({ recap, user, theme });
  m.querySelector('.card-preview').appendChild(cv);

  m.addEventListener('click', async (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x;
    if (x === 'share') {
      const r = await shareCanvas(cv, `My Season ${recap.seasonNumber} (${recap.seasonName}) recap in RAGE! ${GAME.displayUrl || GAME.shareUrl} · ${GAME.instagramHandle || '@ragebeat.space'}`);
      if (r === 'downloaded') onShareToast?.('Recap card saved');
    } else if (x === 'close' || e.target === m) {
      onAcknowledge?.();
      m.remove();
    }
  });

  document.body.appendChild(m);
  return m;
}
