// Tuning numbers live here so the game is easy to adjust.
const CONFIG = {
  width: 900, // Camera width in pixels.
  height: 520, // Camera height in pixels.
  playerSpeed: 245, // Horizontal player speed.
  jumpVelocity: -490, // Upward jump strength.
  gravity: 1050, // Downward pull.
  levelPlatforms: 24, // Number of generated platforms in one run.
  platformGapMin: 36, // Smallest lava gap between platform edges.
  platformGapMax: 64, // Largest lava gap between platform edges.
  levelTimeSeconds: 130, // Maximum time for the longer challenge.
  coinValue: 1, // Coins earned per coin pickup.
  crateValue: 3, // Coins earned per color crate.
  maxInputLength: 5000, // Safety limit for student writing.
  requiredWorksheets: 2, // Different questions required before the obby unlocks.
};

const $ = (id) => document.getElementById(id);
const screens = { start: $('start-screen'), thinking: $('thinking'), activity: $('activity-screen'), game: $('game-screen'), end: $('end-screen') };
const COLOR_CATALOG = [
  { color: '#ffffff', name: 'Cloud White', rarity: 'Common', weight: 20 },
  { color: '#91e6c7', name: 'Mint', rarity: 'Common', weight: 20 },
  { color: '#f6cf68', name: 'Sunbeam', rarity: 'Common', weight: 20 },
  { color: '#9bb7ff', name: 'Sky Blue', rarity: 'Common', weight: 20 },
  { color: '#ff9eaa', name: 'Rose', rarity: 'Rare', weight: 5 },
  { color: '#d7a7ff', name: 'Lavender', rarity: 'Rare', weight: 5 },
  { color: '#ffb86b', name: 'Amber', rarity: 'Rare', weight: 5 },
  { color: '#63d7e8', name: 'Cyan Spark', rarity: 'Legendary', weight: 1 },
  { color: '#b8e986', name: 'Neon Lime', rarity: 'Legendary', weight: 1 },
  { color: '#fff4b0', name: 'Starlight', rarity: 'Special', weight: 0.2 },
];
const COLORS = COLOR_CATALOG.map((item) => item.color);
const SHOP_COLORS = COLOR_CATALOG.filter((item) => item.color !== '#ffffff');
const DECORATIONS = ['clouds', 'lanterns', 'neon-ridges'];
const PLAYER_STATE_KEY = 'studyassistant-player-state-v1';
let game;
let currentAnswer = '';
let completedWorksheets = 0;
let worksheetRound = 0;
let selectedGrade = 6;
const GRADE_EXAMPLES = {
  1: 'Example: What is 3 + 4?', 2: 'Example: What is 12 - 5?', 3: 'Example: What is 6 × 4?',
  4: 'Example: What is 3/4 + 1/4?', 5: 'Example: What is 25% of 40?', 6: 'Example: Solve 3x + 2 = 14.',
  7: 'Example: What is the slope between (1, 2) and (3, 6)?', 8: 'Example: Solve x² - 5x + 6 = 0.',
  9: 'Example: How does an author develop a theme?', 10: 'Example: What caused a major historical turning point?',
  11: 'Example: How does cellular respiration transfer energy?', 12: 'Example: How would you evaluate this argument with evidence?'
};
let colorInventory = {};
let unlockedColors = new Set();
let selectedColor = '#ffffff';
let runNumber = 0;
let aiRequestInFlight = false;
let lastAIAction = 'worksheet';
let unlockedDecorations = new Set();

