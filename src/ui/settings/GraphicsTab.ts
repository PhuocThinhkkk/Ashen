import type { TabRenderContext } from './types';
import type { ShadowQuality, VFXPreset } from '../../systems/SettingsManager';

export function renderGraphicsTab(ctx: TabRenderContext): void {
  const el = ctx.container;
  const g = ctx.settingsManager.data.graphics;
  const s = ctx.settingsManager.data.vfx;

  el.innerHTML = `
    <div class="settings-section">
      <h3 class="section-title">QUALITY PRESETS (GRAPHICS, SHADOWS &amp; VFX)</h3>
      <p class="section-desc">Apply a premade profile to configure resolution, real-time shadows, post-processing, and combat VFX together, or customize individual settings below.</p>
      <div class="preset-buttons-group">
        <button class="btn-preset ${s.preset === 'full' ? 'active' : ''}" data-preset="full">FULL FIDELITY</button>
        <button class="btn-preset ${s.preset === 'balanced' ? 'active' : ''}" data-preset="balanced">BALANCED</button>
        <button class="btn-preset ${s.preset === 'performance' ? 'active' : ''}" data-preset="performance">PERFORMANCE</button>
        <button class="btn-preset ${s.preset === 'custom' ? 'active' : ''}" data-preset="custom" disabled>CUSTOM</button>
      </div>
    </div>

    <div class="settings-section">
      <h3 class="section-title">DISPLAY, SHADOWS &amp; POST-PROCESSING</h3>
      <p class="section-desc">Fine-tune rendering scale, real-time moonlight shadow resolution, and atmosphere.</p>

      <div class="control-row">
        <div class="control-info">
          <span class="control-label">Resolution Scale (DPR)</span>
          <span class="control-sub">Current Scale: <b id="dpr-val">${g.maxDpr}x</b></span>
        </div>
        <div class="button-selector" id="dpr-selector">
          <button class="btn-choice ${g.maxDpr === 0.75 ? 'active' : ''}" data-val="0.75">0.75x</button>
          <button class="btn-choice ${g.maxDpr === 1.0 ? 'active' : ''}" data-val="1">1.0x (Standard)</button>
          <button class="btn-choice ${g.maxDpr === 1.25 ? 'active' : ''}" data-val="1.25">1.25x</button>
          <button class="btn-choice ${g.maxDpr === 1.5 ? 'active' : ''}" data-val="1.5">1.5x</button>
          <button class="btn-choice ${g.maxDpr === 2.0 ? 'active' : ''}" data-val="2">2.0x (Retina)</button>
        </div>
      </div>

      <div class="control-row">
        <div class="control-info">
          <span class="control-label">Real-Time Shadow Quality</span>
          <span class="control-sub">Dynamic moonlight shadows from the citadel, arena walls, player &amp; boss.</span>
        </div>
        <select id="shadow-quality-select" class="settings-select">
          <option value="off" ${g.shadowQuality === 'off' ? 'selected' : ''}>OFF (Max Framerate)</option>
          <option value="low" ${g.shadowQuality === 'low' ? 'selected' : ''}>LOW (512x512)</option>
          <option value="medium" ${g.shadowQuality === 'medium' ? 'selected' : ''}>MEDIUM (1024x1024)</option>
          <option value="high" ${g.shadowQuality === 'high' ? 'selected' : ''}>HIGH (2048x2048)</option>
        </select>
      </div>

      <div class="control-row">
        <div class="control-info">
          <span class="control-label">ACES Filmic Exposure</span>
          <span class="control-sub">Exposure Value: <b id="exposure-val">${g.exposure.toFixed(2)}</b></span>
        </div>
        <input type="range" id="exposure-slider" class="settings-slider" min="0.6" max="1.8" step="0.05" value="${g.exposure}" />
      </div>

      <div class="control-row">
        <div class="control-info">
          <span class="control-label">Environment Lighting (IBL)</span>
          <span class="control-sub">Dark-fantasy metallic armor reflections (disable on weak GPUs)</span>
        </div>
        <label class="toggle-switch">
          <input type="checkbox" id="env-lighting-toggle" ${g.environmentLighting ? 'checked' : ''} />
          <span class="toggle-slider"></span>
        </label>
      </div>

      <div class="control-row">
        <div class="control-info">
          <span class="control-label">Moonlight Sky</span>
          <span class="control-sub">Distant lunar disc &amp; atmospheric night halo aligned with moonlight</span>
        </div>
        <label class="toggle-switch">
          <input type="checkbox" id="moon-sky-toggle" ${g.moonSky ? 'checked' : ''} />
          <span class="toggle-slider"></span>
        </label>
      </div>

      <div class="control-row">
        <div class="control-info">
          <span class="control-label">Cloak Animation</span>
          <span class="control-sub">Play baked cloth motion on knight &amp; boss cloaks</span>
        </div>
        <label class="toggle-switch">
          <input type="checkbox" id="cloak-anim-toggle" ${g.cloakAnimation ? 'checked' : ''} />
          <span class="toggle-slider"></span>
        </label>
      </div>

      <div class="control-row">
        <div class="control-info">
          <span class="control-label">Bloom</span>
          <span class="control-sub">Half-res selective glow on crimson horns, slash arcs &amp; sparks</span>
        </div>
        <label class="toggle-switch">
          <input type="checkbox" id="bloom-toggle" ${g.bloom ? 'checked' : ''} />
          <span class="toggle-slider"></span>
        </label>
      </div>
    </div>

    <div class="settings-section">
      <h3 class="section-title">COMBAT VFX TOGGLES</h3>
      <p class="section-desc">Disable individual effect systems to eliminate GPU fillrate or CPU overdraw bottlenecks.</p>

      <div class="toggles-grid">
        <label class="toggle-card">
          <div class="toggle-info">
            <span class="toggle-title">ARTERIAL BLOOD SPRAY</span>
            <span class="toggle-badge permanent">ELDEN RING VISCERAL FEEDBACK</span>
            <span class="toggle-desc">Directional arterial spray at weapon collision point with realistic gravity.</span>
          </div>
          <input type="checkbox" id="vfx-blood" ${s.bloodBursts ? 'checked' : ''} />
          <span class="toggle-switch"></span>
        </label>

        <label class="toggle-card">
          <div class="toggle-info">
            <span class="toggle-title">BLADE SWEEP ARCS</span>
            <span class="toggle-desc">Dynamic noise-dissolving blade ribbons along attack cut planes.</span>
          </div>
          <input type="checkbox" id="vfx-slash" ${s.slashArcs ? 'checked' : ''} />
          <span class="toggle-switch"></span>
        </label>

        <label class="toggle-card">
          <div class="toggle-info">
            <span class="toggle-title">COLLISION IMPACT SPARKS</span>
            <span class="toggle-desc">High-energy spark particle bursts at blade collision contact points.</span>
          </div>
          <input type="checkbox" id="vfx-sparks" ${s.hitSparks ? 'checked' : ''} />
          <span class="toggle-switch"></span>
        </label>

        <label class="toggle-card">
          <div class="toggle-info">
            <span class="toggle-title">COLOSSAL SLAM SHOCKWAVE</span>
            <span class="toggle-desc">Expanding energy shockwave ring during boss jump &amp; downward smashes.</span>
          </div>
          <input type="checkbox" id="vfx-shockwave" ${s.groundSlamShockwave ? 'checked' : ''} />
          <span class="toggle-switch"></span>
        </label>

        <label class="toggle-card">
          <div class="toggle-info">
            <span class="toggle-title">GROUND CRATER FISSURES</span>
            <span class="toggle-desc">Stone fissure decals pre-pooled on floor at ground impact locations.</span>
          </div>
          <input type="checkbox" id="vfx-decals" ${s.groundDecals ? 'checked' : ''} />
          <span class="toggle-switch"></span>
        </label>

        <label class="toggle-card">
          <div class="toggle-info">
            <span class="toggle-title">LOCOMOTION DUST KICKUPS</span>
            <span class="toggle-desc">Rolling ground dust from jump attacks and running footstep kickups.</span>
          </div>
          <input type="checkbox" id="vfx-dust" ${s.groundDust ? 'checked' : ''} />
          <span class="toggle-switch"></span>
        </label>

        <label class="toggle-card">
          <div class="toggle-info">
            <span class="toggle-title">SANCTUARY AMBIENT EMBERS</span>
            <span class="toggle-desc">Atmospheric floating embers drifting upward across the arena floor.</span>
          </div>
          <input type="checkbox" id="vfx-arena-dust" ${s.arenaDust ? 'checked' : ''} />
          <span class="toggle-switch"></span>
        </label>

        <label class="toggle-card">
          <div class="toggle-info">
            <span class="toggle-title">COMBAT DAMAGE FLOATERS</span>
            <span class="toggle-desc">Screen-space floating damage numbers displayed upon hits.</span>
          </div>
          <input type="checkbox" id="vfx-damage-nums" ${s.damageNumbers ? 'checked' : ''} />
          <span class="toggle-switch"></span>
        </label>

        <label class="toggle-card">
          <div class="toggle-info">
            <span class="toggle-title">TRAUMA CAMERA SHAKE</span>
            <span class="toggle-desc">Screen-space trauma shake on heavy impacts and colossal slams.</span>
          </div>
          <input type="checkbox" id="vfx-shake" ${s.cameraShake ? 'checked' : ''} />
          <span class="toggle-switch"></span>
        </label>
      </div>
    </div>
  `;

  // Bind Preset Buttons (applies Graphics + Shadows + Post-Processing + VFX together)
  el.querySelectorAll<HTMLButtonElement>('.btn-preset').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = btn.getAttribute('data-preset') as VFXPreset;
      if (preset && preset !== 'custom') {
        ctx.settingsManager.applyVFXPreset(preset);
        ctx.renderCurrentTab();
      }
    });
  });

  // Bind DPR selector
  el.querySelectorAll('#dpr-selector .btn-choice').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = parseFloat(btn.getAttribute('data-val') || '1.0');
      ctx.settingsManager.updateGraphics({ maxDpr: val });
      ctx.renderCurrentTab();
    });
  });

  // Bind Shadow Quality
  const shadowSelect = el.querySelector<HTMLSelectElement>('#shadow-quality-select');
  shadowSelect?.addEventListener('change', () => {
    ctx.settingsManager.updateGraphics({ shadowQuality: shadowSelect.value as ShadowQuality });
    ctx.renderCurrentTab();
  });

  // Bind Exposure
  const exposureSlider = el.querySelector<HTMLInputElement>('#exposure-slider');
  exposureSlider?.addEventListener('input', () => {
    const val = parseFloat(exposureSlider.value);
    const valDisplay = el.querySelector('#exposure-val');
    if (valDisplay) valDisplay.textContent = val.toFixed(2);
    ctx.settingsManager.updateGraphics({ exposure: val });
  });

  const gfxToggles: Array<[string, keyof typeof g]> = [
    ['#env-lighting-toggle', 'environmentLighting'],
    ['#moon-sky-toggle', 'moonSky'],
    ['#cloak-anim-toggle', 'cloakAnimation'],
    ['#bloom-toggle', 'bloom'],
  ];
  for (const [sel, key] of gfxToggles) {
    const input = el.querySelector<HTMLInputElement>(sel);
    input?.addEventListener('change', () => {
      ctx.settingsManager.updateGraphics({ [key]: input.checked });
      ctx.renderCurrentTab();
    });
  }

  // Bind VFX toggles
  const vfxMap: Record<string, keyof typeof s> = {
    'vfx-blood': 'bloodBursts',
    'vfx-slash': 'slashArcs',
    'vfx-sparks': 'hitSparks',
    'vfx-shockwave': 'groundSlamShockwave',
    'vfx-decals': 'groundDecals',
    'vfx-dust': 'groundDust',
    'vfx-arena-dust': 'arenaDust',
    'vfx-damage-nums': 'damageNumbers',
    'vfx-shake': 'cameraShake',
  };
  for (const [id, key] of Object.entries(vfxMap)) {
    const input = el.querySelector<HTMLInputElement>(`#${id}`);
    input?.addEventListener('change', () => {
      ctx.settingsManager.updateVFX({ [key]: input.checked });
      ctx.renderCurrentTab();
    });
  }
}
