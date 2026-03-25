// ─── Constants ───────────────────────────────────────────────────────────────
const SAVE_KEY = 'circleClicker_save';
const SPAWN_INTERVAL  = 2200;  // base ms between spawns
const MAX_ENEMIES_BASE = 5;    // base cap (upgradeable)
const COMBO_TIMEOUT   = 4000;  // ms without a kill → combo resets

// Combo tier thresholds → [minCombo, multiplier, cssClass, label]
const COMBO_TIERS = [
  [20, 5.0, 'tier4', 'x5.0'],
  [10, 3.0, 'tier3', 'x3.0'],
  [5,  2.0, 'tier2', 'x2.0'],
  [3,  1.5, 'tier1', 'x1.5'],
];

// ─── State ───────────────────────────────────────────────────────────────────
let state = loadState();
let enemies       = [];
let spawnTimer    = 0;
let autoClickTimer = 0;
let comboTimer    = 0;   // ms since last kill (combo reset countdown)
let combo         = 0;   // current combo count
let lastTime      = 0;
let animId        = null;

// ─── Upgrades definition ─────────────────────────────────────────────────────
const UPGRADES = [
  {
    id: 'clickDmg',
    name: 'クリックダメージ',
    desc: 'クリックのダメージが増加する',
    baseCost: 10,
    costMult: 1.6,
    effect: (lvl) => 1 + lvl,
  },
  {
    id: 'coinBonus',
    name: 'コインボーナス',
    desc: '撃破時のコイン獲得量が増加する',
    baseCost: 25,
    costMult: 1.8,
    effect: (lvl) => 1 + lvl,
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
    effect: (lvl) => Math.max(0.2, 1 - lvl * 0.1),
  },
  {
    id: 'slotExpand',
    name: 'スロット拡張',
    desc: '同時に出現できる敵の上限が増える (+2)',
    baseCost: 30,
    costMult: 1.7,
    effect: (lvl) => MAX_ENEMIES_BASE + lvl * 2,  // max enemies
  },
  {
    id: 'autoClick',
    name: 'オートクリック',
    desc: '一定間隔で最も体力の低い敵を自動攻撃する',
    baseCost: 80,
    costMult: 2.2,
    // returns interval in ms (0 = not purchased yet)
    effect: (lvl) => lvl === 0 ? 0 : Math.max(500, 3000 - (lvl - 1) * 300),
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

function maxEnemies() {
  return upgradeEffect('slotExpand');
}

// ─── Persistence ─────────────────────────────────────────────────────────────
function defaultState() {
  return { coins: 0, kills: 0, upgrades: {} };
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
const ctx    = canvas.getContext('2d');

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
  if (enemies.length >= maxEnemies()) return;

  const hpMult  = upgradeEffect('hpScale');
  const tier    = Math.floor(state.kills / 10);
  const radius  = 28 + Math.random() * 22;
  const maxHp   = Math.round((20 + tier * 8 + Math.random() * 10) * hpMult);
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
    spawnAnim: 0.0,
    hitFlash: 0,
  });
}

// ─── Combo helpers ────────────────────────────────────────────────────────────
function comboInfo() {
  for (const [min, mult, cls, label] of COMBO_TIERS) {
    if (combo >= min) return { mult, cls, label };
  }
  return { mult: 1, cls: '', label: '' };
}

function incrementCombo() {
  combo++;
  comboTimer = 0;
  updateComboUI();
}

function resetCombo() {
  combo = 0;
  comboTimer = 0;
  updateComboUI();
}

function updateComboUI() {
  const el = document.getElementById('combo-display');
  const countEl = document.getElementById('combo-count');
  const multEl  = document.getElementById('combo-mult');
  const { mult, cls, label } = comboInfo();

  if (combo < 3) {
    el.classList.add('hidden');
    return;
  }

  el.classList.remove('hidden', 'tier1', 'tier2', 'tier3', 'tier4', 'bump');
  if (cls) el.classList.add(cls);
  countEl.textContent = combo;
  multEl.textContent  = label ? `(${label})` : '';

  // trigger bump animation
  void el.offsetWidth; // reflow
  el.classList.add('bump');
}

// ─── Coin reward ──────────────────────────────────────────────────────────────
function enemyCoinReward(enemy) {
  const base = Math.max(1, Math.round(enemy.maxHp / 8));
  const upgMult   = upgradeEffect('coinBonus');
  const comboMult = comboInfo().mult;
  return { coins: Math.round(base * upgMult * comboMult), comboMult };
}

// ─── Kill an enemy (shared between click and auto-click) ──────────────────────
function killEnemy(index, popX, popY) {
  const en = enemies[index];
  const { coins, comboMult } = enemyCoinReward(en);
  state.coins += coins;
  state.kills++;
  incrementCombo();

  const label = comboMult > 1 ? `+${coins} 🪙 (${comboMult}x)` : `+${coins} 🪙`;
  showCoinPopup(popX, popY, label);
  enemies.splice(index, 1);
  updateUI();
  saveState();
}

// ─── Deal damage to an enemy ──────────────────────────────────────────────────
function dealDamage(index, dmg, popX, popY) {
  const en = enemies[index];
  en.hp -= dmg;
  en.hitFlash = 1.0;
  showDmgPopup(popX, popY, dmg);
  if (en.hp <= 0) {
    killEnemy(index, popX, popY + 52);
  }
}