function loadPlayerState() { try { const saved = JSON.parse(localStorage.getItem(PLAYER_STATE_KEY) || '{}'); colorInventory = saved.inventory || {}; selectedColor = saved.selectedColor || '#ffffff'; } catch { colorInventory = {}; selectedColor = '#ffffff'; } colorInventory['#ffffff'] = Math.max(1, Number(colorInventory['#ffffff'] || 0)); unlockedColors = new Set(Object.keys(colorInventory).filter((color) => colorInventory[color] > 0)); if (!unlockedColors.has(selectedColor)) selectedColor = '#ffffff'; }
function savePlayerState() { try { localStorage.setItem(PLAYER_STATE_KEY, JSON.stringify({ inventory: colorInventory, selectedColor })); } catch { /* Private browsing can disable localStorage. */ } }
function colorInfo(color) { return COLOR_CATALOG.find((item) => item.color === color) || COLOR_CATALOG[0]; }
function grantColor(color) { colorInventory[color] = Number(colorInventory[color] || 0) + 1; unlockedColors.add(color); savePlayerState(); }
function rollColor(randomValue = Math.random()) { const total = COLOR_CATALOG.reduce((sum, item) => sum + item.weight, 0); let cursor = randomValue * total; for (const item of COLOR_CATALOG) { cursor -= item.weight; if (cursor <= 0) return item; } return COLOR_CATALOG[0]; }
loadPlayerState();

