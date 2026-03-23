// ─── Constants ───────────────────────────────────────────────────────────────
const SAVE_KEY = 'circleClicker_save';
const SPAWN_INTERVAL = 2200;   // ms between spawns
const MAX_ENEMIES = 12;

// ─── State ───────────────────────────────────────────────────────────────────
let state = loadState();
let enemies = [];
let spawnTimer = 0;
let lastTime = 0;
let animId = null;

// ─── Upgrades definition ─────────────────────────────────────────────────────
const UPGRADES = [
  {
    id: 'clickDmg',
    name: 'クリックダメージ',
    desc: 'クリックのダメージが増加する',
    baseCost: 10,
    costMult: 1.6,
    effect: (lvl) => 1 + lvl,          // total damage per click
  },
  {
    id: 'coinBonus',
    name: 'コインボーナス',
    desc: '撃破時のコイン獲得量が増加する',
    baseCost: 25,
    costMult: 1.8,
    effect: (lvl) => 1 + lvl,          // coin multiplier
  },
  {
    id: 'spawnRate',
    name: 'スポーン加速',
    desc: '敵のスポーン間隔が短くなる',
    baseCost: 50,
    costMult: 2.0,
    effect: (lvl) => Math.max(600, SPAWN_INTERVAL - lvl * 200),
  },
  {
    id: 'hpScale',
    name: '体力弱体',
    desc: '敵の最大体力が減少する',
    baseCost: 40,
    costMult: 1.9,
    effect: (lvl) => Math.max(0.2, 1 - lvl * 0.1), // hp multiplier
  },
];

function upgradeCost(upg) {
  const lvl = state.upgrades[upg.id] || 0;
  return Math.floor(upg.baseCost * Math.pow(upg.costMult, lvl));
}

function upgradeEffect(id) {
  const upg = UPGRADES.find(u => u.id === id);
  const lvl = state.upgrades[id] || 0;
  return upg.effect(lvl);
}

// ─── Persistence ─────────────────────────────────────────────────────────────
function defaultState() {
  return {
    coins: 0,
    kills: 0,
    upgrades: {},
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultState();
    return Object.assign(defaultState(), JSON.parse(raw));
  } catch {
    return defaultState();
  }
}

function saveState() {
  localStorage.setItem(SAVE_KEY, JSON.stringify(state));
}

// ─── Canvas setup ─────────────────────────────────────────────────────────────
const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

function resizeCanvas() {
  canvas.width  = window.innerWidth;
  canvas.height = window.innerHeight - 52;
}
resizeCanvas();
window.addEventListener('resize', resizeCanvas);

// ─── Enemy ────────────────────────────────────────────────────────────────────
const ENEMY_COLORS = [
  ['#ff6b6b', '#c0392b'],
  ['#48dbfb', '#0abde3'],
  ['#1dd1a1', '#10ac84'],
  ['#feca57', '#ff9f43'],
  ['#a29bfe', '#6c5ce7'],
  ['#fd79a8', '#e84393'],
];

function spawnEnemy() {
  if (enemies.length >= MAX_ENEMIES) return;

  const hpMult = upgradeEffect('hpScale');
  const tier   = Math.floor(state.kills / 10);  // harder over time
  const radius = 28 + Math.random() * 22;
  const maxHp  = Math.round((20 + tier * 8 + Math.random() * 10) * hpMult);

  const colorPair = ENEMY_COLORS[Math.floor(Math.random() * ENEMY_COLORS.length)];

  const margin = radius + 8;
  const x = margin + Math.random() * (canvas.width  - margin * 2);
  const y = margin + Math.random() * (canvas.height - margin * 2);

  enemies.push({
    x, y, radius,
    hp: maxHp, maxHp,
    color: colorPair[0],
    glow: colorPair[1],
    vx: (Math.random() - 0.5) * 0.8,
    vy: (Math.random() - 0.5) * 0.8,
    spawnAnim: 1.0,   // scale animation 0→1
    hitFlash: 0,
  });
}

function enemyCoinReward(enemy) {
  const base = Math.max(1, Math.round(enemy.maxHp / 8));
  const mult = upgradeEffect('coinBonus');
  return Math.round(base * mult);
}

// ─── Update ───────────────────────────────────────────────────────────────────
function update(dt) {
  spawnTimer += dt;
  const interval = upgradeEffect('spawnRate');
  if (spawnTimer >= interval) {
    spawnTimer = 0;
    spawnEnemy();
  }

  for (const e of enemies) {
    e.x += e.vx * dt * 0.06;
    e.y += e.vy * dt * 0.06;

    // bounce off walls
    if (e.x - e.radius < 0)            { e.x = e.radius;            e.vx = Math.abs(e.vx); }
    if (e.x + e.radius > canvas.width)  { e.x = canvas.width - e.radius;  e.vx = -Math.abs(e.vx); }
    if (e.y - e.radius < 0)            { e.y = e.radius;            e.vy = Math.abs(e.vy); }
    if (e.y + e.radius > canvas.height) { e.y = canvas.height - e.radius; e.vy = -Math.abs(e.vy); }

    if (e.spawnAnim < 1) e.spawnAnim = Math.min(1, e.spawnAnim + dt * 0.004);
    if (e.hitFlash > 0)  e.hitFlash  = Math.max(0, e.hitFlash - dt * 0.005);
  }
}

