(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const boot = $('boot');
  const startBtn = $('startBtn');
  const commandEl = $('command');
  const subcommandEl = $('subcommand');
  const progressEl = $('progress');
  const progressBar = progressEl.querySelector('i');
  const flashEl = $('flash');
  const holdWrap = $('holdFallback');
  const holdBtn = $('holdBtn');

  const state = {
    sensorGranted: false,
    sensorSeen: false,
    beta: 0,
    gamma: 0,
    alpha: 0,
    audio: null,
    scene: null
  };

  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const angleDelta = (a, b) => {
    let d = Math.abs(a - b) % 360;
    return d > 180 ? 360 - d : d;
  };

  function vibrate(pattern) {
    try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (_) {}
  }

  function flash(kind = 'bad', ms = 130) {
    flashEl.className = kind;
    setTimeout(() => { flashEl.className = ''; }, ms);
  }

  function setCommand(main = '', sub = '') {
    commandEl.textContent = main;
    subcommandEl.textContent = sub;
  }

  function setProgress(value = null) {
    if (value === null) {
      progressEl.classList.remove('active');
      progressBar.style.width = '0%';
      return;
    }
    progressEl.classList.add('active');
    progressBar.style.width = `${clamp(value, 0, 1) * 100}%`;
  }

  async function enableSensors() {
    if (!('DeviceOrientationEvent' in window)) return false;
    try {
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        const result = await DeviceOrientationEvent.requestPermission();
        state.sensorGranted = result === 'granted';
      } else {
        state.sensorGranted = true;
      }
      return state.sensorGranted;
    } catch (_) {
      state.sensorGranted = false;
      return false;
    }
  }

  window.addEventListener('deviceorientation', (event) => {
    if (typeof event.beta === 'number') state.beta = event.beta;
    if (typeof event.gamma === 'number') state.gamma = event.gamma;
    if (typeof event.alpha === 'number') state.alpha = event.alpha;
    state.sensorSeen = true;
  }, true);

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.drone = [];
    }
    start() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.14;
      this.master.connect(this.ctx.destination);

      [43.65, 65.41].forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = i ? 'sine' : 'triangle';
        osc.frequency.value = freq;
        gain.gain.value = i ? 0.035 : 0.025;
        osc.connect(gain).connect(this.master);
        osc.start();
        this.drone.push({ osc, gain });
      });
    }
    hit(strength = 1) {
      if (!this.ctx || !this.master) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(90 + Math.random() * 25, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.22);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.11 * strength, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
      osc.connect(gain).connect(this.master);
      osc.start(now);
      osc.stop(now + 0.26);
    }
    whisper() {
      if (!this.ctx || !this.master) return;
      const len = Math.floor(this.ctx.sampleRate * 0.55);
      const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      filter.type = 'bandpass';
      filter.frequency.value = 1100;
      filter.Q.value = 0.8;
      gain.gain.value = 0.035;
      src.buffer = buffer;
      src.connect(filter).connect(gain).connect(this.master);
      src.start();
    }
  }

  if (!window.Phaser) {
    startBtn.disabled = true;
    startBtn.textContent = 'НЕТ СОЕДИНЕНИЯ';
    boot.querySelector('p').innerHTML = 'Phaser не загрузился.<br>Открой игру при подключении к интернету и перезагрузи страницу.';
    return;
  }

  class HorrorScene extends Phaser.Scene {
    constructor() {
      super('Horror');
      this.stage = 0;
      this.stageAt = 0;
      this.baseline = null;
      this.stillSince = 0;
      this.faceSince = 0;
      this.wrongMoves = 0;
      this.swipeStart = null;
      this.holdStarted = 0;
      this.changed = false;
      this.ended = false;
      this.doorContainers = [];
      this.lastSize = { w: 0, h: 0 };
    }

    create() {
      state.scene = this;
      this.cameras.main.setBackgroundColor('#030303');
      this.corridor = this.add.graphics();
      this.shadow = this.add.graphics().setDepth(7).setVisible(false);
      this.silhouette = this.add.graphics().setDepth(8).setVisible(false);
      this.eye = this.add.circle(0, 0, 2, 0xcfcfc7).setDepth(9).setVisible(false);

      this.input.on('pointerdown', (p) => {
        this.swipeStart = { x: p.x, y: p.y, t: performance.now() };
        if (this.stage === 1 && !this.hasLiveSensor()) this.breakStillness();
      });
      this.input.on('pointerup', (p) => {
        if (!this.swipeStart) return;
        const dx = p.x - this.swipeStart.x;
        const dt = performance.now() - this.swipeStart.t;
        if (this.stage === 2 && !this.hasLiveSensor() && dx > 80 && dt < 900) this.advance();
        this.swipeStart = null;
      });

      holdBtn.addEventListener('pointerdown', this.onHoldStart);
      holdBtn.addEventListener('pointerup', this.onHoldEnd);
      holdBtn.addEventListener('pointercancel', this.onHoldEnd);
      holdBtn.addEventListener('touchend', this.onHoldEnd, { passive: true });

      this.scale.on('resize', () => this.layout());
      this.layout();
      this.enterStage(0);
    }

    shutdown() {
      holdBtn.removeEventListener('pointerdown', this.onHoldStart);
      holdBtn.removeEventListener('pointerup', this.onHoldEnd);
      holdBtn.removeEventListener('pointercancel', this.onHoldEnd);
    }

    onHoldStart = () => {
      if (this.stage !== 4) return;
      this.holdStarted = performance.now();
    };
    onHoldEnd = () => {
      this.holdStarted = 0;
      if (this.stage === 4) setProgress(null);
    };

    hasLiveSensor() {
      return state.sensorGranted && state.sensorSeen;
    }

    layout() {
      const w = this.scale.width;
      const h = this.scale.height;
      if (!w || !h) return;
      this.lastSize = { w, h };
      this.drawCorridor();
      this.layoutDoors();
      this.drawSilhouette();
    }

    drawCorridor() {
      const { w, h } = this.lastSize;
      const g = this.corridor;
      g.clear();
      const cx = w * 0.5;
      const horizon = h * 0.36;
      const floorY = h;
      const vanW = w * 0.07;
      const floorTone = this.changed ? 0x0e0808 : 0x0b0b0b;
      const wallTone = this.changed ? 0x120808 : 0x101010;

      g.fillStyle(0x020202, 1).fillRect(0, 0, w, h);
      g.fillStyle(wallTone, 1);
      g.fillTriangle(0, 0, cx - vanW, horizon, 0, floorY);
      g.fillTriangle(w, 0, cx + vanW, horizon, w, floorY);
      g.fillStyle(0x090909, 1).fillTriangle(0, 0, w, 0, cx, horizon);
      g.fillStyle(floorTone, 1).fillTriangle(0, floorY, w, floorY, cx, horizon);

      g.lineStyle(1, this.changed ? 0x3a1c1c : 0x242424, 0.82);
      for (let i = 0; i < 8; i++) {
        const t = i / 7;
        const y = horizon + Math.pow(t, 2.1) * (h - horizon);
        const xL = Phaser.Math.Linear(cx - vanW, 0, t);
        const xR = Phaser.Math.Linear(cx + vanW, w, t);
        g.lineBetween(xL, y, xR, y);
      }
      for (const side of [-1, 1]) {
        for (let i = 1; i <= 4; i++) {
          const edgeX = side < 0 ? 0 : w;
          const targetX = cx + side * (vanW + i * 2);
          g.lineBetween(edgeX, h, targetX, horizon);
        }
      }

      const light = this.changed ? 0x7f5b5b : 0xb8b8ad;
      g.fillStyle(light, this.changed ? 0.07 : 0.10);
      g.fillTriangle(cx - w*.14, 0, cx + w*.14, 0, cx + w*.025, horizon);
      g.fillStyle(0xd5d5c9, this.changed ? 0.18 : 0.34).fillRect(cx-w*.04, h*.085, w*.08, Math.max(2,h*.006));

      g.lineStyle(1, 0x4b4b48, 0.14);
      const cracks = [[.1,.26,.22,.32],[.86,.18,.72,.27],[.04,.63,.20,.55],[.96,.72,.82,.61]];
      cracks.forEach(([x1,y1,x2,y2])=>g.lineBetween(w*x1,h*y1,w*x2,h*y2));
    }

    clearDoors() {
      this.doorContainers.forEach((d) => d.destroy(true));
      this.doorContainers = [];
    }

    makeDoor(id, xRatio, side = 'center') {
      const { w, h } = this.lastSize;
      const depthScale = side === 'center' ? 1 : 0.86;
      const dw = Math.min(w * 0.23, 108) * depthScale;
      const dh = Math.min(h * 0.29, 226) * depthScale;
      const x = w * xRatio;
      const y = h * (side === 'center' ? 0.66 : 0.645);

      const panel = this.add.rectangle(0, 0, dw, dh, this.changed ? 0x0a0606 : 0x0b0b0b, 1)
        .setStrokeStyle(1, this.changed ? 0x472424 : 0x4a4a45, .78);
      const inset = this.add.rectangle(0, dh*.06, dw*.72, dh*.64, 0x101010, .15)
        .setStrokeStyle(1, 0x343430, .42);
      const knob = this.add.circle(dw*.31, dh*.06, Math.max(2,dw*.025), this.changed ? 0x7c3333 : 0x94948a, .74);
      const label = this.add.text(0, -dh*.32, String(id).padStart(2,'0'), {
        fontFamily: 'Arial, sans-serif', fontSize: `${Math.max(10, dw*.12)}px`, color: '#a5a59d', fontStyle: 'bold'
      }).setOrigin(.5).setAlpha(.7);

      const c = this.add.container(x, y, [panel, inset, knob, label]).setDepth(4).setSize(dw, dh);
      c.setInteractive(new Phaser.Geom.Rectangle(-dw/2,-dh/2,dw,dh), Phaser.Geom.Rectangle.Contains);
      c.doorId = id;
      c.on('pointerdown', () => this.onDoor(id, c));
      this.doorContainers.push(c);
      return c;
    }

    layoutDoors() {
      this.clearDoors();
      if (this.stage >= 5) {
        this.makeDoor(7, .5, 'center');
        return;
      }
      this.makeDoor(1, .18, 'side');
      this.makeDoor(3, .50, 'center');
      this.makeDoor(5, .82, 'side');
    }

    drawSilhouette() {
      const { w, h } = this.lastSize;
      const g = this.silhouette;
      g.clear();
      const x = w*.52, y = h*.39;
      g.fillStyle(0x000000, .98);
      g.fillEllipse(x, y-h*.035, w*.035, h*.045);
      g.fillTriangle(x-w*.023,y-h*.012,x+w*.023,y-h*.012,x+w*.012,y+h*.08);
      g.fillTriangle(x-w*.023,y-h*.012,x-w*.012,y+h*.08,x+w*.012,y+h*.08);
      this.eye.setPosition(x+w*.007, y-h*.04);
    }

    corridorBreath() {
      this.tweens.add({
        targets: this.corridor,
        alpha: { from: .84, to: 1 },
        duration: 900,
        yoyo: true,
        repeat: 1,
        ease: 'Sine.InOut'
      });
    }

    scare(heavy = false) {
      flash(heavy ? 'white' : 'bad', heavy ? 65 : 115);
      vibrate(heavy ? [45, 30, 90] : 45);
      state.audio?.hit(heavy ? 1.4 : .7);
      this.cameras.main.shake(heavy ? 180 : 110, heavy ? .012 : .006);
    }

    revealSilhouette(ms = 220) {
      this.silhouette.setVisible(true);
      this.eye.setVisible(true);
      setTimeout(() => {
        this.silhouette.setVisible(false);
        this.eye.setVisible(false);
      }, ms);
    }

    enterStage(n) {
      this.stage = n;
      this.stageAt = performance.now();
      this.baseline = { beta: state.beta, gamma: state.gamma, alpha: state.alpha };
      this.stillSince = performance.now();
      this.faceSince = 0;
      this.holdStarted = 0;
      holdWrap.hidden = true;
      setProgress(null);
      this.layoutDoors();

      if (n === 0) {
        setCommand('ИДИ ВПЕРЁД', 'И не смотри назад.');
        this.corridorBreath();
        this.time.delayedCall(2100, () => this.enterStage(1));
      } else if (n === 1) {
        setCommand('НЕ ДВИГАЙ ТЕЛЕФОН', this.hasLiveSensor() ? '5 секунд.' : 'Не касайся экрана 5 секунд.');
        setProgress(0);
      } else if (n === 2) {
        setCommand('НАКЛОНИ ТЕЛЕФОН ВПРАВО', this.hasLiveSensor() ? 'Медленно.' : 'Проведи пальцем вправо.');
        state.audio?.whisper();
      } else if (n === 3) {
        setCommand('ОТКРОЙ ДВЕРЬ 03', 'Другие двери лучше не трогать.');
      } else if (n === 4) {
        setCommand('ПОЛОЖИ ТЕЛЕФОН ЭКРАНОМ ВНИЗ', 'И не поднимай.');
        if (!this.hasLiveSensor()) holdWrap.hidden = false;
        else this.time.delayedCall(5500, () => { if (this.stage === 4) holdWrap.hidden = false; });
      } else if (n === 5) {
        this.changed = true;
        this.drawCorridor();
        this.scare(true);
        this.revealSilhouette(320);
        setCommand('ТЫ ПОДНЯЛ ЕГО СЛИШКОМ РАНО', 'Дверь 07 теперь открыта.');
        this.layoutDoors();
      } else if (n === 6) {
        this.ended = true;
        this.clearDoors();
        setCommand('СПАСИБО', 'Теперь дверь открыта.');
        setProgress(null);
        state.audio?.whisper();
        this.time.delayedCall(2400, () => setCommand('', ''));
        this.time.delayedCall(10000, () => {
          vibrate(80);
          state.audio?.hit(.35);
          this.revealSilhouette(180);
          setTimeout(() => setCommand('НЕ СМОТРИ НАЗАД', ''), 300);
        });
      }
    }

    advance() {
      if (this.stage >= 6) return;
      this.enterStage(this.stage + 1);
    }

    breakStillness() {
      this.stillSince = performance.now();
      this.wrongMoves += 1;
      setProgress(0);
      this.scare(false);
      setCommand('Я СКАЗАЛ: НЕ ДВИГАЙ', 'Начинай заново.');
      this.time.delayedCall(700, () => {
        if (this.stage === 1) setCommand('НЕ ДВИГАЙ ТЕЛЕФОН', this.hasLiveSensor() ? '5 секунд.' : 'Не касайся экрана 5 секунд.');
      });
      if (this.wrongMoves === 2) this.revealSilhouette(120);
    }

    onDoor(id, container) {
      if (this.stage === 3) {
        if (id === 3) {
          this.tweens.add({ targets: container, scaleX: .92, duration: 180, yoyo: true });
          state.audio?.hit(.35);
          this.advance();
        } else {
          this.scare(false);
          this.revealSilhouette(90);
          setCommand('НЕ ЭТА', '03.');
          this.time.delayedCall(650, () => { if (this.stage === 3) setCommand('ОТКРОЙ ДВЕРЬ 03', 'Другие двери лучше не трогать.'); });
        }
      } else if (this.stage === 5 && id === 7) {
        this.tweens.add({
          targets: container,
          scaleX: .05,
          alpha: .15,
          duration: 650,
          ease: 'Cubic.In',
          onComplete: () => this.advance()
        });
      }
    }

    update() {
      if (this.ended) return;
      const now = performance.now();

      if (this.stage === 1) {
        if (this.hasLiveSensor()) {
          const moved = Math.abs(state.gamma - this.baseline.gamma) > 9 || Math.abs(state.beta - this.baseline.beta) > 11;
          if (moved) {
            this.baseline = { beta: state.beta, gamma: state.gamma, alpha: state.alpha };
            this.breakStillness();
            return;
          }
        }
        const held = now - this.stillSince;
        setProgress(held / 5000);
        if (held >= 5000) {
          vibrate(25);
          state.audio?.hit(.22);
          this.advance();
        }
      }

      if (this.stage === 2 && this.hasLiveSensor()) {
        if (state.gamma > 18) {
          vibrate(20);
          this.advance();
        } else if (state.gamma < -22) {
          setCommand('НЕ ТУДА', 'Вправо.');
        } else {
          setCommand('НАКЛОНИ ТЕЛЕФОН ВПРАВО', 'Медленно.');
        }
      }

      if (this.stage === 4) {
        let faceDown = false;
        if (this.hasLiveSensor()) {
          faceDown = Math.abs(state.beta) > 145;
          if (faceDown) {
            if (!this.faceSince) this.faceSince = now;
            setProgress((now - this.faceSince) / 2600);
            if (now - this.faceSince > 2600) this.advance();
          } else {
            this.faceSince = 0;
            if (!this.holdStarted) setProgress(null);
          }
        }
        if (this.holdStarted) {
          const held = now - this.holdStarted;
          setProgress(held / 2600);
          if (held >= 2600) {
            this.holdStarted = 0;
            this.advance();
          }
        }
      }
    }
  }

  const config = {
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#030303',
    transparent: false,
    antialias: true,
    pixelArt: false,
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: window.innerWidth,
      height: window.innerHeight
    },
    input: { activePointers: 3 },
    scene: [HorrorScene]
  };

  let game = null;

  startBtn.addEventListener('click', async () => {
    startBtn.disabled = true;
    startBtn.textContent = 'ВХОД...';
    state.audio = new AudioEngine();
    state.audio.start();
    await enableSensors();
    boot.classList.remove('visible');
    if (!game) game = new Phaser.Game(config);
    vibrate(18);
  }, { once: true });

  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (state.audio?.ctx?.state === 'suspended') state.audio.ctx.resume().catch(()=>{});
  });

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }
})();