function showScreen(name) { Object.entries(screens).forEach(([key, node]) => node.classList.toggle('hidden', key !== name)); }
function escapeAssistantHTML(text) { return String(text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;'); }
function normalizeMath(text) {
  return String(text || '')
    .replace(/\\\\(?=[()[\]])/g, '\\')
    .replace(/\\\[/g, '').replace(/\\\]/g, '').replace(/\\\(/g, '').replace(/\\\)/g, '')
    .replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '($1) ÷ ($2)')
    .replace(/\\sqrt\s*\{([^{}]+)\}/g, '√($1)')
    .replace(/\\(?:times|cdot)/g, '×').replace(/\\div/g, '÷')
    .replace(/\\(?:leq|le)/g, '≤').replace(/\\(?:geq|ge)/g, '≥').replace(/\\neq/g, '≠')
    .replace(/\\text\s*\{([^{}]+)\}/g, '$1').replace(/\\boxed\s*\{([^{}]+)\}/g, '$1');
}
function renderAssistantHTML(text) {
  let value = normalizeMath(text).replace(/\\([*_#`])/g, '$1');
  value = escapeAssistantHTML(value);
  value = value.replace(/^###\s+(.+)$/gm, '<h4>$1</h4>').replace(/^##\s+(.+)$/gm, '<h3>$1</h3>');
  value = value.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  return value.replace(/\r?\n/g, '<br>');
}
function renderMath() { const nodes = [...document.querySelectorAll('.math-output')]; if (window.MathJax?.typesetPromise) { window.MathJax.typesetClear?.(nodes); window.MathJax.typesetPromise(nodes).catch(() => {}); } else if (!renderMath.tries || renderMath.tries < 12) { renderMath.tries = (renderMath.tries || 0) + 1; setTimeout(renderMath, 250); } }
function setActionButtonsDisabled(disabled) { document.querySelectorAll('.action-button').forEach((button) => { button.disabled = disabled; }); }
function friendlyError(error) { const message = error?.name === 'AbortError' ? 'The request took too long.' : 'StudyAssistant could not answer.'; $('ai-error').textContent = `${message} Please try again.`; showScreen('start'); }
function applySelectedColor() { [['avatar-button', 'avatar-face'], ['start-avatar-button', 'start-avatar-face']].forEach(([buttonId, faceId]) => { if ($(buttonId)) $(buttonId).style.background = selectedColor; if ($(faceId)) $(faceId).style.background = selectedColor === '#ffffff' ? '#10152c' : '#fff'; }); game?.scene?.getScene('StudyScene')?.setPlayerColor(selectedColor); }
function updateColorPicker() {
  const inventoryText = `Owned colors: ${COLOR_CATALOG.filter((item) => colorInventory[item.color]).map((item) => `${item.name} ×${colorInventory[item.color]}`).join(' · ')}`;
  ['color-picker', 'start-color-picker'].forEach((pickerId) => { const picker = $(pickerId); if (!picker) return; picker.innerHTML = ''; COLOR_CATALOG.forEach((item) => { const owned = Number(colorInventory[item.color] || 0); const button = document.createElement('button'); button.style.background = item.color; button.textContent = owned ? owned : ''; button.title = `${item.name} · ${item.rarity} · ${item.weight}% drop factor · owned ${owned}`; button.className = owned ? 'owned' : 'locked'; button.disabled = !owned; button.addEventListener('click', () => { selectedColor = item.color; savePlayerState(); applySelectedColor(); picker.classList.add('hidden'); }); picker.appendChild(button); }); });
  if ($('color-inventory')) $('color-inventory').textContent = inventoryText; if ($('start-color-inventory')) $('start-color-inventory').textContent = inventoryText;
}
function currentScene() { return game?.scene?.getScene('StudyScene'); }
function updateShop() {
  const scene = currentScene(); const coins = scene?.coins || 0; const colorButton = $('buy-color-pack'); const decorButton = $('buy-decor-pack');
  const colorsLeft = SHOP_COLORS.some((color) => !unlockedColors.has(color)); const decorLeft = unlockedDecorations.size < DECORATIONS.length;
  colorButton.disabled = !scene || coins < 5 || !colorsLeft; decorButton.disabled = !scene || coins < 7 || !decorLeft;
  if (!scene) $('shop-message').textContent = 'Start a run to spend coins.';
}
function spendCoins(cost) { const scene = currentScene(); if (!scene || scene.coins < cost) return false; scene.coins -= cost; $('score').textContent = scene.coins; updateShop(); return true; }
function buyColorPack() { if (!spendCoins(5)) { $('shop-message').textContent = 'Collect 5 coins first.'; return; } const item = rollColor(); grantColor(item.color); selectedColor = item.color; applySelectedColor(); updateColorPicker(); $('shop-message').textContent = `${item.name} received! ${item.rarity} · ${item.weight}% drop factor. Duplicates are kept.`; }
function buyDecorationPack() { const decoration = DECORATIONS.find((item) => !unlockedDecorations.has(item)); if (!decoration) return; if (!spendCoins(7)) { $('shop-message').textContent = 'Collect 7 coins first.'; return; } unlockedDecorations.add(decoration); currentScene()?.addShopDecoration(decoration); $('shop-message').textContent = `${decoration.replace('-', ' ')} added to your 3D scene!`; }
function showStudyActivity() { $('activity-answer').innerHTML = renderAssistantHTML(currentAnswer); $('worksheet-progress').textContent = `Worksheet Quest · ${completedWorksheets} of ${CONFIG.requiredWorksheets} completed · Question ${worksheetRound}`; $('retry-answer').disabled = false; $('retry-answer').textContent = 'That answer is incorrect — try again'; $('step-help-panel').classList.add('hidden'); $('step-help-answer').innerHTML = ''; $('step-help').disabled = false; $('step-help').textContent = 'I need step-by-step help'; $('attempt-feedback').classList.add('hidden'); $('attempt-feedback').textContent = ''; $('student-work').value = ''; $('complete-activity').disabled = true; $('complete-activity').textContent = 'Check my attempt'; showScreen('activity'); $('student-work').focus(); renderMath(); }
async function requestAI(action, mode = 'normal') {
  if (aiRequestInFlight) return;
  const message = $('student-input').value.trim();
  if (!message && action !== 'worksheet') { $('ai-error').textContent = 'Add a small piece of work first.'; return; }
  if (message.length > CONFIG.maxInputLength) { $('ai-error').textContent = 'Please make your input shorter.'; return; }
  if (action === 'worksheet' && mode === 'new') { completedWorksheets = 0; worksheetRound = 0; }
  if (action === 'worksheet' && mode !== 'retry') worksheetRound += 1;
  const requestMessage = action === 'worksheet' ? `${message || 'Create a starter practice activity.'}\n\nThis is question ${worksheetRound} of ${CONFIG.requiredWorksheets}. Make it a completely different question from any previous question, at or above Grade ${selectedGrade} difficulty, and include one example question for that grade. ${worksheetRound > 1 ? `Do not repeat this previous worksheet:\n${currentAnswer}` : ''}` : message;
  aiRequestInFlight = true; lastAIAction = action; $('retry-answer').disabled = true; setActionButtonsDisabled(true); $('ai-error').textContent = ''; showScreen('thinking');
  const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 55000);
  try { const response = await fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, subject: $('subject').value, grade: selectedGrade, gradeExample: GRADE_EXAMPLES[selectedGrade], message: requestMessage }), signal: controller.signal }); const data = await response.json(); if (!response.ok) throw new Error(data.error); currentAnswer = data.answer; showStudyActivity(); }
  catch (error) { friendlyError(error); }
  finally { clearTimeout(timeout); aiRequestInFlight = false; setActionButtonsDisabled(false); }
}