// ─── Update ───────────────────────────────────────────────────────────────────
function update(dt) {
  // spawn
  spawnTimer += dt;
  const spawnInterval = upgradeEffect('spawnRate');
  if (spawnTimer >= spawnInterval) {
    spawnTimer = 0;
    spawnEnemy();
  }

  // auto-click
  const autoInterval = upgradeEffect('autoClick');
  if (autoInterval > 0 && enemies.length > 0) {
    autoClickTimer += dt;
    if (autoClickTimer >= autoInterval) {
      autoClickTimer = 0;
      performAutoClick();
    }
  }

  // combo timeout
  if (combo > 0) {
    comboTimer += dt;
    if (comboTimer >= COMBO_TIMEOUT) {
      resetCombo();
    }
  }

  // move enemies
  for (const e of enemies) {
    e.x += e.vx * dt * 0.06;
    e.y += e.vy * dt * 0.06;

    if (e.x - e.radius < 0)             { e.x = e.radius;             e.vx =  Math.abs(e.vx); }
    if (e.x + e.radius > canvas.width)  { e.x = canvas.width - e.radius;  e.vx = -Math.abs(e.vx); }
    if (e.y - e.radius < 0)             { e.y = e.radius;             e.vy =  Math.abs(e.vy); }
    if (e.y + e.radius > canvas.height) { e.y = canvas.height - e.radius; e.vy = -Math.abs(e.vy); }

    if (e.spawnAnim < 1) e.spawnAnim = Math.min(1, e.spawnAnim + dt * 0.004);
    if (e.hitFlash > 0)  e.hitFlash  = Math.max(0, e.hitFlash  - dt * 0.005);
  }

  // update slot counter every frame
  document.getElementById('enemy-count').textContent = enemies.length;
  document.getElementById('enemy-max').textContent   = maxEnemies();
}

function performAutoClick() {
  if (enemies.length === 0) return;

  // Target the enemy with the lowest remaining HP (closest to death)
  let bestIdx = 0;
  for (let i = 1; i < enemies.length; i++) {
    if (enemies[i].hp < enemies[bestIdx].hp) bestIdx = i;
  }

  const en  = enemies[bestIdx];
  const dmg = upgradeEffect('clickDmg');
  const cx  = en.x;
  const cy  = en.y + 52; // offset for header

  // Show ring effect at canvas coords → screen coords
  showAutoClickRing(cx, cy, en.radius);
  dealDamage(bestIdx, dmg, cx, cy - 52);
}

function showAutoClickRing(cx, cy, radius) {
  const rect = canvas.getBoundingClientRect();
  const el = document.createElement('div');
  el.className = 'auto-click-ring';
  const size = radius * 2;
  el.style.width  = size + 'px';
  el.style.height = size + 'px';
  el.style.left   = (rect.left + cx - radius) + 'px';
  el.style.top    = (rect.top  + cy - radius) + 'px';
  document.body.appendChild(el);
  el.addEventListener('animationend', () => el.remove());
}

// ─── Draw ─────────────────────────────────────────────────────────────────────
function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (const e of enemies) {
    ctx.save();
    ctx.translate(e.x, e.y);
    const scale = 0.3 + 0.7 * e.spawnAnim;
    ctx.scale(scale, scale);

    ctx.shadowColor = e.glow;
    ctx.shadowBlur  = 18 + e.hitFlash * 20;

    ctx.beginPath();
    ctx.arc(0, 0, e.radius, 0, Math.PI * 2);
    const grad = ctx.createRadialGradient(-e.radius * 0.3, -e.radius * 0.3, 0, 0, 0, e.radius);
    grad.addColorStop(0, e.hitFlash > 0.5 ? '#fff' : lighten(e.color, 40));
    grad.addColorStop(1, e.color);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.shadowBlur = 0;
    const barW = e.radius * 1.8;
    const barH = 6;
    const barX = -barW / 2;
    const barY = e.radius + 8;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 3);
    ctx.fill();

    const hpRatio = e.hp / e.maxHp;
    const hpColor = hpRatio > 0.5 ? '#2ecc71' : hpRatio > 0.25 ? '#f39c12' : '#e74c3c';
    ctx.fillStyle = hpColor;
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW * hpRatio, barH, 3);
    ctx.fill();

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

  for (let i = enemies.length - 1; i >= 0; i--) {
    const en   = enemies[i];
    const dist = Math.hypot(mx - en.x, my - en.y);
    if (dist <= en.radius) {
      const dmg = upgradeEffect('clickDmg');
      dealDamage(i, dmg, e.clientX, e.clientY);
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

function showCoinPopup(cx, cy, label) {
  const el = document.createElement('div');
  el.className = 'coin-popup';
  el.textContent = label;
  el.style.left = (cx - 40) + 'px';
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

function openShop() { renderShop(); shopModal.classList.remove('hidden'); }
function closeShop() { shopModal.classList.add('hidden'); }

function renderShop() {
  shopItems.innerHTML = '';
  for (const upg of UPGRADES) {
    const lvl    = state.upgrades[upg.id] || 0;
    const cost   = upgradeCost(upg);
    const canBuy = state.coins >= cost;

    // Extra info line per upgrade
    let extra = '';
    if (upg.id === 'autoClick') {
      const interval = upg.effect(lvl);
      extra = lvl === 0 ? '未取得' : `${(interval / 1000).toFixed(1)}秒ごと`;
    } else if (upg.id === 'slotExpand') {
      extra = `上限 ${upg.effect(lvl)} → ${upg.effect(lvl + 1)}`;
    }

    const div = document.createElement('div');
    div.className = 'shop-item';
    div.innerHTML = `
      <div class="shop-item-info">
        <div class="shop-item-name">${upg.name}</div>
        <div class="shop-item-desc">${upg.desc}</div>
        <div class="shop-item-level">Lv ${lvl}${extra ? ' · ' + extra : ''}</div>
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
spawnEnemy();
animId = requestAnimationFrame((ts) => { lastTime = ts; loop(ts); });
