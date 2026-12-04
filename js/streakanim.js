// Full-screen daily streak celebration animation (brick slam, dust puffs, flame flare, confetti & level-up flag).
import { GAME } from './config.js';

export function playStreakAnimation({ from = 0, to = 1 } = {}) {
  return new Promise((resolve) => {
    const target = Math.max(1, Number(to) || 1);
    const prev = Math.max(0, Number(from) ?? target - 1);
    const filled = ((target - 1) % 7) + 1;
    const week = Math.floor((target - 1) / 7) + 1;
    const isMilestone = target % 7 === 0;
    const subText = isMilestone
      ? 'Badge unlocked'
      : target === 1
        ? 'Streak started!'
        : `${7 - filled} more day${7 - filled === 1 ? '' : 's'} to Level Up`;

    const brickHTML = (cls) => `
      <div class="sa-brick ${cls}">
        <span class="sa-dots"><i></i><i></i><i></i></span>
      </div>`;

    const slotsHTML = Array.from({ length: 7 }, (_, i) => {
      if (i < filled - 1) return brickHTML('on');
      if (i === filled - 1) return brickHTML('target');
      return '<div class="sa-brick empty"></div>';
    }).join('');

    const el = document.createElement('div');
    el.className = 'streak-anim';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', `${target} day streak`);
    el.innerHTML = `
      <canvas class="sa-fx"></canvas>
      <div class="sa-inner">
        <div class="sa-head">
          <div class="sa-brand">${GAME.name}</div>
          <div class="sa-tag">${GAME.tagline.toUpperCase()}</div>
        </div>
        <div class="sa-flame-wrap">
          <div class="sa-glow"></div>
          <svg class="sa-flame" viewBox="0 0 120 156" width="118" height="154" aria-hidden="true">
            <path d="M60 6C60 6 106 54 106 100C106 128 86 148 60 148C34 148 14 128 14 100C14 54 60 6 60 6Z" fill="#ff5a16"/>
            <path d="M60 38C60 38 92 72 92 104C92 125 78 140 60 140C42 140 28 125 28 104C28 72 60 38 60 38Z" fill="#ff9624"/>
            <path d="M60 76C60 76 78 96 78 114C78 126 70 134 60 134C50 134 42 126 42 114C42 96 60 76 60 76Z" fill="#ffe174"/>
          </svg>
        </div>
        <div class="sa-num-box">
          <span class="sa-num sa-num-old">${prev}</span>
          <span class="sa-num sa-num-new">${target}</span>
        </div>
        <div class="sa-label">DAY STREAK</div>
        <div class="sa-sub">${subText}</div>
        <div class="sa-wall">
          ${week > 1 ? `<div class="sa-week">WEEK ${week}</div>` : ''}
          ${isMilestone ? `
            <div class="sa-flag">
              <div class="sa-pennant"><span>LEVEL UP</span></div>
              <div class="sa-pole"></div>
            </div>` : ''}
          <div class="sa-bricks">${slotsHTML}</div>
          <div class="sa-shelf"></div>
        </div>
        <div class="sa-footer">
          <b>Come back tomorrow</b>
          <span>Keep your streak alive</span>
        </div>
      </div>`;

    document.body.appendChild(el);

    const canvas = el.querySelector('.sa-fx');
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = Math.floor(innerWidth * dpr);
      canvas.height = Math.floor(innerHeight * dpr);
    };
    resize();

    const particles = [];
    let rafId = 0;
    let closed = false;
    const timers = [];
    const after = (ms, fn) => { const id = setTimeout(fn, ms); timers.push(id); return id; };

    function spawnDust(targetEl) {
      if (!targetEl) return;
      const r = targetEl.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.bottom - 4;
      for (let i = 0; i < 20; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        particles.push({
          kind: 'dust',
          x: cx + (Math.random() - 0.5) * r.width * 0.7,
          y: cy + (Math.random() - 0.5) * 6,
          vx: side * (0.9 + Math.random() * 2.8),
          vy: -(0.5 + Math.random() * 1.9),
          radius: 4 + Math.random() * 7,
          life: 1,
          decay: 0.02 + Math.random() * 0.015,
        });
      }
    }

    function spawnConfetti(count) {
      const palette = ['#ff3b3b', '#ffc21a', '#2fd67a', '#2f8bff', '#ff7a2f', '#ffffff'];
      const w = innerWidth;
      for (let i = 0; i < count; i++) {
        particles.push({
          kind: 'confetti',
          x: Math.random() * w,
          y: -15 - Math.random() * 160,
          vx: (Math.random() - 0.5) * 2.8,
          vy: 2.6 + Math.random() * 3.8,
          w: 7 + Math.random() * 6,
          h: 10 + Math.random() * 7,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.16,
          color: palette[i % palette.length],
          life: 1,
          decay: 0.0055 + Math.random() * 0.003,
        });
      }
    }

    function tick() {
      if (closed) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.life -= p.decay;
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        ctx.save();
        if (p.kind === 'dust') {
          p.vx *= 0.94;
          p.vy *= 0.94;
          p.radius += 0.25;
          ctx.globalAlpha = Math.max(0, p.life * 0.52);
          ctx.fillStyle = '#9aa0b4';
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.fill();
        } else {
          p.vy = Math.min(p.vy + 0.04, 5.8);
          p.rot += p.vrot;
          ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.4));
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.scale(Math.cos(p.rot * 1.5), 1);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        }
        ctx.restore();
      }
      rafId = requestAnimationFrame(tick);
    }
    rafId = requestAnimationFrame(tick);

    const flameWrap = el.querySelector('.sa-flame-wrap');
    const numBox = el.querySelector('.sa-num-box');
    const label = el.querySelector('.sa-label');
    const sub = el.querySelector('.sa-sub');
    const targetBrick = el.querySelector('.sa-brick.target');
    const flagEl = el.querySelector('.sa-flag');
    const footerEl = el.querySelector('.sa-footer');

    // Timeline matching the reference video
    after(620, () => {
      targetBrick?.classList.add('slam');
    });
    after(880, () => {
      spawnDust(targetBrick);
      flameWrap?.classList.add('flare');
      numBox?.classList.add('flipped');
    });
    after(1980, () => {
      flagEl?.classList.add('up');
    });
    after(2120, () => {
      label?.classList.add('gold');
      label.textContent = 'STREAK!';
      spawnConfetti(isMilestone ? 95 : 42);
    });
    after(2680, () => {
      sub?.classList.add('show');
    });
    after(3500, () => {
      footerEl?.classList.add('show');
    });
    after(5350, finish);

    let canDismiss = false;
    after(400, () => { canDismiss = true; });

    function finish() {
      if (closed) return;
      closed = true;
      timers.forEach(clearTimeout);
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      el.classList.add('out');
      setTimeout(() => {
        el.remove();
        resolve();
      }, 450);
    }

    el.addEventListener('click', () => { if (canDismiss) finish(); });
    window.addEventListener('resize', resize);
  });
}