function retryAnswer() { if (aiRequestInFlight) return; $('retry-answer').disabled = true; requestAI(lastAIAction, 'retry'); }

async function requestStepHelp() {
  const button = $('step-help');
  const message = `${$('student-input').value.trim() || 'the practice activity'}\n\nPrevious StudyAssistant response:\n${currentAnswer}`;
  button.disabled = true;
  button.textContent = 'Preparing step-by-step help…';
  try {
    const response = await fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'steps', subject: $('subject').value, grade: selectedGrade, gradeExample: GRADE_EXAMPLES[selectedGrade], message }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    $('step-help-answer').innerHTML = renderAssistantHTML(data.answer);
    $('step-help-panel').classList.remove('hidden');
    renderMath();
    button.textContent = 'Step-by-step help ready';
  } catch (error) {
    button.disabled = false;
    button.textContent = 'I need step-by-step help';
    $('ai-error').textContent = 'Step-by-step help is unavailable right now. Please try again.';
  }
}

class StudyScene extends Phaser.Scene {
  constructor() { super('StudyScene'); }
  create() {
    this.coins = 0; this.ended = false; this.touchJump = false; this.touchLeft = false; this.touchRight = false;
    this.cameras.main.setBackgroundColor('#8ed4f5'); this.platforms = []; this.hazards = []; this.pickups = []; this.random = new Phaser.Math.RandomDataGenerator([`${Date.now()}-${runNumber}`]);
    const layout = this.makeLayout(); this.worldWidth = layout.worldWidth; this.cameras.main.setBounds(0, 0, this.worldWidth, CONFIG.height); this.drawBackdrop();
    layout.platforms.forEach((platform, index) => this.makePlatform(platform, index));
    this.player = this.add.circle(75, layout.platforms[0].y - 38, 17, Phaser.Display.Color.HexStringToColor(selectedColor).color); this.physics.add.existing(this.player); this.player.body.setCircle(17); this.player.body.setGravityY(CONFIG.gravity); this.player.body.setCollideWorldBounds(false); this.face = this.add.graphics(); this.drawFace();
    this.physics.add.collider(this.player, this.platforms); this.physics.add.overlap(this.player, this.hazards, () => this.finish(false)); this.physics.add.overlap(this.player, this.pickups, (_player, pickup) => this.collectPickup(pickup));
    this.cursors = this.input.keyboard.createCursorKeys(); this.keys = this.input.keyboard.addKeys('W,A,D,SPACE'); this.cameras.main.startFollow(this.player, true, 0.08, 0.08); this.cameras.main.setDeadzone(260, 160);
    const last = layout.platforms[layout.platforms.length - 1]; this.goal = this.add.star(last.x + last.w / 2 - 24, last.y - 36, 5, 22, 10, 0xff9eaa); this.physics.add.existing(this.goal, true); this.physics.add.overlap(this.player, this.goal, () => this.finish(true));
    $('score').textContent = '0'; $('run-label').textContent = `Run ${runNumber} · 3D study obby`; $('shop-message').textContent = 'Collect coins to buy colors and decorations.'; updateShop(); this.startTime = this.time.now;
  }
  makeLayout() {
    const platforms = [{ x: 0, y: 465, w: 280, spikes: false, crate: false, obstacle: null }];
    for (let i = 1; i < CONFIG.levelPlatforms; i += 1) {
      const previous = platforms[i - 1]; const gap = this.random.between(CONFIG.platformGapMin, CONFIG.platformGapMax);
      const x = previous.x + previous.w + gap; const y = Phaser.Math.Clamp(previous.y + this.random.between(-42, 42), 320, 465);
      const spikes = i > 2 && this.random.frac() > 0.64; const obstacle = !spikes && i > 4 && this.random.frac() > 0.72 ? 'orb' : null;
      platforms.push({ x, y, w: this.random.between(175, 235), spikes, obstacle, crate: i > 1 && i % 3 === 0 && !obstacle });
    }
    const last = platforms[platforms.length - 1]; return { platforms, worldWidth: last.x + last.w + 260 };
  }
  drawBackdrop() {
    const graphics = this.add.graphics(); graphics.fillStyle(0x8ed4f5, 1); graphics.fillRect(0, 0, this.worldWidth, CONFIG.height); graphics.fillStyle(0x6bb9df, 1); graphics.fillRect(0, 260, this.worldWidth, CONFIG.height - 260); graphics.fillStyle(0x4d91bb, .7); graphics.fillTriangle(0, 330, 220, 205, 470, 330); graphics.fillTriangle(330, 330, 620, 185, 920, 330); graphics.fillTriangle(780, 330, 1080, 215, 1400, 330); graphics.fillStyle(0xff694f, 1); graphics.fillRect(0, 495, this.worldWidth, 80); graphics.fillStyle(0xffc34d, .7); for (let x = 20; x < this.worldWidth; x += 90) graphics.fillCircle(x, 515 + (x % 3) * 5, 7);
    const sun = this.add.graphics().setScrollFactor(.35); sun.fillStyle(0xfff2a6, .22); sun.fillCircle(115, 88, 62); sun.fillStyle(0xffdf67, 1); sun.fillCircle(115, 88, 40); sun.lineStyle(5, 0xfff4b0, .8); for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 4) sun.lineBetween(115 + Math.cos(angle) * 50, 88 + Math.sin(angle) * 50, 115 + Math.cos(angle) * 68, 88 + Math.sin(angle) * 68);
    if (unlockedDecorations.has('clouds')) this.addShopDecoration('clouds'); if (unlockedDecorations.has('lanterns')) this.addShopDecoration('lanterns'); if (unlockedDecorations.has('neon-ridges')) this.addShopDecoration('neon-ridges');
    this.add.text(22, 24, '3D study obby · collect coins and shop upgrades', { fontFamily: 'Arial', fontSize: '18px', color: '#dce2ff' }).setScrollFactor(0);
  }
  makePlatform(platform, index) {
    const shadow = this.add.rectangle(platform.x + platform.w / 2 + 10, platform.y + 22, platform.w, 20, 0x080d28, .6); const top = this.add.rectangle(platform.x + platform.w / 2, platform.y, platform.w, 22, 0x91e6c7); this.physics.add.existing(top, true); this.platforms.push(top);
    const face = this.add.graphics(); face.fillStyle(0x4b6b8a, 1); face.fillPoints([{ x: platform.x, y: platform.y + 11 }, { x: platform.x + platform.w, y: platform.y + 11 }, { x: platform.x + platform.w - 18, y: platform.y + 38 }, { x: platform.x + 18, y: platform.y + 38 }], true); face.lineStyle(2, 0x91e6c7, .8); face.strokePoints([{ x: platform.x, y: platform.y + 11 }, { x: platform.x + platform.w, y: platform.y + 11 }, { x: platform.x + platform.w - 18, y: platform.y + 38 }, { x: platform.x + 18, y: platform.y + 38 }, { x: platform.x, y: platform.y + 11 }], true);
    if (platform.spikes) { for (let spikeIndex = 0; spikeIndex < 3; spikeIndex += 1) { const spikeX = platform.x + platform.w * .62 + spikeIndex * 24; const spikes = this.add.triangle(spikeX, platform.y - 15, -12, 15, 0, -15, 12, 15, 0xff6b88); this.physics.add.existing(spikes, true); this.hazards.push(spikes); } }
    if (platform.obstacle === 'orb') { const orb = this.add.circle(platform.x + platform.w * .48, platform.y - 24, 14, 0xb66dff); this.physics.add.existing(orb, true); this.hazards.push(orb); }
    if (index > 0 && index % 3 === 0) { const below = this.add.triangle(platform.x - 18, platform.y + 75, 0, 34, 20, 0, 40, 34, 0xff6b88); this.physics.add.existing(below, true); this.hazards.push(below); }
    if (platform.crate) { const crateColor = rollColor(this.random.frac()); const crate = this.add.rectangle(platform.x + platform.w * .28, platform.y - 38, 24, 24, Phaser.Display.Color.HexStringToColor(crateColor.color).color); this.physics.add.existing(crate, true); crate.crateColor = crateColor.color; crate.crateRarity = crateColor.rarity; crate.isCrate = true; this.pickups.push(crate); }
    if (index % 2 === 0 && index > 0) { const coin = this.add.circle(platform.x + platform.w * .72, platform.y - 34, 9, 0xf6cf68); this.physics.add.existing(coin, true); coin.isCoin = true; this.pickups.push(coin); }
  }
  addShopDecoration(decoration) {
    if (decoration === 'clouds') { const cloud = this.add.graphics().setScrollFactor(.35); cloud.fillStyle(0xbad7ff, .18); [180, 700, 1180, 1600].forEach((x) => { cloud.fillCircle(x, 125, 28); cloud.fillCircle(x + 30, 115, 38); cloud.fillCircle(x + 66, 128, 24); }); }
    if (decoration === 'lanterns') { const lanterns = this.add.graphics().setScrollFactor(.6); lanterns.lineStyle(2, 0xf6cf68, .7); [260, 820, 1390].forEach((x) => { lanterns.lineBetween(x, 90, x, 155); lanterns.fillStyle(0xff9eaa, .9); lanterns.fillCircle(x, 165, 10); }); }
    if (decoration === 'neon-ridges') { const ridges = this.add.graphics().setScrollFactor(.45); ridges.lineStyle(4, 0x63d7e8, .45); for (let x = 0; x < this.worldWidth; x += 240) ridges.lineBetween(x, 245, x + 120, 190); }
  }
  setPlayerColor(color) { this.player.setFillStyle(Phaser.Display.Color.HexStringToColor(color).color); this.drawFace(); }
  drawFace() { if (!this.face || !this.player) return; const x = this.player.x; const y = this.player.y; this.face.clear(); this.face.fillStyle(0x10152c, 1); this.face.fillCircle(x - 6, y - 4, 2.5); this.face.fillCircle(x + 6, y - 4, 2.5); this.face.lineStyle(2.5, 0x10152c, 1); this.face.lineBetween(x - 6, y + 2, x - 3, y + 5); this.face.lineBetween(x - 3, y + 5, x + 3, y + 5); this.face.lineBetween(x + 3, y + 5, x + 6, y + 2); this.face.lineStyle(3, 0x10152c, 1); this.face.lineBetween(x - 7, y + 14, x - 9, y + 22); this.face.lineBetween(x + 7, y + 14, x + 9, y + 22); }
  collectPickup(pickup) { if (!pickup.active) return; pickup.destroy(); this.coins += pickup.isCrate ? CONFIG.crateValue : CONFIG.coinValue; if (pickup.isCrate) { grantColor(pickup.crateColor); updateColorPicker(); $('shop-message').textContent = `${colorInfo(pickup.crateColor).name} crate collected! ${colorInfo(pickup.crateColor).rarity} · duplicate colors are kept.`; } $('score').textContent = this.coins; updateShop(); }
  update() { if (this.ended) return; const left = this.cursors.left.isDown || this.keys.A.isDown || this.touchLeft; const right = this.cursors.right.isDown || this.keys.D.isDown || this.touchRight; this.player.body.setVelocityX(left ? -CONFIG.playerSpeed : right ? CONFIG.playerSpeed : 0); const jump = Phaser.Input.Keyboard.JustDown(this.cursors.up) || Phaser.Input.Keyboard.JustDown(this.keys.W) || Phaser.Input.Keyboard.JustDown(this.keys.SPACE) || this.touchJump; this.touchJump = false; if (jump && this.player.body.blocked.down) this.player.body.setVelocityY(CONFIG.jumpVelocity); this.drawFace(); if (this.player.y > CONFIG.height + 90 || this.time.now - this.startTime > CONFIG.levelTimeSeconds * 1000) this.finish(false); }
  finish(won) { if (this.ended) return; this.ended = true; this.physics.pause(); $('final-score').textContent = this.coins; $('end-title').textContent = won ? 'You did it!' : 'Game Over'; $('end-message').textContent = won ? 'You finished this run and earned a study reward.' : 'The obby changed for this run. Try again and look for a safer route!'; showScreen('end'); }
}

