import '@fontsource/lilita-one/latin.css';
import '@fontsource-variable/nunito/wght.css';
import './style.css';
import { startArcade } from './app-shell';
import { el } from './engine/game-session';
import { decideBootPath } from './runtime-guardrails';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) {
  throw new Error('App root was not found.');
}

const probeContext = document.createElement('canvas').getContext('webgl2');
const bootDecision = decideBootPath({
  hasWebGLRenderingContext: typeof WebGL2RenderingContext !== 'undefined',
  webglContextAvailable: Boolean(probeContext),
  maxTextureSize: probeContext ? Number(probeContext.getParameter(probeContext.MAX_TEXTURE_SIZE)) : 0,
  userAgent: navigator.userAgent,
});
probeContext?.getExtension('WEBGL_lose_context')?.loseContext();

if (bootDecision.type === 'unsupported-device') {
  const card = el('section', 'card');
  card.append(
    el('h1', '', 'This device can’t open the arcade'),
    el('p', '', bootDecision.message),
    el('p', '', bootDecision.reasons.join(' ')),
  );
  app.append(card);
} else {
  void startArcade(app);
}