// ─── Draw ─────────────────────────────────────────────────────────────────────
function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (const e of enemies) {
    ctx.save();
    ctx.translate(e.x, e.y);
    const scale = 0.3 + 0.7 * e.spawnAnim;
    ctx.scale(scale, scale);

    // glow
    const glowAlpha = 0.3 + e.hitFlash * 0.4;
    ctx.shadowColor = e.glow;
    ctx.shadowBlur  = 18 + e.hitFlash * 20;

    // circle body
    ctx.beginPath();
    ctx.arc(0, 0, e.radius, 0, Math.PI * 2);
    const grad = ctx.createRadialGradient(-e.radius * 0.3, -e.radius * 0.3, 0, 0, 0, e.radius);
    grad.addColorStop(0, e.hitFlash > 0.5 ? '#fff' : lighten(e.color, 40));
    grad.addColorStop(1, e.color);
    ctx.fillStyle = grad;
    ctx.fill();

    // HP bar background
    ctx.shadowBlur = 0;
    const barW = e.radius * 1.8;
    const barH = 6;
    const barX = -barW / 2;
    const barY = e.radius + 8;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 3);
    ctx.fill();

    // HP bar fill
    const hpRatio = e.hp / e.maxHp;
    const hpColor = hpRatio > 0.5 ? '#2ecc71' : hpRatio > 0.25 ? '#f39c12' : '#e74c3c';
    ctx.fillStyle = hpColor;
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW * hpRatio, barH, 3);
    ctx.fill();

    // HP text
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${Math.round(e.radius * 0.45)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(e.hp, 0, 0);

    ctx.restore();
  }
}

function lighten(hex, amount) {
  const num = parseInt(hex.slice(1), 16);
  const r = Math.min(255, (num >> 16) + amount);
  const g = Math.min(255, ((num >> 8) & 0xff) + amount);
  const b = Math.min(255, (num & 0xff) + amount);
  return `rgb(${r},${g},${b})`;
}

// ─── Game loop ────────────────────────────────────────────────────────────────
function loop(ts) {
  const dt = Math.min(ts - lastTime, 100);
  lastTime = ts;
  update(dt);
  draw();
  animId = requestAnimationFrame(loop);
}

// ─── Click handling ───────────────────────────────────────────────────────────
canvas.addEventListener('click', (e) => {
  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;

  // find topmost hit enemy (last in array = drawn last = on top)
  for (let i = enemies.length - 1; i >= 0; i--) {
    const en = enemies[i];
    const dist = Math.hypot(mx - en.x, my - en.y);
    if (dist <= en.radius) {
      const dmg = upgradeEffect('clickDmg');
      en.hp -= dmg;
      en.hitFlash = 1.0;

      showDmgPopup(e.clientX, e.clientY, dmg);

      if (en.hp <= 0) {
        const reward = enemyCoinReward(en);
        state.coins += reward;
        state.kills++;
        showCoinPopup(en.x, en.y + 52, reward);
        enemies.splice(i, 1);
        updateUI();
        saveState();
      }
      break;
    }
  }
});

function showDmgPopup(cx, cy, dmg) {
  const el = document.createElement('div');
  el.className = 'dmg-popup';
  el.textContent = `-${dmg}`;
  el.style.left = (cx - 15 + (Math.random() - 0.5) * 20) + 'px';
  el.style.top  = (cy - 10) + 'px';
  document.body.appendChild(el);
  el.addEventListener('animationend', () => el.remove());
}

function showCoinPopup(cx, cy, amount) {
  const el = document.createElement('div');
  el.className = 'coin-popup';
  el.textContent = `+${amount} 🪙`;
  el.style.left = (cx - 30) + 'px';
  el.style.top  = (cy) + 'px';
  document.body.appendChild(el);
  el.addEventListener('animationend', () => el.remove());
}

// ─── UI ───────────────────────────────────────────────────────────────────────
function updateUI() {
  document.getElementById('coins').textContent = state.coins.toLocaleString();
  document.getElementById('kills').textContent = state.kills.toLocaleString();
}

// ─── Shop ─────────────────────────────────────────────────────────────────────
const shopModal = document.getElementById('shop-modal');
const shopItems = document.getElementById('shop-items');

document.getElementById('shop-btn').addEventListener('click', openShop);
document.getElementById('shop-close').addEventListener('click', closeShop);
shopModal.addEventListener('click', (e) => { if (e.target === shopModal) closeShop(); });

function openShop() {
  renderShop();
  shopModal.classList.remove('hidden');
}
function closeShop() {
  shopModal.classList.add('hidden');
}

function renderShop() {
  shopItems.innerHTML = '';
  for (const upg of UPGRADES) {
    const lvl  = state.upgrades[upg.id] || 0;
    const cost = upgradeCost(upg);
    const canBuy = state.coins >= cost;

    const div = document.createElement('div');
    div.className = 'shop-item';
    div.innerHTML = `
      <div class="shop-item-info">
        <div class="shop-item-name">${upg.name}</div>
        <div class="shop-item-desc">${upg.desc}</div>
        <div class="shop-item-level">Lv ${lvl}</div>
      </div>
      <button class="buy-btn" ${canBuy ? '' : 'disabled'} data-id="${upg.id}">
        🪙 ${cost}
      </button>
    `;
    shopItems.appendChild(div);
  }

  shopItems.querySelectorAll('.buy-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const id   = btn.dataset.id;
      const upg  = UPGRADES.find(u => u.id === id);
      const cost = upgradeCost(upg);
      if (state.coins < cost) return;
      state.coins -= cost;
      state.upgrades[id] = (state.upgrades[id] || 0) + 1;
      saveState();
      updateUI();
      renderShop();
    });
  });
}

// ─── Init ─────────────────────────────────────────────────────────────────────
updateUI();
spawnEnemy();   // spawn one immediately
animId = requestAnimationFrame((ts) => { lastTime = ts; loop(ts); });