function startGame() { runNumber += 1; if (game) game.destroy(true); showScreen('game'); game = new Phaser.Game({ type: Phaser.AUTO, parent: 'game-container', width: CONFIG.width, height: CONFIG.height, scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH }, physics: { default: 'arcade', arcade: { debug: false } }, scene: StudyScene }); }
function attachTouch() { document.querySelectorAll('[data-control]').forEach((button) => { const control = button.dataset.control; const set = (value) => { const scene = game?.scene?.getScene('StudyScene'); if (scene) scene[`touch${control[0].toUpperCase()}${control.slice(1)}`] = value; }; button.addEventListener('pointerdown', (event) => { event.preventDefault(); set(true); }); button.addEventListener('pointerup', () => set(false)); button.addEventListener('pointercancel', () => set(false)); button.addEventListener('pointerleave', () => set(false)); }); }

document.querySelectorAll('.action-button').forEach((button) => button.addEventListener('click', () => requestAI(button.dataset.action, button.dataset.action === 'worksheet' ? 'new' : 'normal')));
$('grade-level').addEventListener('change', () => { selectedGrade = Number($('grade-level').value); $('grade-example').textContent = `${GRADE_EXAMPLES[selectedGrade]} StudyAssistant will match the difficulty to Grade ${selectedGrade}.`; });
$('grade-example').textContent = `${GRADE_EXAMPLES[selectedGrade]} StudyAssistant will match the difficulty to Grade ${selectedGrade}.`;
$('student-work').addEventListener('input', () => { $('complete-activity').disabled = !$('student-work').value.trim(); });
$('step-help').addEventListener('click', requestStepHelp);
$('retry-answer').addEventListener('click', retryAnswer);
async function submitStudentAttempt() {
  const attempt = $('student-work').value.trim();
  if (!attempt) return;
  const button = $('complete-activity');
  button.disabled = true; button.textContent = 'Checking your attempt…'; $('attempt-feedback').classList.add('hidden');
  const message = `Question or activity:\n${$('student-input').value.trim() || 'the practice activity'}\n\nStudyAssistant response:\n${currentAnswer}\n\nStudent attempt:\n${attempt}`;
  try {
    const response = await fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'check', subject: $('subject').value, grade: selectedGrade, gradeExample: GRADE_EXAMPLES[selectedGrade], message }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    if (/^\s*CORRECT\b/i.test(data.answer)) {
      completedWorksheets += 1;
      if (completedWorksheets < CONFIG.requiredWorksheets) { requestAI('worksheet', 'next'); return; }
      $('ai-answer').innerHTML = renderAssistantHTML(currentAnswer); renderMath(); startGame(); return;
    }
    const explanation = data.answer.replace(/^\s*INCORRECT\s*:\s*/i, '').trim();
    $('attempt-feedback').innerHTML = renderAssistantHTML(`Sorry, try again.\n\n${explanation}`);
    $('attempt-feedback').classList.remove('hidden');
    button.disabled = false; button.textContent = 'Check my attempt';
  } catch (error) {
    $('attempt-feedback').textContent = 'I could not check that attempt right now. Please try again.';
    $('attempt-feedback').classList.remove('hidden');
    button.disabled = false; button.textContent = 'Check my attempt';
  }
}
$('complete-activity').addEventListener('click', submitStudentAttempt);
$('play-again').addEventListener('click', () => { showScreen('start'); $('student-input').focus(); });
$('restart-top').addEventListener('click', () => { showScreen('start'); if (game) game.destroy(true); });
$('avatar-button').addEventListener('click', () => $('color-picker').classList.toggle('hidden'));
$('start-avatar-button').addEventListener('click', () => $('start-color-picker').classList.toggle('hidden'));
$('start-color-toggle').addEventListener('click', () => $('start-color-picker').classList.toggle('hidden'));
$('shop-toggle').addEventListener('click', () => { $('shop-panel').classList.toggle('hidden'); updateShop(); });
$('buy-color-pack').addEventListener('click', buyColorPack);
$('buy-decor-pack').addEventListener('click', buyDecorationPack);
updateColorPicker(); applySelectedColor(); attachTouch();
